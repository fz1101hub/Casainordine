-- Casa in Ordine: paghetta dei figli (scelta dell'utente del 24 dicembre 2026, giro 12).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v88_annulla_dappertutto.sql. Rieseguibile.
--
-- - home_allowances: un figlio (anche senza account) con importo, ogni quanto (settimana o mese) e giorno;
--   next_on è la prossima paghetta: vuota se è in pausa o se il figlio guadagna solo con le faccende;
-- - home_allowance_entries: i movimenti. Il saldo è la loro somma: paghetta, faccende e altri soldi
--   entrano, quello che ha speso esce; i soldi messi da parte per un obiettivo escono dal saldo (kind
--   'goal', con il segno meno) e tornano con il segno più;
-- - home_allowance_goals: gli obiettivi di risparmio. Eliminandone uno i soldi messi da parte tornano nel
--   saldo, perché se ne vanno i suoi movimenti; «Comprato» (done_on) li considera spesi;
-- - home_chores.reward_cents: quanto vale una faccenda a turno. «Fatto» (v80_chore_done) lo mette nel
--   salvadanaio di chi l'ha fatta, riconosciuto dall'account o dal nome; «Annulla» su «Fatto» lo toglie.
--   Eliminare la faccenda non toglie quello che un figlio ha già guadagnato;
-- - v89_allowance_credit: segna le paghette arrivate al loro giorno (tutte quelle saltate, una volta sola).
--   Gira con i permessi di chi la chiama: proprietario ed editor quando aprono la sezione, il server ogni
--   mattina per tutti.
-- - user_alert_preferences.push_allowance e il tipo di avviso 'allowance'.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono; movimenti e
-- obiettivi seguono la loro paghetta. Limiti: 12 figli per spazio, 30 obiettivi e 5000 movimenti per figlio.
begin;

create table if not exists public.home_allowances (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 40),
 child_user uuid references auth.users(id) on delete set null,
 amount_cents integer not null default 0 check (amount_cents between 0 and 100000),
 every text not null default 'week' check (every in ('week','month')),
 day smallint not null default 6,
 paused boolean not null default false,
 next_on date,
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 -- 1 = lunedì … 7 = domenica, oppure il giorno del mese (31 diventa l'ultimo del mese).
 check (day between 1 and case when every = 'week' then 7 else 31 end),
 check ((next_on is not null) = (amount_cents > 0 and not paused))
);
create unique index if not exists uq_home_allowances_child on public.home_allowances((coalesce(home_id, user_id)), lower(btrim(name)));
create index if not exists idx_home_allowances_home on public.home_allowances(home_id) where home_id is not null;
create index if not exists idx_home_allowances_user on public.home_allowances(user_id);
create index if not exists idx_home_allowances_child_user on public.home_allowances(child_user) where child_user is not null;
create index if not exists idx_home_allowances_next on public.home_allowances(next_on) where next_on is not null;
comment on table public.home_allowances is 'Paghetta dei figli: importo, giorno fisso e prossima paghetta.';

create table if not exists public.home_allowance_goals (
 id uuid primary key default gen_random_uuid(),
 allowance_id uuid not null references public.home_allowances(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 2 and 80),
 target_cents integer not null check (target_cents between 1 and 1000000),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_allowance_goals_allowance on public.home_allowance_goals(allowance_id);
create index if not exists idx_home_allowance_goals_created_by on public.home_allowance_goals(created_by);
comment on table public.home_allowance_goals is 'Paghetta dei figli: obiettivi di risparmio.';

create table if not exists public.home_allowance_entries (
 id uuid primary key default gen_random_uuid(),
 allowance_id uuid not null references public.home_allowances(id) on delete cascade,
 goal_id uuid references public.home_allowance_goals(id) on delete cascade,
 chore_log_id uuid references public.home_chore_log(id) on delete set null,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('allowance','chore','extra','spend','goal')),
 amount_cents integer not null check (amount_cents between -1000000 and 1000000),
 on_date date not null,
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now(),
 check (case kind when 'spend' then amount_cents < 0 when 'goal' then amount_cents <> 0 else amount_cents > 0 end),
 check ((kind = 'goal') = (goal_id is not null))
);
create index if not exists idx_home_allowance_entries_allowance on public.home_allowance_entries(allowance_id, on_date desc);
create index if not exists idx_home_allowance_entries_goal on public.home_allowance_entries(goal_id) where goal_id is not null;
create index if not exists idx_home_allowance_entries_log on public.home_allowance_entries(chore_log_id) where chore_log_id is not null;
create index if not exists idx_home_allowance_entries_created_by on public.home_allowance_entries(created_by);
-- La paghetta di un giorno si segna una volta sola, anche se la chiedono insieme il server e due persone.
create unique index if not exists uq_home_allowance_entries_day on public.home_allowance_entries(allowance_id, on_date) where kind = 'allowance';
comment on table public.home_allowance_entries is 'Paghetta dei figli: movimenti; il saldo è la loro somma.';

alter table public.home_chores add column if not exists reward_cents integer check (reward_cents is null or reward_cents between 1 and 10000);
comment on column public.home_chores.reward_cents is 'Quanto vale la faccenda per chi ha la paghetta (centesimi), vuoto se non vale niente.';
grant insert (reward_cents), update (reward_cents) on public.home_chores to authenticated;

-- ===== Controlli =====
create or replace function private.v89_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v89_touch() from public, anon, authenticated;
drop trigger if exists v89_touch on public.home_allowances;
create trigger v89_touch before update on public.home_allowances for each row execute function private.v89_touch();

-- L'account del figlio, se c'è, è di un membro della casa.
create or replace function private.v89_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.child_user is not null and (new.home_id is null or not exists(select 1 from public.home_members m where m.home_id = new.home_id and m.user_id = new.child_user)) then
  raise exception 'La persona non è un membro della casa' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v89_child_guard() from public, anon, authenticated;
drop trigger if exists v89_child_guard on public.home_allowances;
create trigger v89_child_guard before insert or update of child_user, home_id on public.home_allowances for each row execute function private.v89_child_guard();

-- Un movimento per un obiettivo è della stessa paghetta.
create or replace function private.v89_entry_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.goal_id is not null and not exists(select 1 from public.home_allowance_goals g where g.id = new.goal_id and g.allowance_id = new.allowance_id) then
  raise exception 'L''obiettivo è di un altro figlio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v89_entry_guard() from public, anon, authenticated;
drop trigger if exists v89_entry_guard on public.home_allowance_entries;
create trigger v89_entry_guard before insert on public.home_allowance_entries for each row execute function private.v89_entry_guard();

create or replace function private.v89_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); n int;
begin
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'allowance_id', j->>'home_id', j->>'user_id'), 0));
 if tg_table_name = 'home_allowances' then
  select count(*) into n from public.home_allowances a where case when j->>'home_id' is null then a.home_id is null and a.user_id = (j->>'user_id')::uuid else a.home_id = (j->>'home_id')::uuid end;
  if n >= 12 then raise exception 'Ci sono già 12 paghette in questo spazio.' using errcode = 'P0001'; end if;
 elsif tg_table_name = 'home_allowance_goals' then
  select count(*) into n from public.home_allowance_goals g where g.allowance_id = (j->>'allowance_id')::uuid;
  if n >= 30 then raise exception 'Ci sono già 30 obiettivi per questo figlio.' using errcode = 'P0001'; end if;
 else
  select count(*) into n from public.home_allowance_entries e where e.allowance_id = (j->>'allowance_id')::uuid;
  if n >= 5000 then raise exception 'Ci sono già 5000 movimenti per questo figlio.' using errcode = 'P0001'; end if;
 end if;
 return new;
