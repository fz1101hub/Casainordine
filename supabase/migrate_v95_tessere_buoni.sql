-- Casa in Ordine: tessere e buoni (scelta dell'utente del 25 dicembre 2026, giro 14).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v94_eventi_bacheca.sql. Rieseguibile.
--
-- - home_cards: tessere fedeltà ('loyalty'), carte regalo e buoni con un saldo ('gift') e buoni da usare una
--   volta ('voucher'). code è il numero da mostrare alla cassa e code_format il tipo di codice; amount_cents è il
--   valore iniziale, expires_on la scadenza, used_on il giorno in cui è stato usato del tutto o messo via;
-- - home_card_uses: quanto si è speso di una carta regalo. Il saldo è il valore meno la loro somma, e non può
--   andare sotto zero, neanche se due persone la usano insieme;
-- - user_alert_preferences.push_vouchers e il tipo di avviso 'voucher' (nei giorni di anticipo scelti e il giorno prima).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono; gli usi seguono la
-- loro carta. Limiti: 200 tessere e buoni per spazio, 300 usi per carta.
begin;

create table if not exists public.home_cards (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null default 'loyalty' check (kind in ('loyalty','gift','voucher')),
 title text not null check (char_length(btrim(title)) between 2 and 80),
 holder text not null default '' check (char_length(holder) <= 60),
 code text not null default '' check (char_length(code) <= 300),
 code_format text check (code_format in ('ean13','ean8','upca','code128','code39','qr')),
 amount_cents integer check (amount_cents between 1 and 10000000),
 expires_on date,
 remind_days smallint default 14 check (remind_days is null or remind_days between 0 and 60),
 used_on date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check ((code = '') = (code_format is null)),
 check (kind <> 'gift' or amount_cents is not null),
 check (kind <> 'loyalty' or amount_cents is null)
);
create index if not exists idx_home_cards_home on public.home_cards(home_id) where home_id is not null;
create index if not exists idx_home_cards_user on public.home_cards(user_id);
create index if not exists idx_home_cards_expires on public.home_cards(expires_on) where used_on is null and remind_days is not null and expires_on is not null;
comment on table public.home_cards is 'Tessere fedeltà, carte regalo e buoni, con il codice da mostrare alla cassa.';

create table if not exists public.home_card_uses (
 id uuid primary key default gen_random_uuid(),
 card_id uuid not null references public.home_cards(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 amount_cents integer not null check (amount_cents between 1 and 10000000),
 on_date date not null,
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_card_uses_card on public.home_card_uses(card_id, on_date desc);
create index if not exists idx_home_card_uses_created_by on public.home_card_uses(created_by);
comment on table public.home_card_uses is 'Carte regalo: quanto si è speso; il saldo è il valore meno la somma.';

-- ===== Controlli =====
create or replace function private.v95_card_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then
  new.updated_at := now();
  -- Il valore non scende sotto quello già speso, e una carta con dei movimenti resta una carta regalo.
  if (new.amount_cents is distinct from old.amount_cents or new.kind is distinct from old.kind) then
   select coalesce(sum(u.amount_cents), 0) into n from public.home_card_uses u where u.card_id = new.id;
   if n > 0 and (new.kind <> 'gift' or new.amount_cents < n) then raise exception 'Il valore non può essere meno di quanto è già stato speso' using errcode = 'P0001'; end if;
  end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('home_cards:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_cards c where case when new.home_id is null then c.home_id is null and c.user_id = new.user_id else c.home_id = new.home_id end;
 if n >= 200 then raise exception 'Ci sono già 200 tessere e buoni: elimina quelli che non servono più.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v95_card_guard() from public, anon, authenticated;
drop trigger if exists v95_card_guard on public.home_cards;
create trigger v95_card_guard before insert or update on public.home_cards for each row execute function private.v95_card_guard();

-- Un uso alla volta per carta: il saldo si controlla con la carta bloccata.
create or replace function private.v95_use_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.home_cards; spent bigint; n int;
begin
 select * into c from public.home_cards x where x.id = new.card_id for update;
 if not found or c.kind <> 'gift' then raise exception 'Solo una carta con un saldo si usa un po'' alla volta' using errcode = '23514'; end if;
 select coalesce(sum(u.amount_cents), 0), count(*) into spent, n from public.home_card_uses u where u.card_id = new.card_id;
 if n >= 300 then raise exception 'Ci sono già 300 usi per questa carta.' using errcode = 'P0001'; end if;
 if spent + new.amount_cents > c.amount_cents then raise exception 'Il saldo della carta non basta' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v95_use_guard() from public, anon, authenticated;
drop trigger if exists v95_use_guard on public.home_card_uses;
create trigger v95_use_guard before insert on public.home_card_uses for each row execute function private.v95_use_guard();

create or replace function private.v95_card_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_cards c where c.id = target
  and case when edit then private.v19_can_edit(c.user_id, c.home_id) else private.v19_can_read(c.user_id, c.home_id) end)
$$;
revoke all on function private.v95_card_access(uuid, boolean) from public, anon;
grant execute on function private.v95_card_access(uuid, boolean) to authenticated, service_role;

do $$
declare t text; can_read text; can_edit text; author text;
begin
 foreach t in array array['home_cards','home_card_uses'] loop
  can_read := case when t = 'home_cards' then 'private.v19_can_read(user_id, home_id)' else 'private.v95_card_access(card_id, false)' end;
  can_edit := case when t = 'home_cards' then 'private.v19_can_edit(user_id, home_id)' else 'private.v95_card_access(card_id, true)' end;
  author := case when t = 'home_cards' then 'user_id' else 'created_by' end;
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v95_read on public.%I', t);
  execute format('drop policy if exists v95_insert on public.%I', t);
  execute format('drop policy if exists v95_update on public.%I', t);
  execute format('drop policy if exists v95_delete on public.%I', t);
  execute format('create policy v95_read on public.%I for select to authenticated using (%s)', t, can_read);
  execute format('create policy v95_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', t, author, can_edit);
  -- Gli usi non si correggono: si tolgono e si riscrivono.
  if t = 'home_cards' then
   execute format('create policy v95_update on public.%I for update to authenticated using (%s) with check (%s)', t, can_edit, can_edit);
  end if;
  execute format('create policy v95_delete on public.%I for delete to authenticated using (%s)', t, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (kind, title, holder, code, code_format, amount_cents, expires_on, remind_days, used_on, notes) on public.home_cards to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_vouchers boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher'));

-- ===== Cestino e «Annulla» =====
alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets',
  'home_inventory_items','home_savings_goals','pagopa_notices',
  'home_waste_rules','home_waste_days','home_chores','home_workers','home_meals','home_occasions',
  'home_condos','home_condo_meetings','home_condo_decisions',
  'health_people','health_therapies','health_appointments','health_expenses',
  'home_pets','home_pet_tasks','home_pet_log','home_garden_plants','home_garden_tasks','home_garden_log',
  'payment_plans','payment_installments','family_documents',
  'home_projects','home_project_phases','home_project_quotes','home_project_expenses',
  'home_professionals','home_stock_items','home_automations','home_tax_items',
  'home_vacation_plans','home_move_plans','utilities','home_gifts','home_worker_entries',
  'home_allowances','home_allowance_goals','home_allowance_entries','home_loans',
  'home_students','home_student_slots','home_student_events',
  'home_guides','home_guide_items','home_events','home_notes','home_cards','home_card_uses'));

-- Come nella v94, con le tessere e i loro usi.
create or replace function private.v94_bin_rules(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_events' then $j${}$j$::jsonb
  when 'home_notes' then $j${"children":[{"table":"home_note_reads","key":"note_id","as":"reads"}]}$j$::jsonb
  when 'home_cards' then $j${"children":[{"table":"home_card_uses","key":"card_id","as":"uses"}]}$j$::jsonb
  when 'home_card_uses' then $j${"parent":{"table":"home_cards","key":"card_id","missing":"La carta di questo movimento non c'è più: ripristina prima la carta"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
