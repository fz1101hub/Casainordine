-- Casa in Ordine: figli con due case, feste e valigia (scelta dell'utente del 28 dicembre 2026, giro 20).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v122_turni_mese.sql. Rieseguibile.
--
-- home_custody prende in più: quale delle due è questa casa (here), i nomi dei genitori, se al cambio chi riceve i figli li
-- prende all'uscita da scuola (swap_school) e se chi li ha quel giorno li accompagna e li va a prendere (rides).
-- home_custody_periods: feste e vacanze, ogni anno negli stessi giorni (yearly), contate da Pasqua (easter) o una volta sola
-- (once); even_place e odd_place: con chi stanno negli anni pari e in quelli dispari. home_custody_items: le cose che vanno
-- avanti e indietro (follows) e dove sono adesso. I conti sono in lib/custody.mjs. Accesso come il calendario. Limiti per
-- calendario: 60 feste, 200 cose.
begin;

alter table public.home_custody add column if not exists here text not null default 'a' check (here in ('a','b'));
alter table public.home_custody add column if not exists parent_a text not null default '' check (char_length(parent_a) <= 40);
alter table public.home_custody add column if not exists parent_b text not null default '' check (char_length(parent_b) <= 40);
alter table public.home_custody add column if not exists swap_school boolean not null default false;
alter table public.home_custody add column if not exists rides boolean not null default false;
grant update (here, parent_a, parent_b, swap_school, rides) on public.home_custody to authenticated;

create table if not exists public.home_custody_periods (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 name text not null check (char_length(btrim(name)) between 1 and 60),
 rule text not null default 'yearly' check (rule in ('yearly','easter','once')),
 from_on date check (from_on >= date '2000-01-01'),
 to_on date,
 from_offset smallint check (from_offset between -14 and 14),
 to_offset smallint check (to_offset between -14 and 14),
 even_place text not null check (even_place in ('a','b')),
 odd_place text not null check (odd_place in ('a','b')),
 created_at timestamptz not null default now(),
 constraint home_custody_periods_days check (case when rule = 'easter' then from_on is null and to_on is null and from_offset is not null and to_offset is not null and to_offset >= from_offset
  else from_on is not null and to_on is not null and from_offset is null and to_offset is null and to_on >= from_on and to_on - from_on < 120 end)
);
create index if not exists idx_home_custody_periods_custody_id on public.home_custody_periods(custody_id, created_at);
create index if not exists idx_home_custody_periods_created_by on public.home_custody_periods(created_by);
comment on table public.home_custody_periods is 'Figli con due case: feste e vacanze, un anno per uno.';

create table if not exists public.home_custody_items (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 1 and 80),
 follows boolean not null default false,
 place text not null default 'a' check (place in ('a','b')),
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_custody_items_custody_id on public.home_custody_items(custody_id, created_at);
create index if not exists idx_home_custody_items_created_by on public.home_custody_items(created_by);
comment on table public.home_custody_items is 'Figli con due case: le cose che vanno avanti e indietro.';

create or replace function private.v123_period_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_periods x where x.custody_id = new.custody_id;
 if n >= 60 then raise exception 'Ci sono già 60 feste e vacanze: elimina quelle passate.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v123_period_guard() from public, anon, authenticated;
drop trigger if exists v123_period_guard on public.home_custody_periods;
create trigger v123_period_guard before insert on public.home_custody_periods for each row execute function private.v123_period_guard();

create or replace function private.v123_item_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_items x where x.custody_id = new.custody_id;
 if n >= 200 then raise exception 'Ci sono già 200 cose: elimina quelle che non servono più.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v123_item_guard() from public, anon, authenticated;
drop trigger if exists v123_item_guard on public.home_custody_items;
create trigger v123_item_guard before insert on public.home_custody_items for each row execute function private.v123_item_guard();

drop trigger if exists v83_to_bin on public.home_custody_periods;
create trigger v83_to_bin before delete on public.home_custody_periods for each row execute function private.v83_to_bin();
alter table public.home_custody_periods enable row level security;
drop policy if exists v123_read on public.home_custody_periods;
drop policy if exists v123_insert on public.home_custody_periods;
drop policy if exists v123_update on public.home_custody_periods;
drop policy if exists v123_delete on public.home_custody_periods;
create policy v123_read on public.home_custody_periods for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v123_insert on public.home_custody_periods for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v123_update on public.home_custody_periods for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v123_delete on public.home_custody_periods for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_periods from anon, authenticated;
grant select, insert, delete on public.home_custody_periods to authenticated;
grant update (name, rule, from_on, to_on, from_offset, to_offset, even_place, odd_place) on public.home_custody_periods to authenticated;
grant select, insert, update, delete on public.home_custody_periods to service_role;
drop trigger if exists v83_to_bin on public.home_custody_items;
create trigger v83_to_bin before delete on public.home_custody_items for each row execute function private.v83_to_bin();
alter table public.home_custody_items enable row level security;
drop policy if exists v123_read on public.home_custody_items;
drop policy if exists v123_insert on public.home_custody_items;
drop policy if exists v123_update on public.home_custody_items;
drop policy if exists v123_delete on public.home_custody_items;
create policy v123_read on public.home_custody_items for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v123_insert on public.home_custody_items for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v123_update on public.home_custody_items for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v123_delete on public.home_custody_items for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_items from anon, authenticated;
grant select, insert, delete on public.home_custody_items to authenticated;
grant update (title, follows, place, note) on public.home_custody_items to authenticated;
grant select, insert, update, delete on public.home_custody_items to service_role;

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
  'home_custody_periods','home_custody_items'));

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
  when 'home_custody' then $j${"children": [{"table": "home_custody_days", "key": "custody_id", "as": "days"}, {"table": "home_custody_costs", "key": "custody_id", "as": "costs"}, {"table": "home_custody_periods", "key": "custody_id", "as": "periods"}, {"table": "home_custody_items", "key": "custody_id", "as": "items"}]}$j$::jsonb
  when 'home_custody_days' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_costs' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_materials' then $j${}$j$::jsonb
  when 'home_wishes' then $j${"children": [{"table": "home_wish_votes", "key": "wish_id", "as": "votes"}]}$j$::jsonb
  when 'home_shift_types' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_leaves' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_swaps' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_custody_periods' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_items' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
