-- Casa in Ordine: turni di lavoro, il mese (scelta dell'utente del 28 dicembre 2026, giro 20).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v121_da_fare.sql. Rieseguibile.
--
-- home_shifts prende in più: roster (i turni cambiano ogni mese e si scrivono giorno per giorno), sleep_until (dopo una
-- notte dorme fino a quell'ora), le ore da contratto, le fasce e le cifre per stimare notturno, festivo e straordinario, e
-- se i turni vanno nel calendario del telefono. home_shift_days: la sigla, il tipo di giorno (lavoro, riposo, ferie,
-- malattia, reperibilità) e le ore in più o in meno. home_shift_types: le sigle (M, P, N…) con orario, pausa e colore.
-- home_shift_leaves: ferie e permessi che spettano in un anno. home_shift_swaps: i cambi con i colleghi. I conti sono in
-- lib/roster.mjs. Accesso come i turni. Limiti per persona: 24 sigle, 200 voci di ferie, 500 cambi.
begin;

alter table public.home_shifts add column if not exists roster boolean not null default false;
alter table public.home_shifts add column if not exists sleep_until time;
alter table public.home_shifts add column if not exists week_minutes smallint check (week_minutes between 1 and 4800);
alter table public.home_shifts add column if not exists night_from time not null default '22:00';
alter table public.home_shifts add column if not exists night_to time not null default '06:00';
alter table public.home_shifts add column if not exists night_cents integer check (night_cents between 0 and 100000);
alter table public.home_shifts add column if not exists holiday_cents integer check (holiday_cents between 0 and 100000);
alter table public.home_shifts add column if not exists overtime_cents integer check (overtime_cents between 0 and 100000);
alter table public.home_shifts add column if not exists in_calendar boolean not null default false;
grant update (roster, sleep_until, week_minutes, night_from, night_to, night_cents, holiday_cents, overtime_cents, in_calendar) on public.home_shifts to authenticated;

alter table public.home_shift_days add column if not exists code text not null default '' check (char_length(code) <= 4);
alter table public.home_shift_days add column if not exists kind text not null default 'work' check (kind in ('work','rest','leave','sick','oncall'));
alter table public.home_shift_days add column if not exists extra_minutes smallint not null default 0 check (extra_minutes between -960 and 960);
grant update (code, kind, extra_minutes) on public.home_shift_days to authenticated;

create table if not exists public.home_shift_types (
 id uuid primary key default gen_random_uuid(),
 shift_id uuid not null references public.home_shifts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 code text not null check (code ~ '^[^[:space:],;|]{1,4}$'),
 name text not null default '' check (char_length(name) <= 40),
 slot text not null default '' check (slot ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9])?$'),
 kind text not null default 'work' check (kind in ('work','rest','leave','sick','oncall')),
 break_minutes smallint not null default 0 check (break_minutes between 0 and 240),
 tone smallint not null default 0 check (tone between 0 and 7),
 created_at timestamptz not null default now(),
 check ((kind in ('work','oncall')) = (slot <> '')),
 unique (shift_id, code)
);
create index if not exists idx_home_shift_types_created_by on public.home_shift_types(created_by);
comment on table public.home_shift_types is 'Turni: le sigle di una persona, con orario, pausa e colore.';

create table if not exists public.home_shift_leaves (
 id uuid primary key default gen_random_uuid(),
 shift_id uuid not null references public.home_shifts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 year smallint not null check (year between 2000 and 2100),
 kind text not null default 'leave' check (kind in ('leave','permit')),
 unit text not null default 'days' check (unit in ('days','hours')),
 amount numeric(6,2) not null check (amount between 0 and 2000),
 created_at timestamptz not null default now(),
 unique (shift_id, year, kind)
);
create index if not exists idx_home_shift_leaves_created_by on public.home_shift_leaves(created_by);
comment on table public.home_shift_leaves is 'Turni: ferie e permessi che spettano in un anno.';

create table if not exists public.home_shift_swaps (
 id uuid primary key default gen_random_uuid(),
 shift_id uuid not null references public.home_shifts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 colleague text not null check (char_length(btrim(colleague)) between 1 and 40),
 given_on date check (given_on >= date '2000-01-01'),
 taken_on date check (taken_on >= date '2000-01-01'),
 closed_on date,
 note text not null default '' check (char_length(note) <= 80),
 created_at timestamptz not null default now(),
 check (given_on is not null or taken_on is not null)
);
create index if not exists idx_home_shift_swaps_shift_id on public.home_shift_swaps(shift_id, created_at);
create index if not exists idx_home_shift_swaps_created_by on public.home_shift_swaps(created_by);
comment on table public.home_shift_swaps is 'Turni: i cambi con i colleghi. given_on: l''ha fatto il collega; taken_on: l''ho fatto io per lui.';

create or replace function private.v122_type_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_shifts p where p.id = new.shift_id for no key update;
 select count(*) into n from public.home_shift_types x where x.shift_id = new.shift_id;
 if n >= 24 then raise exception 'Ci sono già 24 sigle per questi turni.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v122_type_guard() from public, anon, authenticated;
drop trigger if exists v122_type_guard on public.home_shift_types;
create trigger v122_type_guard before insert on public.home_shift_types for each row execute function private.v122_type_guard();

create or replace function private.v122_leave_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_shifts p where p.id = new.shift_id for no key update;
 select count(*) into n from public.home_shift_leaves x where x.shift_id = new.shift_id;
 if n >= 200 then raise exception 'Ci sono già 200 voci di ferie e permessi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v122_leave_guard() from public, anon, authenticated;
drop trigger if exists v122_leave_guard on public.home_shift_leaves;
create trigger v122_leave_guard before insert on public.home_shift_leaves for each row execute function private.v122_leave_guard();

create or replace function private.v122_swap_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_shifts p where p.id = new.shift_id for no key update;
 select count(*) into n from public.home_shift_swaps x where x.shift_id = new.shift_id;
 if n >= 500 then raise exception 'Ci sono già 500 cambi: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v122_swap_guard() from public, anon, authenticated;
drop trigger if exists v122_swap_guard on public.home_shift_swaps;
create trigger v122_swap_guard before insert on public.home_shift_swaps for each row execute function private.v122_swap_guard();

drop trigger if exists v83_to_bin on public.home_shift_types;
create trigger v83_to_bin before delete on public.home_shift_types for each row execute function private.v83_to_bin();
alter table public.home_shift_types enable row level security;
drop policy if exists v122_read on public.home_shift_types;
drop policy if exists v122_insert on public.home_shift_types;
drop policy if exists v122_update on public.home_shift_types;
drop policy if exists v122_delete on public.home_shift_types;
create policy v122_read on public.home_shift_types for select to authenticated using (private.v113_shift_access(shift_id, false));
create policy v122_insert on public.home_shift_types for insert to authenticated with check (created_by = (select auth.uid()) and private.v113_shift_access(shift_id, true));
create policy v122_update on public.home_shift_types for update to authenticated using (private.v113_shift_access(shift_id, true)) with check (private.v113_shift_access(shift_id, true));
create policy v122_delete on public.home_shift_types for delete to authenticated using (private.v113_shift_access(shift_id, true));
revoke all on public.home_shift_types from anon, authenticated;
grant select, insert, delete on public.home_shift_types to authenticated;
grant update (code, name, slot, kind, break_minutes, tone) on public.home_shift_types to authenticated;
grant select, insert, update, delete on public.home_shift_types to service_role;
drop trigger if exists v83_to_bin on public.home_shift_leaves;
create trigger v83_to_bin before delete on public.home_shift_leaves for each row execute function private.v83_to_bin();
alter table public.home_shift_leaves enable row level security;
drop policy if exists v122_read on public.home_shift_leaves;
drop policy if exists v122_insert on public.home_shift_leaves;
drop policy if exists v122_update on public.home_shift_leaves;
drop policy if exists v122_delete on public.home_shift_leaves;
create policy v122_read on public.home_shift_leaves for select to authenticated using (private.v113_shift_access(shift_id, false));
create policy v122_insert on public.home_shift_leaves for insert to authenticated with check (created_by = (select auth.uid()) and private.v113_shift_access(shift_id, true));
create policy v122_update on public.home_shift_leaves for update to authenticated using (private.v113_shift_access(shift_id, true)) with check (private.v113_shift_access(shift_id, true));
create policy v122_delete on public.home_shift_leaves for delete to authenticated using (private.v113_shift_access(shift_id, true));
revoke all on public.home_shift_leaves from anon, authenticated;
grant select, insert, delete on public.home_shift_leaves to authenticated;
grant update (year, kind, unit, amount) on public.home_shift_leaves to authenticated;
grant select, insert, update, delete on public.home_shift_leaves to service_role;
drop trigger if exists v83_to_bin on public.home_shift_swaps;
create trigger v83_to_bin before delete on public.home_shift_swaps for each row execute function private.v83_to_bin();
alter table public.home_shift_swaps enable row level security;
drop policy if exists v122_read on public.home_shift_swaps;
drop policy if exists v122_insert on public.home_shift_swaps;
drop policy if exists v122_update on public.home_shift_swaps;
drop policy if exists v122_delete on public.home_shift_swaps;
create policy v122_read on public.home_shift_swaps for select to authenticated using (private.v113_shift_access(shift_id, false));
create policy v122_insert on public.home_shift_swaps for insert to authenticated with check (created_by = (select auth.uid()) and private.v113_shift_access(shift_id, true));
create policy v122_update on public.home_shift_swaps for update to authenticated using (private.v113_shift_access(shift_id, true)) with check (private.v113_shift_access(shift_id, true));
create policy v122_delete on public.home_shift_swaps for delete to authenticated using (private.v113_shift_access(shift_id, true));
revoke all on public.home_shift_swaps from anon, authenticated;
grant select, insert, delete on public.home_shift_swaps to authenticated;
grant update (colleague, given_on, taken_on, closed_on, note) on public.home_shift_swaps to authenticated;
grant select, insert, update, delete on public.home_shift_swaps to service_role;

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
  'home_shift_types','home_shift_leaves','home_shift_swaps'));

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
  when 'home_shifts' then $j${"children":[{"table":"home_shift_days","key":"shift_id","as":"days"},{"table":"home_shift_types","key":"shift_id","as":"types"},{"table":"home_shift_leaves","key":"shift_id","as":"leaves"},{"table":"home_shift_swaps","key":"shift_id","as":"swaps"}]}$j$::jsonb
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
  when 'home_materials' then $j${}$j$::jsonb
  when 'home_wishes' then $j${"children": [{"table": "home_wish_votes", "key": "wish_id", "as": "votes"}]}$j$::jsonb
  when 'home_shift_types' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_leaves' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_swaps' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
