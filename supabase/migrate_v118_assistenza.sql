-- Casa in Ordine: assistenza a un familiare (scelta dell'utente del 28 dicembre 2026, giro 19).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v117_patrimonio.sql. Rieseguibile.
--
-- home_care_people: la persona da cui si va (un genitore anziano, un parente). home_care_slots: le visite fisse della
-- settimana, con chi va (vuoto: nessuno ancora). home_care_notes: una visita vera e propria, o il cambio di una fissa in quel
-- giorno, con il diario. home_care_items: che cosa portare o fare la prossima volta. Le regole sono in lib/care.mjs.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 10 persone per
-- spazio; per ognuna 60 visite fisse, 5000 visite e 300 cose.
begin;

create table if not exists public.home_care_people (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 40),
 address text not null default '' check (char_length(address) <= 160),
 phone text not null default '' check (char_length(phone) <= 40),
 doctor text not null default '' check (char_length(doctor) <= 120),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_care_people_home on public.home_care_people(home_id) where home_id is not null;
create index if not exists idx_home_care_people_user on public.home_care_people(user_id);
comment on table public.home_care_people is 'Familiari da assistere: da chi si va.';

create table if not exists public.home_care_slots (
 id uuid primary key default gen_random_uuid(),
 care_id uuid not null references public.home_care_people(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 weekday smallint not null check (weekday between 1 and 7),
 at_time time,
 who text not null default '' check (char_length(who) <= 40),
 what text not null default '' check (char_length(what) <= 120),
 every_weeks smallint not null default 1 check (every_weeks in (1,2)),
 start_on date not null default current_date check (start_on >= date '2000-01-01'),
 until_on date,
 created_at timestamptz not null default now(),
 check (until_on is null or until_on >= start_on)
);
create index if not exists idx_home_care_slots_care_id on public.home_care_slots(care_id, weekday);
create index if not exists idx_home_care_slots_created_by on public.home_care_slots(created_by);
comment on table public.home_care_slots is 'Assistenza: visite fisse della settimana.';

create table if not exists public.home_care_items (
 id uuid primary key default gen_random_uuid(),
 care_id uuid not null references public.home_care_people(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_care_items_care_id on public.home_care_items(care_id, done_on);
create index if not exists idx_home_care_items_created_by on public.home_care_items(created_by);
comment on table public.home_care_items is 'Assistenza: cose da portare o da fare.';

create table if not exists public.home_care_notes (
 id uuid primary key default gen_random_uuid(),
 care_id uuid not null references public.home_care_people(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 care_slot_id uuid references public.home_care_slots(id) on delete set null,
 on_date date not null check (on_date >= date '2000-01-01'),
 at_time time,
 who text not null default '' check (char_length(who) <= 40),
 what text not null default '' check (char_length(what) <= 120),
 state text not null default 'open' check (state in ('open','done','skipped')),
 diary text not null default '' check (char_length(diary) <= 1000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_care_notes_care_id on public.home_care_notes(care_id, on_date);
create index if not exists idx_home_care_notes_created_by on public.home_care_notes(created_by);
create unique index if not exists uq_home_care_notes_slot_day on public.home_care_notes(care_slot_id, on_date) where care_slot_id is not null;
comment on table public.home_care_notes is 'Assistenza: visite, cambi di una visita fissa e diario.';

create or replace function private.v118_care_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_care_people:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_care_people x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 10 then raise exception 'Ci sono già 10 persone: elimina quelle che non servono più.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v118_care_guard() from public, anon, authenticated;
drop trigger if exists v118_care_guard on public.home_care_people;
create trigger v118_care_guard before insert or update on public.home_care_people for each row execute function private.v118_care_guard();

create or replace function private.v118_slot_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_care_people p where p.id = new.care_id for no key update;
 select count(*) into n from public.home_care_slots x where x.care_id = new.care_id;
 if n >= 60 then raise exception 'Ci sono già 60 visite fisse per questa persona.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v118_slot_guard() from public, anon, authenticated;
drop trigger if exists v118_slot_guard on public.home_care_slots;
create trigger v118_slot_guard before insert on public.home_care_slots for each row execute function private.v118_slot_guard();

create or replace function private.v118_item_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_care_people p where p.id = new.care_id for no key update;
 select count(*) into n from public.home_care_items x where x.care_id = new.care_id;
 if n >= 300 then raise exception 'Ci sono già 300 cose per questa persona: elimina quelle fatte.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v118_item_guard() from public, anon, authenticated;
drop trigger if exists v118_item_guard on public.home_care_items;
create trigger v118_item_guard before insert on public.home_care_items for each row execute function private.v118_item_guard();

create or replace function private.v118_visit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_care_people p where p.id = new.care_id for no key update;
 select count(*) into n from public.home_care_notes x where x.care_id = new.care_id;
 if n >= 5000 then raise exception 'Ci sono già 5000 visite: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 if new.care_slot_id is not null and not exists(select 1 from public.home_care_slots s where s.id = new.care_slot_id and s.care_id = new.care_id) then
  raise exception 'Questa visita fissa è di un''altra persona.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v118_visit_guard() from public, anon, authenticated;
drop trigger if exists v118_visit_guard on public.home_care_notes;
create trigger v118_visit_guard before insert on public.home_care_notes for each row execute function private.v118_visit_guard();

create or replace function private.v118_care_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_care_people p where p.id = target
  and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
$$;
revoke all on function private.v118_care_access(uuid, boolean) from public, anon;
grant execute on function private.v118_care_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_care_people;
create trigger v83_to_bin before delete on public.home_care_people for each row execute function private.v83_to_bin();
alter table public.home_care_people enable row level security;
drop policy if exists v118_read on public.home_care_people;
drop policy if exists v118_insert on public.home_care_people;
drop policy if exists v118_update on public.home_care_people;
drop policy if exists v118_delete on public.home_care_people;
create policy v118_read on public.home_care_people for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v118_insert on public.home_care_people for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v118_update on public.home_care_people for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v118_delete on public.home_care_people for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_care_people from anon, authenticated;
grant select, insert, delete on public.home_care_people to authenticated;
grant update (name, address, phone, doctor, notes) on public.home_care_people to authenticated;
grant select, insert, update, delete on public.home_care_people to service_role;
drop trigger if exists v83_to_bin on public.home_care_slots;
create trigger v83_to_bin before delete on public.home_care_slots for each row execute function private.v83_to_bin();
alter table public.home_care_slots enable row level security;
drop policy if exists v118_read on public.home_care_slots;
drop policy if exists v118_insert on public.home_care_slots;
drop policy if exists v118_update on public.home_care_slots;
drop policy if exists v118_delete on public.home_care_slots;
create policy v118_read on public.home_care_slots for select to authenticated using (private.v118_care_access(care_id, false));
create policy v118_insert on public.home_care_slots for insert to authenticated with check (created_by = (select auth.uid()) and private.v118_care_access(care_id, true));
create policy v118_update on public.home_care_slots for update to authenticated using (private.v118_care_access(care_id, true)) with check (private.v118_care_access(care_id, true));
create policy v118_delete on public.home_care_slots for delete to authenticated using (private.v118_care_access(care_id, true));
revoke all on public.home_care_slots from anon, authenticated;
grant select, insert, delete on public.home_care_slots to authenticated;
grant update (weekday, at_time, who, what, every_weeks, start_on, until_on) on public.home_care_slots to authenticated;
grant select, insert, update, delete on public.home_care_slots to service_role;
drop trigger if exists v83_to_bin on public.home_care_items;
create trigger v83_to_bin before delete on public.home_care_items for each row execute function private.v83_to_bin();
alter table public.home_care_items enable row level security;
drop policy if exists v118_read on public.home_care_items;
drop policy if exists v118_insert on public.home_care_items;
drop policy if exists v118_update on public.home_care_items;
drop policy if exists v118_delete on public.home_care_items;
create policy v118_read on public.home_care_items for select to authenticated using (private.v118_care_access(care_id, false));
create policy v118_insert on public.home_care_items for insert to authenticated with check (created_by = (select auth.uid()) and private.v118_care_access(care_id, true));
create policy v118_update on public.home_care_items for update to authenticated using (private.v118_care_access(care_id, true)) with check (private.v118_care_access(care_id, true));
create policy v118_delete on public.home_care_items for delete to authenticated using (private.v118_care_access(care_id, true));
revoke all on public.home_care_items from anon, authenticated;
grant select, insert, delete on public.home_care_items to authenticated;
grant update (title, done_on) on public.home_care_items to authenticated;
grant select, insert, update, delete on public.home_care_items to service_role;
drop trigger if exists v83_to_bin on public.home_care_notes;
create trigger v83_to_bin before delete on public.home_care_notes for each row execute function private.v83_to_bin();
alter table public.home_care_notes enable row level security;
drop policy if exists v118_read on public.home_care_notes;
drop policy if exists v118_insert on public.home_care_notes;
drop policy if exists v118_update on public.home_care_notes;
drop policy if exists v118_delete on public.home_care_notes;
create policy v118_read on public.home_care_notes for select to authenticated using (private.v118_care_access(care_id, false));
create policy v118_insert on public.home_care_notes for insert to authenticated with check (created_by = (select auth.uid()) and private.v118_care_access(care_id, true));
create policy v118_update on public.home_care_notes for update to authenticated using (private.v118_care_access(care_id, true)) with check (private.v118_care_access(care_id, true));
create policy v118_delete on public.home_care_notes for delete to authenticated using (private.v118_care_access(care_id, true));
revoke all on public.home_care_notes from anon, authenticated;
grant select, insert, delete on public.home_care_notes to authenticated;
grant update (on_date, at_time, who, what, state, diary) on public.home_care_notes to authenticated;
grant select, insert, update, delete on public.home_care_notes to service_role;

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
  'home_care_people','home_care_slots','home_care_items','home_care_notes'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
