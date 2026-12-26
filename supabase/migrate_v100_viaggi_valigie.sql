-- Casa in Ordine: viaggi e valigie (scelta dell'utente del 26 dicembre 2026, giro 15).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v99_acquisti_resi.sql. Rieseguibile.
--
-- - home_trips: dove si va, da quando a quando e chi parte (nomi, anche di chi non ha un account);
-- - home_trip_bookings: treni, voli, alberghi e il resto, con giorno, ora e codice di prenotazione;
-- - home_trip_items: che cosa mettere in valigia, per persona ('' = per tutti). La lista di un viaggio si copia in
--   quello dopo dalla sezione (lib/trips.mjs);
-- - user_alert_preferences.push_trips e il tipo di avviso 'trip' (tre giorni e il giorno prima della partenza).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono; prenotazioni e cose da
-- portare seguono il loro viaggio. Limiti: 200 viaggi per spazio, 100 prenotazioni e 400 cose per viaggio.
begin;

create table if not exists public.home_trips (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 2 and 100),
 place text not null default '' check (char_length(place) <= 120),
 starts_on date not null,
 ends_on date not null,
 people text[] not null default '{}' check (cardinality(people) <= 12 and char_length(array_to_string(people, '')) <= 720),
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_on between starts_on and starts_on + 366)
);
create index if not exists idx_home_trips_home on public.home_trips(home_id) where home_id is not null;
create index if not exists idx_home_trips_user on public.home_trips(user_id);
create index if not exists idx_home_trips_starts on public.home_trips(starts_on);
comment on table public.home_trips is 'Viaggi: dove, quando e chi parte.';

