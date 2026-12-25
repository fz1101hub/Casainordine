-- Casa in Ordine: scuola e attività dei figli (scelta dell'utente del 25 dicembre 2026, giro 13).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v91_menu_su_misura.sql. Rieseguibile.
--
-- - home_students: un figlio, senza bisogno di un account, con scuola, classe, contatto e primo e ultimo
--   giorno di lezione;
-- - home_student_slots: la settimana tipo. kind 'school' è un giorno di scuola (uno per giorno della settimana,
--   con le materie in ordine), 'activity' uno sport o un corso. Per tutti: orario, che cosa portare, chi
--   accompagna (takes) e chi va a prendere (collects);
-- - home_student_rides: per un giorno solo, chi accompagna o va a prendere al posto del solito. Quelli
--   passati da più di 90 giorni si tolgono da soli;
-- - home_student_events: verifiche, gite, colloqui, cose da consegnare e chiusure ('closed'), che tolgono le
--   lezioni da quei giorni e, se si vuole, anche sport e corsi;
-- - user_alert_preferences.push_school e il tipo di avviso 'school' (nei giorni di anticipo scelti e il giorno prima).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono; le altre tabelle
-- seguono il figlio. Limiti: 12 figli per spazio, 60 voci della settimana e 500 appuntamenti per figlio.
begin;

create table if not exists public.home_students (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 40),
 school text not null default '' check (char_length(school) <= 120),
 class_name text not null default '' check (char_length(class_name) <= 40),
 contact text not null default '' check (char_length(contact) <= 160),
 term_start date,
 term_end date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (term_start is null or term_end is null or term_end >= term_start)
);
create unique index if not exists uq_home_students_name on public.home_students((coalesce(home_id, user_id)), lower(btrim(name)));
create index if not exists idx_home_students_home on public.home_students(home_id) where home_id is not null;
create index if not exists idx_home_students_user on public.home_students(user_id);
comment on table public.home_students is 'Scuola e attività: i figli, anche senza account.';

create table if not exists public.home_student_slots (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.home_students(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('school','activity')),
 -- 1 = lunedì … 7 = domenica.
 weekday smallint not null check (weekday between 1 and 7),
 title text not null default '' check (char_length(title) <= 80 and (kind = 'school' or char_length(btrim(title)) >= 2)),
 subjects text not null default '' check (char_length(subjects) <= 400 and (kind = 'school' or subjects = '')),
 starts time,
 ends time,
 place text not null default '' check (char_length(place) <= 120),
 bring text not null default '' check (char_length(bring) <= 160),
 takes text not null default '' check (char_length(takes) <= 40),
 collects text not null default '' check (char_length(collects) <= 40),
 from_on date,
 until_on date,
 created_at timestamptz not null default now(),
 check (starts is null or ends is null or ends > starts),
 check (from_on is null or until_on is null or until_on >= from_on)
);
create unique index if not exists uq_home_student_slots_school on public.home_student_slots(student_id, weekday) where kind = 'school';
create index if not exists idx_home_student_slots_student on public.home_student_slots(student_id);
create index if not exists idx_home_student_slots_created_by on public.home_student_slots(created_by);
comment on table public.home_student_slots is 'Scuola e attività: la settimana tipo, con chi accompagna e chi va a prendere.';

create table if not exists public.home_student_rides (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.home_students(id) on delete cascade,
 slot_id uuid not null references public.home_student_slots(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null,
 takes text not null default '' check (char_length(takes) <= 40),
 collects text not null default '' check (char_length(collects) <= 40),
 created_at timestamptz not null default now(),
 unique (slot_id, on_date)
);
create index if not exists idx_home_student_rides_student on public.home_student_rides(student_id, on_date);
create index if not exists idx_home_student_rides_created_by on public.home_student_rides(created_by);
comment on table public.home_student_rides is 'Scuola e attività: chi accompagna o va a prendere, cambiato per un giorno solo.';

create table if not exists public.home_student_events (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.home_students(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null default 'test' check (kind in ('test','trip','meeting','deadline','closed','other')),
 title text not null check (char_length(btrim(title)) between 2 and 120),
 on_date date not null,
 until_on date,
 at_time time,
 bring text not null default '' check (char_length(bring) <= 200),
 notes text not null default '' check (char_length(notes) <= 500),
 remind_days smallint default 1 check (remind_days is null or remind_days between 0 and 14),
 stops_activities boolean not null default false,
 done_on date,
 created_at timestamptz not null default now(),
 check (until_on is null or (until_on >= on_date and until_on <= on_date + 120)),
 check (kind = 'closed' or not stops_activities)
);
create index if not exists idx_home_student_events_student on public.home_student_events(student_id, on_date);
create index if not exists idx_home_student_events_day on public.home_student_events(on_date) where done_on is null and remind_days is not null;
create index if not exists idx_home_student_events_created_by on public.home_student_events(created_by);
comment on table public.home_student_events is 'Scuola e attività: verifiche, gite, colloqui, cose da consegnare e chiusure.';

-- ===== Controlli =====
create or replace function private.v92_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v92_touch() from public, anon, authenticated;
drop trigger if exists v92_touch on public.home_students;
create trigger v92_touch before update on public.home_students for each row execute function private.v92_touch();

-- Il cambio di un giorno è dello stesso figlio, e di un giorno in cui quella voce c'è.
create or replace function private.v92_ride_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.home_student_slots s where s.id = new.slot_id and s.student_id = new.student_id and s.weekday = extract(isodow from new.on_date)) then
  raise exception 'In quel giorno questa voce della settimana non c''è' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v92_ride_guard() from public, anon, authenticated;
drop trigger if exists v92_ride_guard on public.home_student_rides;
create trigger v92_ride_guard before insert or update on public.home_student_rides for each row execute function private.v92_ride_guard();

-- Spostata a un altro giorno della settimana, i cambi del giorno vecchio non valgono più.
create or replace function private.v92_slot_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.home_student_rides r where r.slot_id = new.id; return null; end $$;
revoke all on function private.v92_slot_moved() from public, anon, authenticated;
drop trigger if exists v92_slot_moved on public.home_student_slots;
create trigger v92_slot_moved after update of weekday on public.home_student_slots for each row when (old.weekday is distinct from new.weekday) execute function private.v92_slot_moved();

create or replace function private.v92_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); n int;
begin
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'student_id', j->>'home_id', j->>'user_id'), 0));
 if tg_table_name = 'home_students' then
  select count(*) into n from public.home_students s where case when j->>'home_id' is null then s.home_id is null and s.user_id = (j->>'user_id')::uuid else s.home_id = (j->>'home_id')::uuid end;
  if n >= 12 then raise exception 'Ci sono già 12 figli in questo spazio.' using errcode = 'P0001'; end if;
 elsif tg_table_name = 'home_student_slots' then
  select count(*) into n from public.home_student_slots s where s.student_id = (j->>'student_id')::uuid;
  if n >= 60 then raise exception 'Ci sono già 60 voci nella settimana di questo figlio.' using errcode = 'P0001'; end if;
 elsif tg_table_name = 'home_student_events' then
  select count(*) into n from public.home_student_events e where e.student_id = (j->>'student_id')::uuid;
  if n >= 500 then raise exception 'Ci sono già 500 appuntamenti per questo figlio: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 else
  delete from public.home_student_rides r where r.student_id = (j->>'student_id')::uuid and r.on_date < current_date - 90;
  select count(*) into n from public.home_student_rides r where r.student_id = (j->>'student_id')::uuid;
  if n >= 1000 then raise exception 'Ci sono già troppi cambi di accompagnamento per questo figlio.' using errcode = 'P0001'; end if;
 end if;
 return new;