end $$;
revoke all on function private.v89_limit() from public, anon, authenticated;

-- Movimenti e obiettivi: chi può leggere o scrivere la loro paghetta.
create or replace function private.v89_allowance_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_allowances a where a.id = target
  and case when edit then private.v19_can_edit(a.user_id, a.home_id) else private.v19_can_read(a.user_id, a.home_id) end)
$$;
revoke all on function private.v89_allowance_access(uuid, boolean) from public, anon;
grant execute on function private.v89_allowance_access(uuid, boolean) to authenticated, service_role;

do $$
declare t text; can_read text; can_edit text; author text;
begin
 foreach t in array array['home_allowances','home_allowance_goals','home_allowance_entries'] loop
  can_read := case when t = 'home_allowances' then 'private.v19_can_read(user_id, home_id)' else 'private.v89_allowance_access(allowance_id, false)' end;
  can_edit := case when t = 'home_allowances' then 'private.v19_can_edit(user_id, home_id)' else 'private.v89_allowance_access(allowance_id, true)' end;
  author := case when t = 'home_allowances' then 'user_id' else 'created_by' end;
  execute format('drop trigger if exists v89_limit on public.%I', t);
  execute format('create trigger v89_limit before insert on public.%I for each row execute function private.v89_limit()', t);
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v89_read on public.%I', t);
  execute format('drop policy if exists v89_insert on public.%I', t);
  execute format('drop policy if exists v89_update on public.%I', t);
  execute format('drop policy if exists v89_delete on public.%I', t);
  execute format('create policy v89_read on public.%I for select to authenticated using (%s)', t, can_read);
  execute format('create policy v89_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', t, author, can_edit);
  -- I movimenti non si correggono: si tolgono e si riscrivono.
  if t <> 'home_allowance_entries' then
   execute format('create policy v89_update on public.%I for update to authenticated using (%s) with check (%s)', t, can_edit, can_edit);
  end if;
  execute format('create policy v89_delete on public.%I for delete to authenticated using (%s)', t, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (name, child_user, amount_cents, every, day, paused, next_on, notes) on public.home_allowances to authenticated;
grant update (title, target_cents, done_on) on public.home_allowance_goals to authenticated;

-- ===== Paghetta nel suo giorno =====
-- Il primo giorno di paghetta dopo una data (come nextAllowanceDay in lib/allowance.mjs).
create or replace function private.v89_next_day(p_every text, p_day int, p_after date) returns date
language plpgsql immutable set search_path = '' as $$
declare first date; candidate date;
begin
 if p_every = 'week' then return p_after + ((p_day - extract(isodow from p_after)::int + 6) % 7) + 1; end if;
 first := date_trunc('month', p_after)::date;
 candidate := first + least(p_day, extract(day from (first + interval '1 month' - interval '1 day'))::int) - 1;
 if candidate > p_after then return candidate; end if;
 first := (first + interval '1 month')::date;
 return first + least(p_day, extract(day from (first + interval '1 month' - interval '1 day'))::int) - 1;
end $$;
revoke all on function private.v89_next_day(text, int, date) from public, anon;
grant execute on function private.v89_next_day(text, int, date) to authenticated, service_role;

-- Segna le paghette arrivate al loro giorno, dello spazio indicato (o di tutti, dal server). Quante sono.
create or replace function public.v89_allowance_credit(p_home uuid default null, p_day date default null, p_everywhere boolean default false) returns integer
language plpgsql security invoker set search_path = '' as $$
declare a public.home_allowances; today date := (now() at time zone 'Europe/Rome')::date; upto date; d date; made int := 0; n int;
begin
 upto := least(coalesce(p_day, today), today);
 for a in select * from public.home_allowances x where x.next_on <= upto
    and (p_everywhere or case when p_home is null then x.home_id is null and x.user_id = (select auth.uid()) else x.home_id = p_home end)
    order by x.id for update loop
  d := a.next_on; n := 0;
  while d <= upto and n < 120 loop
   insert into public.home_allowance_entries(allowance_id, kind, amount_cents, on_date) values (a.id, 'allowance', a.amount_cents, d)
    on conflict (allowance_id, on_date) where kind = 'allowance' do nothing;
   if found then made := made + 1; end if;
   d := private.v89_next_day(a.every, a.day, d); n := n + 1;
  end loop;
  update public.home_allowances set next_on = d where id = a.id;
 end loop;
 return made;
end $$;
revoke all on function public.v89_allowance_credit(uuid, date, boolean) from public, anon;
grant execute on function public.v89_allowance_credit(uuid, date, boolean) to authenticated, service_role;

-- ===== Faccende che valgono =====
-- Come nella v80, con il compenso nel salvadanaio di chi l'ha fatta (se ha una paghetta).
create or replace function public.v80_chore_done(target uuid, day date) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare c public.home_chores; n int; who jsonb; who_user uuid; next_turn int; next_day date; log_id uuid; kid public.home_allowances; reward jsonb;
begin
 if day is null then raise exception 'Manca il giorno' using errcode = '22023'; end if;
 select * into c from public.home_chores where id = target for update;
 if not found then raise exception 'Faccenda non trovata' using errcode = 'P0002'; end if;
 n := jsonb_array_length(c.people);
 who := c.people -> c.turn;
 who_user := case when jsonb_typeof(who->'user_id') = 'string' then (who->>'user_id')::uuid end;
 insert into public.home_chore_log(chore_id, done_on, done_by_name, done_by_user)
  values (c.id, day, btrim(who->>'name'), who_user)
  returning id into log_id;
 if c.reward_cents is not null then
  select * into kid from public.home_allowances a
   where case when c.home_id is null then a.home_id is null and a.user_id = c.user_id else a.home_id = c.home_id end
     and (a.child_user = who_user or lower(btrim(a.name)) = lower(btrim(who->>'name')))
   order by (a.child_user is not distinct from who_user and who_user is not null) desc, a.created_at limit 1;
  if found then
   insert into public.home_allowance_entries(allowance_id, kind, amount_cents, on_date, note, chore_log_id)
    values (kid.id, 'chore', c.reward_cents, day, btrim(c.title), log_id);
   reward := jsonb_build_object('name', kid.name, 'cents', c.reward_cents);
  end if;
 end if;
 next_turn := (c.turn + 1) % n;
 next_day := greatest(c.next_on, day) + c.every_days;
 update public.home_chores set turn = next_turn, next_on = next_day where id = c.id;
 return jsonb_build_object('log_id', log_id, 'turn', next_turn, 'next_on', next_day, 'previous_turn', c.turn, 'previous_next_on', c.next_on, 'reward', reward);
end $$;
revoke all on function public.v80_chore_done(uuid, date) from public, anon;
grant execute on function public.v80_chore_done(uuid, date) to authenticated;

-- «Annulla» su «Fatto» toglie la riga dal registro e con lei il compenso. Quando se ne va la faccenda
-- (in cascata) il compenso resta: è già stato guadagnato.
create or replace function private.v89_undo_reward() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if pg_trigger_depth() = 1 then delete from public.home_allowance_entries e where e.chore_log_id = old.id and e.kind = 'chore'; end if;
 return old;
end $$;
revoke all on function private.v89_undo_reward() from public, anon, authenticated;
drop trigger if exists v89_undo_reward on public.home_chore_log;
create trigger v89_undo_reward before delete on public.home_chore_log for each row execute function private.v89_undo_reward();

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_allowance boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance'));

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
  'home_allowances','home_allowance_goals','home_allowance_entries'));

