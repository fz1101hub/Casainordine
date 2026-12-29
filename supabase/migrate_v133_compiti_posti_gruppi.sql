-- Casa in Ordine: compiti, «Dove l'ho messo», calendario importato e spese di gruppo (scelte dell'utente del 29 dicembre 2026, giro 24).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v132_riunione_foglietti.sql. Rieseguibile.
--
-- - home_homework: i compiti di un figlio, con la materia, il giorno e la spunta. Limite: 2000 per figlio;
-- - home_places e home_things: stanze, mobili e scatole (una dentro l'altra) e che cosa c'è dentro. Tolto un posto, le cose restano
--   senza posto; «Annulla» le rimette. Limiti per spazio: 400 posti e 4000 cose;
-- - home_events.source_uid: da quale voce di un calendario importato viene un evento, per non portarlo due volte;
-- - home_groups e home_group_costs: una vacanza o una cena con persone che non hanno l'app. Le persone sono un elenco nel gruppo
--   ([{id, name, ours}]); ogni spesa dice chi ha pagato e per chi (shares: persona → peso). Limiti: 60 gruppi per spazio, 1000 righe l'uno;
-- - foglietti (home_notes): anche su un pasto e su un evento.
-- Accesso come le altre voci della casa: chi modifica scrive, chi legge soltanto guarda. Nessun avviso nuovo.
begin;

-- ===== Compiti =====
create table if not exists public.home_homework (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.home_students(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 due_on date not null check (due_on >= date '2000-01-01'),
 subject text not null default '' check (char_length(subject) <= 80),
 title text not null check (char_length(btrim(title)) between 1 and 600),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_homework_student on public.home_homework(student_id, due_on);
create index if not exists idx_home_homework_created_by on public.home_homework(created_by);
comment on table public.home_homework is 'Compiti dei figli.';
create or replace function private.v133_homework_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform pg_advisory_xact_lock(hashtextextended('home_homework:' || new.student_id::text, 0));
 select count(*) into n from public.home_homework x where x.student_id = new.student_id;
 if n >= 2000 then raise exception 'Ci sono già 2000 compiti: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v133_homework_limit() from public, anon, authenticated;
drop trigger if exists v133_homework_limit on public.home_homework;
create trigger v133_homework_limit before insert on public.home_homework for each row execute function private.v133_homework_limit();
drop trigger if exists v83_to_bin on public.home_homework;
create trigger v83_to_bin before delete on public.home_homework for each row execute function private.v83_to_bin();
alter table public.home_homework enable row level security;
drop policy if exists v133_read on public.home_homework;
drop policy if exists v133_insert on public.home_homework;
drop policy if exists v133_update on public.home_homework;
drop policy if exists v133_delete on public.home_homework;
create policy v133_read on public.home_homework for select to authenticated using (private.v92_student_access(student_id, false));
create policy v133_insert on public.home_homework for insert to authenticated with check (created_by = (select auth.uid()) and private.v92_student_access(student_id, true));
create policy v133_update on public.home_homework for update to authenticated using (private.v92_student_access(student_id, true)) with check (private.v92_student_access(student_id, true));
create policy v133_delete on public.home_homework for delete to authenticated using (private.v92_student_access(student_id, true));
revoke all on public.home_homework from anon, authenticated;
grant select, insert, delete on public.home_homework to authenticated;
grant update (due_on, subject, title, done_on) on public.home_homework to authenticated;
grant select, insert, update, delete on public.home_homework to service_role;

-- ===== Dove l'ho messo =====
create table if not exists public.home_places (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 parent_id uuid references public.home_places(id) on delete set null,
 kind text not null default 'furniture' check (kind in ('room','furniture','box','other')),
 name text not null check (char_length(btrim(name)) between 1 and 80),
 code text not null default '' check (char_length(code) <= 12),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 check (parent_id is distinct from id)
);
create index if not exists idx_home_places_home on public.home_places(home_id) where home_id is not null;
create index if not exists idx_home_places_user on public.home_places(user_id);
create index if not exists idx_home_places_parent on public.home_places(parent_id) where parent_id is not null;
comment on table public.home_places is 'Dove l''ho messo: stanze, mobili e scatole.';
create or replace function private.v133_place_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int := 0; up uuid;
begin
 if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
  -- Il posto che lo contiene è dello stesso spazio, e non è dentro di lui.
  if not exists(select 1 from public.home_places p where p.id = new.parent_id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id)) then
   raise exception 'Questo posto non è in questo spazio' using errcode = '23514';
  end if;
  up := new.parent_id;
  while up is not null loop
   n := n + 1;
   if up = new.id then raise exception 'Un posto non può stare dentro sé stesso' using errcode = '23514'; end if;
   if n > 8 then raise exception 'Troppi posti uno dentro l''altro' using errcode = '23514'; end if;
   select p.parent_id into up from public.home_places p where p.id = up;
  end loop;
 end if;
 if tg_op = 'UPDATE' then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_places:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_places x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 400 then raise exception 'Ci sono già 400 posti in questo spazio.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v133_place_guard() from public, anon, authenticated;
drop trigger if exists v133_place_guard on public.home_places;
create trigger v133_place_guard before insert or update on public.home_places for each row execute function private.v133_place_guard();
drop trigger if exists v83_to_bin on public.home_places;
create trigger v83_to_bin before delete on public.home_places for each row execute function private.v83_to_bin();
alter table public.home_places enable row level security;
drop policy if exists v133_read on public.home_places;
drop policy if exists v133_insert on public.home_places;
drop policy if exists v133_update on public.home_places;
drop policy if exists v133_delete on public.home_places;
create policy v133_read on public.home_places for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v133_insert on public.home_places for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v133_update on public.home_places for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v133_delete on public.home_places for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_places from anon, authenticated;
grant select, insert, delete on public.home_places to authenticated;
grant update (parent_id, kind, name, code, notes) on public.home_places to authenticated;
grant select, insert, update, delete on public.home_places to service_role;

create table if not exists public.home_things (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 place_id uuid references public.home_places(id) on delete set null,
 name text not null check (char_length(btrim(name)) between 1 and 120),
 notes text not null default '' check (char_length(notes) <= 300),
 moved_on date not null default current_date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_things_home on public.home_things(home_id) where home_id is not null;
create index if not exists idx_home_things_user on public.home_things(user_id);
create index if not exists idx_home_things_place on public.home_things(place_id) where place_id is not null;
comment on table public.home_things is 'Dove l''ho messo: le cose, ognuna nel suo posto.';
create or replace function private.v133_thing_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if new.place_id is not null and not exists(select 1 from public.home_places p where p.id = new.place_id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id)) then
  raise exception 'Questo posto non è in questo spazio' using errcode = '23514';
 end if;
 if tg_op = 'UPDATE' then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_things:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_things x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 4000 then raise exception 'Ci sono già 4000 cose in questo spazio.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v133_thing_guard() from public, anon, authenticated;
drop trigger if exists v133_thing_guard on public.home_things;
create trigger v133_thing_guard before insert or update on public.home_things for each row execute function private.v133_thing_guard();
drop trigger if exists v83_to_bin on public.home_things;
create trigger v83_to_bin before delete on public.home_things for each row execute function private.v83_to_bin();
alter table public.home_things enable row level security;
drop policy if exists v133_read on public.home_things;
drop policy if exists v133_insert on public.home_things;
drop policy if exists v133_update on public.home_things;
drop policy if exists v133_delete on public.home_things;
create policy v133_read on public.home_things for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v133_insert on public.home_things for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v133_update on public.home_things for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v133_delete on public.home_things for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_things from anon, authenticated;
grant select, insert, delete on public.home_things to authenticated;
grant update (place_id, name, notes, moved_on) on public.home_things to authenticated;
grant select, insert, update, delete on public.home_things to service_role;

-- ===== Calendario importato =====
alter table public.home_events add column if not exists source_uid text not null default '';
alter table public.home_events drop constraint if exists home_events_source_uid_check;
alter table public.home_events add constraint home_events_source_uid_check check (char_length(source_uid) <= 255);
create index if not exists idx_home_events_source on public.home_events(home_id, source_uid) where source_uid <> '';

-- ===== Spese di gruppo =====
create table if not exists public.home_groups (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 80),
 people jsonb not null default '[]'::jsonb check (jsonb_typeof(people) = 'array' and jsonb_array_length(people) between 1 and 30 and octet_length(people::text) <= 6000),
 notes text not null default '' check (char_length(notes) <= 500),
 closed_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_groups_home on public.home_groups(home_id) where home_id is not null;
create index if not exists idx_home_groups_user on public.home_groups(user_id);
comment on table public.home_groups is 'Spese di gruppo: una vacanza o una cena con altri.';
create table if not exists public.home_group_costs (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references public.home_groups(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null default 'cost' check (kind in ('cost','transfer')),
 title text not null default '' check (char_length(title) <= 120),
 on_date date not null,
 amount_cents int not null check (amount_cents between 1 and 100000000),
 paid_by text not null check (char_length(paid_by) between 1 and 12),
 shares jsonb not null check (jsonb_typeof(shares) = 'object' and shares <> '{}'::jsonb and octet_length(shares::text) <= 2000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_group_costs_group on public.home_group_costs(group_id, on_date);
create index if not exists idx_home_group_costs_created_by on public.home_group_costs(created_by);
comment on table public.home_group_costs is 'Spese di gruppo: le spese e i soldi già restituiti.';
create or replace function private.v133_group_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_groups g where g.id = target
  and case when edit then private.v19_can_edit(g.user_id, g.home_id) else private.v19_can_read(g.user_id, g.home_id) end)
$$;
revoke all on function private.v133_group_access(uuid, boolean) from public, anon;
grant execute on function private.v133_group_access(uuid, boolean) to authenticated, service_role;
create or replace function private.v133_group_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 -- Ogni persona ha un codice suo e un nome.
 if exists(select 1 from jsonb_array_elements(new.people) p where jsonb_typeof(p) <> 'object' or coalesce(p->>'id', '') !~ '^[a-z0-9]{1,12}$' or char_length(btrim(coalesce(p->>'name', ''))) not between 1 and 40)
    or (select count(distinct p->>'id') from jsonb_array_elements(new.people) p) <> jsonb_array_length(new.people) then
  raise exception 'Controlla le persone del gruppo' using errcode = '23514';
 end if;
 if tg_op = 'UPDATE' then
  -- Chi è in una spesa non si toglie.
  if new.people is distinct from old.people and exists(select 1 from public.home_group_costs c where c.group_id = new.id
     and exists(select 1 from (select c.paid_by as who union select jsonb_object_keys(c.shares)) u where not new.people @> jsonb_build_array(jsonb_build_object('id', u.who)))) then
   raise exception 'Questa persona è già in una spesa: non si può togliere' using errcode = '23514';
  end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('home_groups:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_groups x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 60 then raise exception 'Ci sono già 60 gruppi in questo spazio.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v133_group_guard() from public, anon, authenticated;
drop trigger if exists v133_group_guard on public.home_groups;
create trigger v133_group_guard before insert or update on public.home_groups for each row execute function private.v133_group_guard();
drop trigger if exists v83_to_bin on public.home_groups;
create trigger v83_to_bin before delete on public.home_groups for each row execute function private.v83_to_bin();
alter table public.home_groups enable row level security;
drop policy if exists v133_read on public.home_groups;
drop policy if exists v133_insert on public.home_groups;
drop policy if exists v133_update on public.home_groups;
drop policy if exists v133_delete on public.home_groups;
create policy v133_read on public.home_groups for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v133_insert on public.home_groups for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v133_update on public.home_groups for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v133_delete on public.home_groups for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_groups from anon, authenticated;
grant select, insert, delete on public.home_groups to authenticated;
grant update (title, people, notes, closed_on) on public.home_groups to authenticated;
grant select, insert, update, delete on public.home_groups to service_role;
create or replace function private.v133_group_cost_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; who jsonb;
begin
 select g.people into who from public.home_groups g where g.id = new.group_id;
 if who is not null and exists(select 1 from (select new.paid_by as id union select jsonb_object_keys(new.shares)) u where not who @> jsonb_build_array(jsonb_build_object('id', u.id))) then
  raise exception 'Questa persona non è nel gruppo' using errcode = '23514';
 end if;
 if exists(select 1 from jsonb_each(new.shares) e where jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric <= 0 or (e.value)::text::numeric > 1000) then
  raise exception 'Controlla le quote' using errcode = '23514';
 end if;
 if tg_op = 'UPDATE' then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_group_costs:' || new.group_id::text, 0));
 select count(*) into n from public.home_group_costs x where x.group_id = new.group_id;
 if n >= 1000 then raise exception 'Ci sono già 1000 spese in questo gruppo.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v133_group_cost_guard() from public, anon, authenticated;
drop trigger if exists v133_group_cost_guard on public.home_group_costs;
create trigger v133_group_cost_guard before insert or update on public.home_group_costs for each row execute function private.v133_group_cost_guard();
drop trigger if exists v83_to_bin on public.home_group_costs;
create trigger v83_to_bin before delete on public.home_group_costs for each row execute function private.v83_to_bin();
alter table public.home_group_costs enable row level security;
drop policy if exists v133_read on public.home_group_costs;
drop policy if exists v133_insert on public.home_group_costs;
drop policy if exists v133_update on public.home_group_costs;
drop policy if exists v133_delete on public.home_group_costs;
create policy v133_read on public.home_group_costs for select to authenticated using (private.v133_group_access(group_id, false));
create policy v133_insert on public.home_group_costs for insert to authenticated with check (created_by = (select auth.uid()) and private.v133_group_access(group_id, true));
create policy v133_update on public.home_group_costs for update to authenticated using (private.v133_group_access(group_id, true)) with check (private.v133_group_access(group_id, true));
create policy v133_delete on public.home_group_costs for delete to authenticated using (private.v133_group_access(group_id, true));
revoke all on public.home_group_costs from anon, authenticated;
grant select, insert, delete on public.home_group_costs to authenticated;
grant update (kind, title, on_date, amount_cents, paid_by, shares) on public.home_group_costs to authenticated;
grant select, insert, update, delete on public.home_group_costs to service_role;

-- ===== Foglietti =====
alter table public.home_notes drop constraint if exists home_notes_about_check;
alter table public.home_notes add constraint home_notes_about_check check (case
  when about is null then about_id is null and about_on is null and about_label = ''
  when about = 'day' then about_on is not null and about_id is null
  when about in ('bill','lesson','chore','task','trip','meal','event') then about_id is not null and about_on is null
  when about = 'shopping' then about_id is null and about_on is null
  else false end);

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
  'home_trips','home_trip_bookings','home_trip_items',
  'home_contacts',
  'home_fuel_logs',
  'home_procedures','home_procedure_docs',
  'home_appliances',
  'home_price_points',
  'home_vehicle_bookings',
  'home_subscriptions',
  'home_mortgages','home_mortgage_extras',
  'home_solar_systems','home_solar_readings',
  'home_heating_stocks','home_heating_moves',
  'home_incomes','home_income_entries',
  'home_policies','home_claims',
  'home_shifts','home_shift_days',
  'home_sizes','home_spaces',
  'home_handover_notes',
  'home_fines',
  'home_accounts','home_account_values',
  'home_care_people','home_care_slots','home_care_items','home_care_notes',
  'home_custody','home_custody_days','home_custody_costs',
  'home_materials',
  'home_wishes',
  'home_shift_types','home_shift_leaves','home_shift_swaps',
  'home_custody_periods','home_custody_items',
  'home_custody_requests','home_custody_log','home_custody_support','home_custody_payments',
  'home_covers',
  'home_payslips',
  'home_benefits',
  'home_safety_plans','home_safety_items','home_break_plans','home_lessons','home_meetings','home_meeting_points',
  'home_homework','home_places','home_things','home_groups','home_group_costs'));

-- Le regole di prima, con le tabelle nuove.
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
  when 'home_contacts' then $j${}$j$::jsonb
  when 'home_fuel_logs' then $j${"parent":{"table":"home_vehicles","key":"vehicle_id","missing":"Il veicolo di questo rifornimento non c'è più: ripristina prima il veicolo"}}$j$::jsonb
  when 'home_procedures' then $j${"children":[{"table":"home_procedure_docs","key":"procedure_id","as":"docs"}]}$j$::jsonb
  when 'home_procedure_docs' then $j${"parent":{"table":"home_procedures","key":"procedure_id","missing":"La pratica di questo documento non c'è più: ripristina prima la pratica"}}$j$::jsonb
  when 'home_appliances' then $j${}$j$::jsonb
  when 'home_price_points' then $j${}$j$::jsonb
  when 'home_vehicle_bookings' then $j${"parent":{"table":"home_vehicles","key":"vehicle_id","missing":"Il veicolo di questa prenotazione non c'è più: ripristina prima il veicolo"}}$j$::jsonb
  when 'home_subscriptions' then $j${}$j$::jsonb
  when 'home_mortgages' then $j${"children":[{"table":"home_mortgage_extras","key":"mortgage_id","as":"extras"}]}$j$::jsonb
  when 'home_mortgage_extras' then $j${"parent":{"table":"home_mortgages","key":"mortgage_id","missing":"Il mutuo di questa voce non c'è più: ripristina prima il mutuo"}}$j$::jsonb
  when 'home_solar_systems' then $j${"children":[{"table":"home_solar_readings","key":"system_id","as":"readings"}]}$j$::jsonb
  when 'home_solar_readings' then $j${"parent":{"table":"home_solar_systems","key":"system_id","missing":"L'impianto di questo mese non c'è più: ripristina prima l'impianto"}}$j$::jsonb
  when 'home_heating_stocks' then $j${"children":[{"table":"home_heating_moves","key":"stock_id","as":"moves"}]}$j$::jsonb
  when 'home_heating_moves' then $j${"parent":{"table":"home_heating_stocks","key":"stock_id","missing":"La scorta di questa riga non c'è più: ripristina prima la scorta"}}$j$::jsonb
  when 'home_incomes' then $j${"children":[{"table":"home_income_entries","key":"income_id","as":"entries"}]}$j$::jsonb
  when 'home_income_entries' then $j${"parent":{"table":"home_incomes","key":"income_id","missing":"L'entrata di questo mese non c'è più: ripristina prima l'entrata"}}$j$::jsonb
  when 'home_policies' then $j${"children":[{"table":"home_claims","key":"policy_id","as":"claims"}]}$j$::jsonb
  when 'home_claims' then $j${"parent":{"table":"home_policies","key":"policy_id","missing":"La polizza di questo sinistro non c'è più: ripristina prima la polizza"}}$j$::jsonb
  when 'home_shifts' then $j${"children":[{"table":"home_shift_days","key":"shift_id","as":"days"},{"table":"home_shift_types","key":"shift_id","as":"types"},{"table":"home_shift_leaves","key":"shift_id","as":"leaves"},{"table":"home_shift_swaps","key":"shift_id","as":"swaps"},{"table":"home_payslips","key":"shift_id","as":"payslips"}]}$j$::jsonb
  when 'home_shift_days' then $j${"parent":{"table":"home_shifts","key":"shift_id","missing":"I turni di questo giorno non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_sizes' then $j${}$j$::jsonb
  when 'home_spaces' then $j${}$j$::jsonb
  when 'home_handover_notes' then $j${}$j$::jsonb
  when 'home_fines' then $j${}$j$::jsonb
  when 'home_accounts' then $j${"children": [{"table": "home_account_values", "key": "account_id", "as": "values"}]}$j$::jsonb
  when 'home_account_values' then $j${"parent": {"table": "home_accounts", "key": "account_id", "missing": "Il conto di questo valore non c'è più: ripristina prima il conto"}}$j$::jsonb
  when 'home_care_people' then $j${"children": [{"table": "home_care_slots", "key": "care_id", "as": "slots"}, {"table": "home_care_items", "key": "care_id", "as": "items"}, {"table": "home_care_notes", "key": "care_id", "as": "visits"}]}$j$::jsonb
  when 'home_care_slots' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"},"links":[{"table":"home_care_notes","column":"care_slot_id","as":"visit_links"}]}$j$::jsonb
  when 'home_care_items' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_care_notes' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_custody' then $j${"children": [{"table": "home_custody_days", "key": "custody_id", "as": "days"}, {"table": "home_custody_costs", "key": "custody_id", "as": "costs"}, {"table": "home_custody_periods", "key": "custody_id", "as": "periods"}, {"table": "home_custody_items", "key": "custody_id", "as": "items"}, {"table": "home_custody_requests", "key": "custody_id", "as": "requests"}, {"table": "home_custody_log", "key": "custody_id", "as": "log"}, {"table": "home_custody_support", "key": "custody_id", "as": "support"}, {"table": "home_custody_payments", "key": "custody_id", "as": "payments"}]}$j$::jsonb
  when 'home_custody_days' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_costs' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_materials' then $j${}$j$::jsonb
  when 'home_wishes' then $j${"children": [{"table": "home_wish_votes", "key": "wish_id", "as": "votes"}]}$j$::jsonb
  when 'home_shift_types' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_leaves' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_swaps' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_custody_periods' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_items' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_requests' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_log' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_support' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_payments' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_covers' then $j${}$j$::jsonb
  when 'home_payslips' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_benefits' then $j${}$j$::jsonb
  when 'home_safety_plans' then $j${}$j$::jsonb
  when 'home_safety_items' then $j${}$j$::jsonb
  when 'home_break_plans' then $j${}$j$::jsonb
  when 'home_lessons' then $j${"parent": {"table": "home_students", "key": "student_id", "missing": "Il figlio di questa lezione non c'è più: ripristina prima il figlio"}}$j$::jsonb
  when 'home_meetings' then $j${"children":[{"table":"home_meeting_points","key":"meeting_id","as":"points"}]}$j$::jsonb
  when 'home_meeting_points' then $j${}$j$::jsonb
  when 'home_homework' then $j${"parent": {"table": "home_students", "key": "student_id", "missing": "Il figlio di questo compito non c'è più: ripristina prima il figlio"}}$j$::jsonb
  when 'home_places' then $j${"links":[{"table":"home_things","column":"place_id","as":"thing_links"},{"table":"home_places","column":"parent_id","as":"place_links"}]}$j$::jsonb
  when 'home_things' then $j${}$j$::jsonb
  when 'home_groups' then $j${"children":[{"table":"home_group_costs","key":"group_id","as":"costs"}]}$j$::jsonb
  when 'home_group_costs' then $j${"parent": {"table": "home_groups", "key": "group_id", "missing": "Il gruppo di questa spesa non c'è più: ripristina prima il gruppo"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

-- Un figlio porta con sé anche i compiti (le altre voci: v93 e v131).
do $do$
declare was text; def text;
begin
 select prosrc into strict was from pg_proc where oid = 'private.v88_bin_config(text)'::regprocedure;
 if strpos(was, '"home_homework"') = 0 then
  def := replace(was, '{"table":"home_lessons","key":"student_id","as":"lessons"}', '{"table":"home_lessons","key":"student_id","as":"lessons"},{"table":"home_homework","key":"student_id","as":"homework"}');
  if def = was then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  execute format('create or replace function private.v88_bin_config(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
end $do$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
