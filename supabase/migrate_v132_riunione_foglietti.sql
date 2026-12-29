-- Casa in Ordine: riunione di famiglia e altri foglietti (scelte dell'utente del 29 dicembre 2026, giro 23).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v131_vacanze_lezioni.sql. Rieseguibile.
--
-- - foglietti (home_notes, v130): anche su una lezione, un turno delle faccende, un'attività e un viaggio;
-- - home_meeting_settings: il giorno e l'ora della riunione, uno per spazio. Avviso 'meeting' (push_meetings) quel giorno;
-- - home_meetings: le riunioni fatte, con due righe di riassunto. Una al giorno. Limite: 200 per spazio;
-- - home_meeting_points: le cose di cui parlare e i grazie. Finché non si chiude la riunione meeting_id è vuoto; quello di cui non si
--   è deciso niente resta per la volta dopo. Limite: 300 per spazio.
-- Accesso come le altre voci della casa: chi modifica scrive, chi legge soltanto guarda.
begin;

-- ===== Foglietti =====
alter table public.home_notes drop constraint if exists home_notes_about_check;
alter table public.home_notes add constraint home_notes_about_check check (case
  when about is null then about_id is null and about_on is null and about_label = ''
  when about = 'day' then about_on is not null and about_id is null
  when about in ('bill','lesson','chore','task','trip') then about_id is not null and about_on is null
  when about = 'shopping' then about_id is null and about_on is null
  else false end);

-- ===== Riunione di famiglia =====
create table if not exists public.home_meeting_settings (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 weekday smallint not null default 7 check (weekday between 1 and 7),
 at_time time,
 created_at timestamptz not null default now()
);
create unique index if not exists uq_home_meeting_settings_home on public.home_meeting_settings(home_id) where home_id is not null;
create unique index if not exists uq_home_meeting_settings_user on public.home_meeting_settings(user_id) where home_id is null;
create index if not exists idx_home_meeting_settings_user on public.home_meeting_settings(user_id);
comment on table public.home_meeting_settings is 'Riunione di famiglia: il giorno e l''ora.';
alter table public.home_meeting_settings enable row level security;
drop policy if exists v132_read on public.home_meeting_settings;
drop policy if exists v132_insert on public.home_meeting_settings;
drop policy if exists v132_update on public.home_meeting_settings;
drop policy if exists v132_delete on public.home_meeting_settings;
create policy v132_read on public.home_meeting_settings for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v132_insert on public.home_meeting_settings for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v132_update on public.home_meeting_settings for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v132_delete on public.home_meeting_settings for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_meeting_settings from anon, authenticated;
grant select, insert, delete on public.home_meeting_settings to authenticated;
grant update (weekday, at_time) on public.home_meeting_settings to authenticated;
grant select, insert, update, delete on public.home_meeting_settings to service_role;

create table if not exists public.home_meetings (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 held_on date not null check (held_on >= date '2000-01-01'),
 summary text not null default '' check (char_length(summary) <= 1000),
 created_at timestamptz not null default now()
);
create unique index if not exists uq_home_meetings_home on public.home_meetings(home_id, held_on) where home_id is not null;
create unique index if not exists uq_home_meetings_user on public.home_meetings(user_id, held_on) where home_id is null;
create index if not exists idx_home_meetings_user on public.home_meetings(user_id);
comment on table public.home_meetings is 'Riunione di famiglia: quelle fatte.';
create or replace function private.v132_meeting_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_meetings:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_meetings x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 200 then raise exception 'Ci sono già 200 riunioni: elimina le più vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v132_meeting_guard() from public, anon, authenticated;
drop trigger if exists v132_meeting_guard on public.home_meetings;
create trigger v132_meeting_guard before insert or update on public.home_meetings for each row execute function private.v132_meeting_guard();
drop trigger if exists v83_to_bin on public.home_meetings;
create trigger v83_to_bin before delete on public.home_meetings for each row execute function private.v83_to_bin();
alter table public.home_meetings enable row level security;
drop policy if exists v132_read on public.home_meetings;
drop policy if exists v132_insert on public.home_meetings;
drop policy if exists v132_update on public.home_meetings;
drop policy if exists v132_delete on public.home_meetings;
create policy v132_read on public.home_meetings for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v132_insert on public.home_meetings for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v132_update on public.home_meetings for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v132_delete on public.home_meetings for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_meetings from anon, authenticated;
grant select, insert, delete on public.home_meetings to authenticated;
grant update (held_on, summary) on public.home_meetings to authenticated;
grant select, insert, update, delete on public.home_meetings to service_role;

create table if not exists public.home_meeting_points (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 meeting_id uuid references public.home_meetings(id) on delete cascade,
 kind text not null default 'talk' check (kind in ('talk','thanks')),
 body text not null check (char_length(btrim(body)) between 1 and 300),
 outcome text not null default '' check (char_length(outcome) <= 300),
 settled boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_meeting_points_home on public.home_meeting_points(home_id) where home_id is not null;
create index if not exists idx_home_meeting_points_user on public.home_meeting_points(user_id);
create index if not exists idx_home_meeting_points_meeting on public.home_meeting_points(meeting_id) where meeting_id is not null;
comment on table public.home_meeting_points is 'Riunione di famiglia: cose di cui parlare e grazie.';
create or replace function private.v132_meeting_point_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 -- La riunione è dello stesso spazio.
 if new.meeting_id is not null and not exists(select 1 from public.home_meetings m where m.id = new.meeting_id and m.home_id is not distinct from new.home_id and (new.home_id is not null or m.user_id = new.user_id)) then
  raise exception 'Questa riunione non è in questo spazio' using errcode = '23514';
 end if;
 if tg_op = 'UPDATE' then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_meeting_points:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_meeting_points x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 punti: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v132_meeting_point_guard() from public, anon, authenticated;
drop trigger if exists v132_meeting_point_guard on public.home_meeting_points;
create trigger v132_meeting_point_guard before insert or update on public.home_meeting_points for each row execute function private.v132_meeting_point_guard();
drop trigger if exists v83_to_bin on public.home_meeting_points;
create trigger v83_to_bin before delete on public.home_meeting_points for each row execute function private.v83_to_bin();
alter table public.home_meeting_points enable row level security;
drop policy if exists v132_read on public.home_meeting_points;
drop policy if exists v132_insert on public.home_meeting_points;
drop policy if exists v132_update on public.home_meeting_points;
drop policy if exists v132_delete on public.home_meeting_points;
create policy v132_read on public.home_meeting_points for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v132_insert on public.home_meeting_points for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v132_update on public.home_meeting_points for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v132_delete on public.home_meeting_points for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_meeting_points from anon, authenticated;
grant select, insert, delete on public.home_meeting_points to authenticated;
grant update (meeting_id, kind, body, outcome, settled) on public.home_meeting_points to authenticated;
grant select, insert, update, delete on public.home_meeting_points to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_meetings boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating','policy','fine','custody','benefit','kit','break','meeting'));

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
  'home_safety_plans','home_safety_items','home_break_plans','home_lessons','home_meetings','home_meeting_points'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
