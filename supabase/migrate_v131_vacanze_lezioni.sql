-- Casa in Ordine: vacanze dei figli e orario delle lezioni (scelte dell'utente del 29 dicembre 2026, giro 22).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v130_foglietti.sql. Rieseguibile.
--
-- - home_break_plans: chi sta con i figli quando la scuola è chiusa: una persona, un centro estivo o un viaggio, da un giorno a un
--   altro, tutto il giorno o a certe ore, chiesto o già sì, con quanto costa. student_id vuoto: tutti. I giorni scoperti non si
--   salvano: li ricava lib/breaks.mjs da scuola, turni e calendario delle due case. Avviso 'break' (push_breaks) quattordici e tre
--   giorni prima. Limite: 300 per spazio;
-- - home_lessons: l'orario ora per ora: materia, insegnante, aula, che cosa portare, collegamento, semestre, settimane alterne (a e b,
--   contate da home_students.week_a_on). Vale per la scuola e per l'università (home_students.level). Limite: 120 per figlio;
-- - appelli: home_student_events.kind 'exam', con aula, crediti e voto: il libretto è fatto di questi.
-- Accesso come le altre voci dei figli.
begin;

-- ===== Vacanze =====
create table if not exists public.home_break_plans (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 student_id uuid references public.home_students(id) on delete cascade,
 from_on date not null check (from_on >= date '2000-01-01'),
 until_on date not null,
 kind text not null default 'person' check (kind in ('person','camp','away')),
 who text not null check (char_length(btrim(who)) between 1 and 80),
 starts_at time,
 ends_at time,
 state text not null default 'yes' check (state in ('asked','yes','no')),
 cost_cents integer check (cost_cents between 0 and 10000000),
 notes text not null default '' check (char_length(notes) <= 200),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (until_on >= from_on and until_on <= from_on + 120),
 check ((starts_at is null) = (ends_at is null) and (starts_at is null or ends_at > starts_at))
);
create index if not exists idx_home_break_plans_home on public.home_break_plans(home_id, from_on) where home_id is not null;
create index if not exists idx_home_break_plans_user on public.home_break_plans(user_id);
create index if not exists idx_home_break_plans_student on public.home_break_plans(student_id) where student_id is not null;
comment on table public.home_break_plans is 'Vacanze dei figli: chi sta con loro quando la scuola è chiusa.';

create or replace function private.v131_break_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 -- Il figlio è dello stesso spazio.
 if new.student_id is not null and not exists(select 1 from public.home_students s where s.id = new.student_id and s.home_id is not distinct from new.home_id and (new.home_id is not null or s.user_id = new.user_id)) then
  raise exception 'Questo figlio non è in questo spazio' using errcode = '23514';
 end if;
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_break_plans:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_break_plans x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 voci nelle vacanze: elimina quelle passate.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v131_break_guard() from public, anon, authenticated;
drop trigger if exists v131_break_guard on public.home_break_plans;
create trigger v131_break_guard before insert or update on public.home_break_plans for each row execute function private.v131_break_guard();

drop trigger if exists v83_to_bin on public.home_break_plans;
create trigger v83_to_bin before delete on public.home_break_plans for each row execute function private.v83_to_bin();
alter table public.home_break_plans enable row level security;
drop policy if exists v131_read on public.home_break_plans;
drop policy if exists v131_insert on public.home_break_plans;
drop policy if exists v131_update on public.home_break_plans;
drop policy if exists v131_delete on public.home_break_plans;
create policy v131_read on public.home_break_plans for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v131_insert on public.home_break_plans for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v131_update on public.home_break_plans for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v131_delete on public.home_break_plans for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_break_plans from anon, authenticated;
grant select, insert, delete on public.home_break_plans to authenticated;
grant update (student_id, from_on, until_on, kind, who, starts_at, ends_at, state, cost_cents, notes) on public.home_break_plans to authenticated;
grant select, insert, update, delete on public.home_break_plans to service_role;

-- ===== Orario delle lezioni =====
alter table public.home_students add column if not exists level text not null default 'school';
alter table public.home_students add column if not exists course text not null default '';
alter table public.home_students add column if not exists week_a_on date;
alter table public.home_students drop constraint if exists home_students_level_check;
alter table public.home_students add constraint home_students_level_check check (level in ('school','university'));
alter table public.home_students drop constraint if exists home_students_course_check;
alter table public.home_students add constraint home_students_course_check check (char_length(course) <= 120);
alter table public.home_students drop constraint if exists home_students_week_a_check;
alter table public.home_students add constraint home_students_week_a_check check (week_a_on is null or extract(isodow from week_a_on) = 1);
grant update (level, course, week_a_on) on public.home_students to authenticated;

