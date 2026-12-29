-- Casa in Ordine: il controllo della busta paga (scelta dell'utente del 28 dicembre 2026, giro 21).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v126_coperture.sql. Rieseguibile.
--
-- home_payslips: che cosa c'è scritto sulla busta paga per il lavoro di un mese (month: il mese lavorato, non quello in cui si
-- paga: di solito notti e festivi arrivano il mese dopo). Ore o turni di notturno e festivo, straordinari, ore lavorate, ferie
-- rimaste; gli importi sono lordi, in centesimi. Quello che resta vuoto non si confronta. asked_on: quando si è chiesto
-- all'ufficio paghe; settled_on: a posto. I conti sono in lib/payslip.mjs. Accesso come i turni da cui dipende. Limite: 600.
begin;

create table if not exists public.home_payslips (
 id uuid primary key default gen_random_uuid(),
 shift_id uuid not null references public.home_shifts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 month date not null check (month >= date '2000-01-01' and extract(day from month) = 1),
 worked_hours numeric(6,2) check (worked_hours between 0 and 744),
 night_qty numeric(6,2) check (night_qty between 0 and 744),
 night_unit text not null default 'hours' check (night_unit in ('hours','shifts')),
 night_cents integer check (night_cents between 0 and 10000000),
 holiday_qty numeric(6,2) check (holiday_qty between 0 and 744),
 holiday_unit text not null default 'hours' check (holiday_unit in ('hours','shifts')),
 holiday_cents integer check (holiday_cents between 0 and 10000000),
 overtime_hours numeric(6,2) check (overtime_hours between 0 and 744),
 overtime_cents integer check (overtime_cents between 0 and 10000000),
 leave_left numeric(6,2) check (leave_left between -1000 and 2000),
 note text not null default '' check (char_length(note) <= 200),
 asked_on date,
 settled_on date,
 created_at timestamptz not null default now(),
 unique (shift_id, month)
);
create index if not exists idx_home_payslips_created_by on public.home_payslips(created_by);
comment on table public.home_payslips is 'Turni: che cosa c''è scritto sulla busta paga di un mese di lavoro.';

create or replace function private.v127_payslip_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_shifts p where p.id = new.shift_id for no key update;
 select count(*) into n from public.home_payslips x where x.shift_id = new.shift_id;
 if n >= 600 then raise exception 'Ci sono già 600 buste paga: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v127_payslip_guard() from public, anon, authenticated;
drop trigger if exists v127_payslip_guard on public.home_payslips;
create trigger v127_payslip_guard before insert on public.home_payslips for each row execute function private.v127_payslip_guard();

drop trigger if exists v83_to_bin on public.home_payslips;
create trigger v83_to_bin before delete on public.home_payslips for each row execute function private.v83_to_bin();
alter table public.home_payslips enable row level security;
drop policy if exists v127_read on public.home_payslips;
drop policy if exists v127_insert on public.home_payslips;
drop policy if exists v127_update on public.home_payslips;
drop policy if exists v127_delete on public.home_payslips;
create policy v127_read on public.home_payslips for select to authenticated using (private.v113_shift_access(shift_id, false));
create policy v127_insert on public.home_payslips for insert to authenticated with check (created_by = (select auth.uid()) and private.v113_shift_access(shift_id, true));
create policy v127_update on public.home_payslips for update to authenticated using (private.v113_shift_access(shift_id, true)) with check (private.v113_shift_access(shift_id, true));
create policy v127_delete on public.home_payslips for delete to authenticated using (private.v113_shift_access(shift_id, true));
revoke all on public.home_payslips from anon, authenticated;
grant select, insert, delete on public.home_payslips to authenticated;
grant update (month, worked_hours, night_qty, night_unit, night_cents, holiday_qty, holiday_unit, holiday_cents, overtime_hours, overtime_cents, leave_left, note, asked_on, settled_on) on public.home_payslips to authenticated;
grant select, insert, update, delete on public.home_payslips to service_role;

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
  'home_payslips'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