-- Come nella v88, con la paghetta.
create or replace function private.v88_bin_config(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_waste_rules' then $j${"children":[{"table":"home_waste_days","key":"rule_id","as":"days"}]}$j$::jsonb
  when 'home_waste_days' then $j${"parent":{"table":"home_waste_rules","key":"rule_id","missing":"Il ritiro di questo giorno speciale non c'è più: ripristina prima il ritiro"}}$j$::jsonb
  when 'home_chores' then $j${"children":[{"table":"home_chore_log","key":"chore_id","as":"log"}]}$j$::jsonb
  when 'home_workers' then $j${"children":[{"table":"home_worker_entries","key":"worker_id","as":"entries"}]}$j$::jsonb
  when 'home_worker_entries' then $j${"parent":{"table":"home_workers","key":"worker_id","missing":"Il collaboratore di questa voce non c'è più: ripristina prima il collaboratore"}}$j$::jsonb
  when 'home_meals' then $j${}$j$::jsonb
  when 'home_occasions' then $j${"children":[{"table":"home_gifts","key":"occasion_id","as":"gifts"},{"table":"home_gift_budgets","key":"occasion_id","as":"budgets"}]}$j$::jsonb
  when 'home_gifts' then $j${"parent":{"table":"home_occasions","key":"occasion_id","missing":"La ricorrenza di questa idea regalo non c'è più: ripristina prima la ricorrenza"}}$j$::jsonb
  when 'home_condos' then $j${"children":[{"table":"home_condo_meetings","key":"condo_id","as":"meetings"},{"table":"home_condo_decisions","key":"condo_id","as":"decisions"}]}$j$::jsonb
  when 'home_condo_meetings' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"},"links":[{"table":"home_condo_decisions","column":"meeting_id","as":"decision_links"}]}$j$::jsonb
  when 'home_condo_decisions' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"}}$j$::jsonb
  when 'health_people' then $j${"children":[{"table":"health_therapies","key":"person_id","as":"therapies","children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]},{"table":"health_appointments","key":"person_id","as":"appointments","children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}]},{"table":"health_expenses","key":"person_id","as":"expenses","children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}]}$j$::jsonb
  when 'health_therapies' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa terapia non c'è più: ripristina prima la persona"},"children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]}$j$::jsonb
  when 'health_appointments' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa visita non c'è più: ripristina prima la persona"},"children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}],"links":[{"table":"health_expenses","column":"appointment_id","as":"expense_links"}]}$j$::jsonb
  when 'health_expenses' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa spesa non c'è più: ripristina prima la persona"},"children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}$j$::jsonb
  when 'home_pets' then $j${"children":[{"table":"home_pet_tasks","key":"pet_id","as":"tasks"},{"table":"home_pet_log","key":"pet_id","as":"log"}]}$j$::jsonb
  when 'home_pet_tasks' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"},"links":[{"table":"home_pet_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_pet_log' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"}}$j$::jsonb
  when 'home_garden_plants' then $j${"children":[{"table":"home_garden_tasks","key":"plant_id","as":"tasks"},{"table":"home_garden_log","key":"plant_id","as":"log"},{"table":"home_garden_photos","key":"plant_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_garden_tasks' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_garden_log' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_photos","column":"log_id","as":"photo_links"}]}$j$::jsonb
  when 'payment_plans' then $j${"children":[{"table":"payment_installments","key":"plan_id","as":"installments"}],"links":[{"table":"home_condo_decisions","column":"plan_id","as":"condo_links"}]}$j$::jsonb
  when 'payment_installments' then $j${"parent":{"table":"payment_plans","key":"plan_id","missing":"L'impegno di questa rata non c'è più: ripristina prima l'impegno"}}$j$::jsonb
  when 'family_documents' then $j${}$j$::jsonb
  when 'home_projects' then $j${"children":[{"table":"home_project_phases","key":"project_id","as":"phases"},{"table":"home_project_quotes","key":"project_id","as":"quotes"},{"table":"home_project_expenses","key":"project_id","as":"expenses"},{"table":"home_project_photos","key":"project_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_project_phases' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_project_quotes' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"},"links":[{"table":"home_project_expenses","column":"quote_id","as":"expense_links"}]}$j$::jsonb
  when 'home_project_expenses' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_professionals' then $j${"links":[{"table":"home_project_quotes","column":"professional_id","as":"quote_links"},{"table":"maintenance_events","column":"professional_id","as":"event_links"}]}$j$::jsonb
  when 'home_stock_items' then $j${"links":[{"table":"health_therapies","column":"stock_item_id","as":"therapy_links"},{"table":"home_pets","column":"food_stock_item_id","as":"pet_links"},{"table":"home_pet_tasks","column":"stock_item_id","as":"pet_task_links"},{"table":"home_garden_tasks","column":"stock_item_id","as":"garden_task_links"}]}$j$::jsonb
  when 'home_automations' then $j${}$j$::jsonb
  when 'home_tax_items' then $j${}$j$::jsonb
  when 'home_vacation_plans' then $j${}$j$::jsonb
  when 'home_move_plans' then $j${"children":[{"table":"home_move_steps","key":"plan_id","as":"steps"}]}$j$::jsonb
  when 'utilities' then $j${"links":[{"table":"bills","column":"utility_id","as":"bill_links"},{"table":"home_vehicle_deadlines","column":"utility_id","as":"deadline_links"}]}$j$::jsonb
  when 'home_allowances' then $j${"children":[{"table":"home_allowance_goals","key":"allowance_id","as":"goals","children":[{"table":"home_allowance_entries","key":"goal_id","as":"entries"}]},{"table":"home_allowance_entries","key":"allowance_id","as":"entries"}]}$j$::jsonb
  when 'home_allowance_goals' then $j${"parent":{"table":"home_allowances","key":"allowance_id","missing":"La paghetta di questo obiettivo non c'è più: ripristina prima la paghetta"},"children":[{"table":"home_allowance_entries","key":"goal_id","as":"entries"}]}$j$::jsonb
  when 'home_allowance_entries' then $j${"parent":{"table":"home_allowances","key":"allowance_id","missing":"La paghetta di questo movimento non c'è più: ripristina prima la paghetta"}}$j$::jsonb
 end
$$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
