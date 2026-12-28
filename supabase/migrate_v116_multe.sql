-- Casa in Ordine: multe e verbali (scelta dell'utente del 28 dicembre 2026, giro 19).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v115_se_non_ci_sono.sql. Rieseguibile.
--
-- home_fines: un verbale: chi l'ha mandato, per che cosa, quando è arrivato, quanto si paga e fino a quando. reduced_by:
-- ultimo giorno con lo sconto; pay_by: ultimo giorno per l'importo intero; driver_by: comunicare chi guidava; judge_by e
-- prefect_by: ricorso. Le date le propone l'app (lib/fines.mjs) e si correggono con quelle scritte sul verbale. Accesso come
-- le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 300 per spazio.
begin;

create table if not exists public.home_fines (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 authority text not null check (char_length(btrim(authority)) between 1 and 80),
 kind text not null default 'other' check (kind in ('speed','parking','ztl','light','phone','belt','insurance','other')),
 number text not null default '' check (char_length(number) <= 60),
 vehicle text not null default '' check (char_length(vehicle) <= 60),
 driver text not null default '' check (char_length(driver) <= 60),
 place text not null default '' check (char_length(place) <= 120),
 happened_on date not null check (happened_on >= date '2000-01-01'),
 received_on date not null,
 full_cents integer not null check (full_cents between 1 and 10000000),
 reduced_cents integer check (reduced_cents between 1 and 10000000),
 reduced_by date,
 pay_by date not null,
 judge_by date,
 prefect_by date,
 driver_by date,
 driver_sent_on date,
 points smallint not null default 0 check (points between 0 and 30),
 appeal text not null default '' check (appeal in ('','judge','prefect')),
 appealed_on date,
 appeal_result text not null default '' check (appeal_result in ('','won','lost')),
 paid_on date,
 paid_cents integer check (paid_cents between 1 and 20000000),
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint home_fines_dates check (received_on >= happened_on and pay_by >= received_on and (reduced_by is null or reduced_by between received_on and pay_by)),
 constraint home_fines_reduced check ((reduced_cents is null) = (reduced_by is null) and coalesce(reduced_cents, 1) <= full_cents),
 constraint home_fines_appeal check (case when appeal = '' then appealed_on is null and appeal_result = '' else appealed_on is not null end),
 constraint home_fines_paid check ((paid_on is null) = (paid_cents is null))
);
create index if not exists idx_home_fines_home on public.home_fines(home_id) where home_id is not null;
create index if not exists idx_home_fines_user on public.home_fines(user_id);
create index if not exists idx_home_fines_open on public.home_fines(pay_by) where paid_on is null and remind;
comment on table public.home_fines is 'Multe: scadenze per pagare con lo sconto e per intero, chi guidava, ricorso.';

create or replace function private.v116_fine_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_fines:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_fines x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 multe: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v116_fine_guard() from public, anon, authenticated;
drop trigger if exists v116_fine_guard on public.home_fines;
create trigger v116_fine_guard before insert or update on public.home_fines for each row execute function private.v116_fine_guard();

drop trigger if exists v83_to_bin on public.home_fines;
create trigger v83_to_bin before delete on public.home_fines for each row execute function private.v83_to_bin();
alter table public.home_fines enable row level security;
drop policy if exists v116_read on public.home_fines;
drop policy if exists v116_insert on public.home_fines;
drop policy if exists v116_update on public.home_fines;
drop policy if exists v116_delete on public.home_fines;
create policy v116_read on public.home_fines for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v116_insert on public.home_fines for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v116_update on public.home_fines for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v116_delete on public.home_fines for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_fines from anon, authenticated;
grant select, insert, delete on public.home_fines to authenticated;
grant update (authority, kind, number, vehicle, driver, place, happened_on, received_on, full_cents, reduced_cents, reduced_by, pay_by, judge_by, prefect_by, driver_by, driver_sent_on, points, appeal, appealed_on, appeal_result, paid_on, paid_cents, remind, notes) on public.home_fines to authenticated;
grant select, insert, update, delete on public.home_fines to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_fines boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating','policy','fine'));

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
  'home_fines'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