create table if not exists public.home_lessons (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.home_students(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 weekday smallint not null check (weekday between 1 and 7),
 starts_at time not null,
 ends_at time not null,
 subject text not null check (char_length(btrim(subject)) between 1 and 80),
 teacher text not null default '' check (char_length(teacher) <= 80),
 room text not null default '' check (char_length(room) <= 120),
 bring text not null default '' check (char_length(bring) <= 160),
 url text not null default '' check (char_length(url) <= 300 and (url = '' or url ~ '^https://')),
 weeks text not null default 'all' check (weeks in ('all','a','b')),
 from_on date,
 until_on date,
 created_at timestamptz not null default now(),
 check (ends_at > starts_at),
 check (from_on is null or until_on is null or until_on >= from_on)
);
create index if not exists idx_home_lessons_student on public.home_lessons(student_id, weekday, starts_at);
create index if not exists idx_home_lessons_created_by on public.home_lessons(created_by);
comment on table public.home_lessons is 'Orario delle lezioni, ora per ora: scuola e università.';

create or replace function private.v131_lesson_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform pg_advisory_xact_lock(hashtextextended('home_lessons:' || new.student_id::text, 0));
 select count(*) into n from public.home_lessons x where x.student_id = new.student_id;
 if n >= 120 then raise exception 'Ci sono già 120 lezioni in questo orario: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v131_lesson_limit() from public, anon, authenticated;
drop trigger if exists v131_lesson_limit on public.home_lessons;
create trigger v131_lesson_limit before insert on public.home_lessons for each row execute function private.v131_lesson_limit();
drop trigger if exists v83_to_bin on public.home_lessons;
create trigger v83_to_bin before delete on public.home_lessons for each row execute function private.v83_to_bin();
alter table public.home_lessons enable row level security;
drop policy if exists v131_read on public.home_lessons;
drop policy if exists v131_insert on public.home_lessons;
drop policy if exists v131_update on public.home_lessons;
drop policy if exists v131_delete on public.home_lessons;
create policy v131_read on public.home_lessons for select to authenticated using (private.v92_student_access(student_id, false));
create policy v131_insert on public.home_lessons for insert to authenticated with check (created_by = (select auth.uid()) and private.v92_student_access(student_id, true));
create policy v131_update on public.home_lessons for update to authenticated using (private.v92_student_access(student_id, true)) with check (private.v92_student_access(student_id, true));
create policy v131_delete on public.home_lessons for delete to authenticated using (private.v92_student_access(student_id, true));
revoke all on public.home_lessons from anon, authenticated;
grant select, insert, delete on public.home_lessons to authenticated;
grant update (weekday, starts_at, ends_at, subject, teacher, room, bring, url, weeks, from_on, until_on) on public.home_lessons to authenticated;
grant select, insert, update, delete on public.home_lessons to service_role;

-- Appelli d'esame, con aula, crediti e voto («30», «30L», «idoneo»).
alter table public.home_student_events add column if not exists place text not null default '';
alter table public.home_student_events add column if not exists credits smallint;
alter table public.home_student_events add column if not exists grade text not null default '';
alter table public.home_student_events drop constraint if exists home_student_events_kind_check;
alter table public.home_student_events add constraint home_student_events_kind_check check (kind in ('test','trip','meeting','deadline','closed','other','exam'));
alter table public.home_student_events drop constraint if exists home_student_events_exam_check;
alter table public.home_student_events add constraint home_student_events_exam_check check (char_length(place) <= 120 and char_length(grade) <= 12 and (credits is null or credits between 1 and 60) and (kind = 'exam' or (credits is null and grade = '')));
grant update (place, credits, grade) on public.home_student_events to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_breaks boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating','policy','fine','custody','benefit','kit','break'));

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
  'home_safety_plans','home_safety_items','home_break_plans','home_lessons'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;


-- Eliminando un figlio, «Annulla» rimette anche il suo orario e i suoi piani delle vacanze.
do $do$
declare src text; old text := '{"table":"home_student_events","key":"student_id","as":"events"}'; new text := '{"table":"home_student_events","key":"student_id","as":"events"},{"table":"home_lessons","key":"student_id","as":"lessons"},{"table":"home_break_plans","key":"student_id","as":"breaks"}';
begin
 select prosrc into strict src from pg_proc where oid = 'private.v88_bin_config(text)'::regprocedure;
 if strpos(src, 'home_break_plans') = 0 then
  if strpos(src, old) = 0 then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  execute format('create or replace function private.v88_bin_config(tab text) returns jsonb language sql immutable set search_path = '''' as %L', replace(src, old, new));
 end if;
end $do$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
