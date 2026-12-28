-- Casa in Ordine: figli con due case (scelta dell'utente del 28 dicembre 2026, giro 19).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v118_assistenza.sql. Rieseguibile.
--
-- home_custody: i figli, le due case ('a' e 'b') e dove dormono notte per notte: un elenco che ricomincia da capo contando da
-- starts_on (14 caselle per due settimane). home_custody_days: una notte diversa dal solito. home_custody_costs: le spese per
-- i figli da dividere; share_a: la parte di 'a' in percentuale, se diversa da quella solita. I conti sono in
-- lib/custody.mjs. Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 6
-- calendari per spazio; per ognuno 1500 notti diverse e 2000 spese.
begin;

create table if not exists public.home_custody (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 children text not null check (char_length(btrim(children)) between 1 and 80),
 home_a text not null check (char_length(btrim(home_a)) between 1 and 40),
 home_b text not null check (char_length(btrim(home_b)) between 1 and 40),
 starts_on date not null check (starts_on >= date '2000-01-01'),
 ends_on date,
 nights text[] not null check (cardinality(nights) between 1 and 56 and nights <@ array['a','b']),
 swap_time time,
 swap_place text not null default '' check (char_length(swap_place) <= 80),
 share_a smallint not null default 50 check (share_a between 0 and 100),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_on is null or ends_on >= starts_on)
);
create index if not exists idx_home_custody_home on public.home_custody(home_id) where home_id is not null;
create index if not exists idx_home_custody_user on public.home_custody(user_id);
comment on table public.home_custody is 'Figli con due case: dove dormono, notte per notte.';

create table if not exists public.home_custody_days (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null check (on_date >= date '2000-01-01'),
 place text not null check (place in ('a','b')),
 note text not null default '' check (char_length(note) <= 80),
 created_at timestamptz not null default now(),
 unique (custody_id, on_date)
);
create index if not exists idx_home_custody_days_created_by on public.home_custody_days(created_by);
comment on table public.home_custody_days is 'Figli con due case: notti diverse dal solito.';

create table if not exists public.home_custody_costs (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 kind text not null default 'other' check (kind in ('school','health','sport','clothes','trip','other')),
 amount_cents integer not null check (amount_cents between 1 and 100000000),
 on_date date not null check (on_date >= date '2000-01-01'),
 paid_by text not null check (paid_by in ('a','b')),
 share_a smallint check (share_a between 0 and 100),
 settled_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_custody_costs_custody_id on public.home_custody_costs(custody_id, on_date);
create index if not exists idx_home_custody_costs_created_by on public.home_custody_costs(created_by);
comment on table public.home_custody_costs is 'Figli con due case: spese da dividere.';

create or replace function private.v119_custody_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_custody:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_custody x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 6 then raise exception 'Ci sono già 6 calendari: elimina quelli finiti.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v119_custody_guard() from public, anon, authenticated;
drop trigger if exists v119_custody_guard on public.home_custody;
create trigger v119_custody_guard before insert or update on public.home_custody for each row execute function private.v119_custody_guard();

create or replace function private.v119_day_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_days x where x.custody_id = new.custody_id;
 if n >= 1500 then raise exception 'Ci sono già 1500 notti diverse dal solito.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v119_day_guard() from public, anon, authenticated;
drop trigger if exists v119_day_guard on public.home_custody_days;
create trigger v119_day_guard before insert on public.home_custody_days for each row execute function private.v119_day_guard();

create or replace function private.v119_cost_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_costs x where x.custody_id = new.custody_id;
 if n >= 2000 then raise exception 'Ci sono già 2000 spese: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v119_cost_guard() from public, anon, authenticated;
drop trigger if exists v119_cost_guard on public.home_custody_costs;
create trigger v119_cost_guard before insert on public.home_custody_costs for each row execute function private.v119_cost_guard();

create or replace function private.v119_custody_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_custody p where p.id = target
  and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
$$;
revoke all on function private.v119_custody_access(uuid, boolean) from public, anon;
grant execute on function private.v119_custody_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_custody;
create trigger v83_to_bin before delete on public.home_custody for each row execute function private.v83_to_bin();
alter table public.home_custody enable row level security;
drop policy if exists v119_read on public.home_custody;
drop policy if exists v119_insert on public.home_custody;
drop policy if exists v119_update on public.home_custody;
drop policy if exists v119_delete on public.home_custody;
create policy v119_read on public.home_custody for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v119_insert on public.home_custody for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v119_update on public.home_custody for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v119_delete on public.home_custody for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_custody from anon, authenticated;
grant select, insert, delete on public.home_custody to authenticated;
grant update (children, home_a, home_b, starts_on, ends_on, nights, swap_time, swap_place, share_a, notes) on public.home_custody to authenticated;
grant select, insert, update, delete on public.home_custody to service_role;
drop trigger if exists v83_to_bin on public.home_custody_days;
create trigger v83_to_bin before delete on public.home_custody_days for each row execute function private.v83_to_bin();
alter table public.home_custody_days enable row level security;
drop policy if exists v119_read on public.home_custody_days;
drop policy if exists v119_insert on public.home_custody_days;
drop policy if exists v119_update on public.home_custody_days;
drop policy if exists v119_delete on public.home_custody_days;
create policy v119_read on public.home_custody_days for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v119_insert on public.home_custody_days for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v119_update on public.home_custody_days for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v119_delete on public.home_custody_days for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_days from anon, authenticated;
grant select, insert, delete on public.home_custody_days to authenticated;
grant update (on_date, place, note) on public.home_custody_days to authenticated;
grant select, insert, update, delete on public.home_custody_days to service_role;
drop trigger if exists v83_to_bin on public.home_custody_costs;
create trigger v83_to_bin before delete on public.home_custody_costs for each row execute function private.v83_to_bin();
alter table public.home_custody_costs enable row level security;
drop policy if exists v119_read on public.home_custody_costs;
drop policy if exists v119_insert on public.home_custody_costs;
drop policy if exists v119_update on public.home_custody_costs;
drop policy if exists v119_delete on public.home_custody_costs;
create policy v119_read on public.home_custody_costs for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v119_insert on public.home_custody_costs for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v119_update on public.home_custody_costs for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v119_delete on public.home_custody_costs for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_costs from anon, authenticated;
grant select, insert, delete on public.home_custody_costs to authenticated;
grant update (title, kind, amount_cents, on_date, paid_by, share_a, settled_on) on public.home_custody_costs to authenticated;
grant select, insert, update, delete on public.home_custody_costs to service_role;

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
  'home_custody','home_custody_days','home_custody_costs'));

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
  when 'home_shifts' then $j${"children":[{"table":"home_shift_days","key":"shift_id","as":"days"}]}$j$::jsonb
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
  when 'home_custody' then $j${"children": [{"table": "home_custody_days", "key": "custody_id", "as": "days"}, {"table": "home_custody_costs", "key": "custody_id", "as": "costs"}]}$j$::jsonb
  when 'home_custody_days' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_costs' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