end $$;
revoke all on function private.v92_limit() from public, anon, authenticated;

-- Settimana, cambi e appuntamenti: chi può leggere o scrivere il loro figlio.
create or replace function private.v92_student_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_students s where s.id = target
  and case when edit then private.v19_can_edit(s.user_id, s.home_id) else private.v19_can_read(s.user_id, s.home_id) end)
$$;
revoke all on function private.v92_student_access(uuid, boolean) from public, anon;
grant execute on function private.v92_student_access(uuid, boolean) to authenticated, service_role;

do $$
declare t text; can_read text; can_edit text; author text;
begin
 foreach t in array array['home_students','home_student_slots','home_student_rides','home_student_events'] loop
  can_read := case when t = 'home_students' then 'private.v19_can_read(user_id, home_id)' else 'private.v92_student_access(student_id, false)' end;
  can_edit := case when t = 'home_students' then 'private.v19_can_edit(user_id, home_id)' else 'private.v92_student_access(student_id, true)' end;
  author := case when t = 'home_students' then 'user_id' else 'created_by' end;
  execute format('drop trigger if exists v92_limit on public.%I', t);
  execute format('create trigger v92_limit before insert on public.%I for each row execute function private.v92_limit()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v92_read on public.%I', t);
  execute format('drop policy if exists v92_insert on public.%I', t);
  execute format('drop policy if exists v92_update on public.%I', t);
  execute format('drop policy if exists v92_delete on public.%I', t);
  execute format('create policy v92_read on public.%I for select to authenticated using (%s)', t, can_read);
  execute format('create policy v92_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', t, author, can_edit);
  execute format('create policy v92_update on public.%I for update to authenticated using (%s) with check (%s)', t, can_edit, can_edit);
  execute format('create policy v92_delete on public.%I for delete to authenticated using (%s)', t, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (name, school, class_name, contact, term_start, term_end, notes) on public.home_students to authenticated;
grant update (weekday, title, subjects, starts, ends, place, bring, takes, collects, from_on, until_on) on public.home_student_slots to authenticated;
-- Un cambio si riscrive nella stessa riga (upsert su slot_id e giorno).
grant update (student_id, slot_id, on_date, takes, collects) on public.home_student_rides to authenticated;
grant update (kind, title, on_date, until_on, at_time, bring, notes, remind_days, stops_activities, done_on) on public.home_student_events to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_school boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school'));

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
  'home_students','home_student_slots','home_student_events'));

-- Come nella v90, con i figli, la loro settimana e i loro appuntamenti.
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
  when 'home_loans' then $j${}$j$::jsonb
  when 'home_students' then $j${"children":[{"table":"home_student_slots","key":"student_id","as":"slots","children":[{"table":"home_student_rides","key":"slot_id","as":"rides"}]},{"table":"home_student_rides","key":"student_id","as":"rides"},{"table":"home_student_events","key":"student_id","as":"events"}]}$j$::jsonb
  when 'home_student_slots' then $j${"parent":{"table":"home_students","key":"student_id","missing":"Il figlio di questa voce non c'è più: ripristina prima il figlio"},"children":[{"table":"home_student_rides","key":"slot_id","as":"rides"}]}$j$::jsonb
  when 'home_student_events' then $j${"parent":{"table":"home_students","key":"student_id","missing":"Il figlio di questa voce non c'è più: ripristina prima il figlio"}}$j$::jsonb
 end
$$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;
do $$
declare t text;
begin
 foreach t in array array['home_students','home_student_slots','home_student_events'] loop
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
 end loop;
end $$;

commit;