create table if not exists public.home_trip_bookings (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.home_trips(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null default 'other' check (kind in ('train','flight','bus','ferry','car','hotel','activity','other')),
 title text not null check (char_length(btrim(title)) between 2 and 120),
 on_date date not null,
 at_time time,
 until_on date,
 code text not null default '' check (char_length(code) <= 60),
 place text not null default '' check (char_length(place) <= 160),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 check (until_on is null or until_on >= on_date)
);
create index if not exists idx_home_trip_bookings_trip on public.home_trip_bookings(trip_id, on_date);
create index if not exists idx_home_trip_bookings_created_by on public.home_trip_bookings(created_by);
comment on table public.home_trip_bookings is 'Viaggi: treni, voli, alberghi e altre prenotazioni.';

create table if not exists public.home_trip_items (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.home_trips(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 who text not null default '' check (char_length(who) <= 60),
 title text not null check (char_length(btrim(title)) between 1 and 80),
 qty smallint not null default 1 check (qty between 1 and 99),
 packed boolean not null default false,
 position smallint not null default 0 check (position between 0 and 10000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_trip_items_trip on public.home_trip_items(trip_id, position);
create index if not exists idx_home_trip_items_created_by on public.home_trip_items(created_by);
comment on table public.home_trip_items is 'Viaggi: che cosa mettere in valigia, per persona.';

-- ===== Controlli =====
create or replace function private.v100_trip_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_trips:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_trips t where case when new.home_id is null then t.home_id is null and t.user_id = new.user_id else t.home_id = new.home_id end;
 if n >= 200 then raise exception 'Ci sono già 200 viaggi: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v100_trip_guard() from public, anon, authenticated;
drop trigger if exists v100_trip_guard on public.home_trips;
create trigger v100_trip_guard before insert or update on public.home_trips for each row execute function private.v100_trip_guard();

-- Una prenotazione o una cosa resta nel suo viaggio; il numero si conta con il viaggio bloccato.
create or replace function private.v100_trip_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; most int := case tg_table_name when 'home_trip_items' then 400 else 100 end;
begin
 perform 1 from public.home_trips t where t.id = new.trip_id for no key update;
 execute format('select count(*) from public.%I x where x.trip_id = $1', tg_table_name) into n using new.trip_id;
 if n >= most then raise exception 'Per questo viaggio ce ne sono già %: togli quello che non serve.', most using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v100_trip_child_guard() from public, anon, authenticated;
drop trigger if exists v100_trip_child_guard on public.home_trip_bookings;
create trigger v100_trip_child_guard before insert on public.home_trip_bookings for each row execute function private.v100_trip_child_guard();
drop trigger if exists v100_trip_child_guard on public.home_trip_items;
create trigger v100_trip_child_guard before insert on public.home_trip_items for each row execute function private.v100_trip_child_guard();

create or replace function private.v100_trip_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_trips t where t.id = target
  and case when edit then private.v19_can_edit(t.user_id, t.home_id) else private.v19_can_read(t.user_id, t.home_id) end)
$$;
revoke all on function private.v100_trip_access(uuid, boolean) from public, anon;
grant execute on function private.v100_trip_access(uuid, boolean) to authenticated, service_role;

do $$
declare t text; can_read text; can_edit text; author text;
begin
 foreach t in array array['home_trips','home_trip_bookings','home_trip_items'] loop
  can_read := case when t = 'home_trips' then 'private.v19_can_read(user_id, home_id)' else 'private.v100_trip_access(trip_id, false)' end;
  can_edit := case when t = 'home_trips' then 'private.v19_can_edit(user_id, home_id)' else 'private.v100_trip_access(trip_id, true)' end;
  author := case when t = 'home_trips' then 'user_id' else 'created_by' end;
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v100_read on public.%I', t);
  execute format('drop policy if exists v100_insert on public.%I', t);
  execute format('drop policy if exists v100_update on public.%I', t);
  execute format('drop policy if exists v100_delete on public.%I', t);
  execute format('create policy v100_read on public.%I for select to authenticated using (%s)', t, can_read);
  execute format('create policy v100_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', t, author, can_edit);
  execute format('create policy v100_update on public.%I for update to authenticated using (%s) with check (%s)', t, can_edit, can_edit);
  execute format('create policy v100_delete on public.%I for delete to authenticated using (%s)', t, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (title, place, starts_on, ends_on, people, remind, notes) on public.home_trips to authenticated;
grant update (kind, title, on_date, at_time, until_on, code, place, notes) on public.home_trip_bookings to authenticated;
grant update (who, title, qty, packed, position) on public.home_trip_items to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_trips boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip'));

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
  'home_guides','home_guide_items','home_events','home_notes','home_cards','home_card_uses','home_purchases',
  'home_trips','home_trip_bookings','home_trip_items'));

-- Come nella v99, con i viaggi.
create or replace function private.v94_bin_rules(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_events' then $j${}$j$::jsonb
  when 'home_notes' then $j${"children":[{"table":"home_note_reads","key":"note_id","as":"reads","person":"user_id"}]}$j$::jsonb
  when 'home_cards' then $j${"children":[{"table":"home_card_uses","key":"card_id","as":"uses"}]}$j$::jsonb
  when 'home_card_uses' then $j${"parent":{"table":"home_cards","key":"card_id","missing":"La carta di questo movimento non c'è più: ripristina prima la carta"}}$j$::jsonb
  when 'bills' then $j${"children":[{"table":"payment_receipts","key":"bill_id","as":"receipts"},{"table":"bill_security_reviews","key":"bill_id","as":"reviews"}],"links":[{"table":"home_documents","column":"bill_id","as":"document_links"},{"table":"pagopa_notices","column":"bill_id","as":"notice_links"},{"table":"home_refund_expectations","column":"bill_id","as":"refund_links"},{"table":"home_vehicle_deadlines","column":"bill_id","as":"deadline_links"},{"table":"mail_payment_evidence","column":"bill_id","as":"mail_links"}]}$j$::jsonb
  when 'home_purchases' then $j${}$j$::jsonb
  when 'home_trips' then $j${"children":[{"table":"home_trip_bookings","key":"trip_id","as":"bookings"},{"table":"home_trip_items","key":"trip_id","as":"items"}]}$j$::jsonb
  when 'home_trip_bookings' then $j${"parent":{"table":"home_trips","key":"trip_id","missing":"Il viaggio di questa prenotazione non c'è più: ripristina prima il viaggio"}}$j$::jsonb
  when 'home_trip_items' then $j${"parent":{"table":"home_trips","key":"trip_id","missing":"Il viaggio di questa cosa non c'è più: ripristina prima il viaggio"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
