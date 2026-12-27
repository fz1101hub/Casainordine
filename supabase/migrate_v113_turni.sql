-- Casa in Ordine: turni di lavoro e chi va a prendere i figli (scelta dell'utente del 27 dicembre 2026, giro 18).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v112_assicurazioni.sql. Rieseguibile.
--
-- home_shifts: i turni di una persona (il nome, come in «chi accompagna»). slots: un giorno dopo l'altro da starts_on,
-- «08:00-16:00» oppure vuoto se è libera; finito l'elenco si ricomincia, quindi 7 caselle sono la settimana sempre uguale,
-- 14 due settimane che si alternano, 5 un turno che gira. margin_minutes: quanto prima e quanto dopo non è disponibile
-- (il viaggio). home_shift_days: un giorno diverso dal solito (ferie, cambio turno). Chi è libero per i figli si ricava
-- (lib/shifts.mjs). Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 20
-- persone per spazio, 1500 giorni ciascuna.
begin;

create table if not exists public.home_shifts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 40),
 label text not null default '' check (char_length(label) <= 60),
 starts_on date not null check (starts_on >= date '2000-01-01'),
 ends_on date,
 slots text[] not null check (cardinality(slots) between 1 and 56 and array_position(slots, null) is null
  and array_to_string(slots, ',') ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9])?(,(([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9])?)*$'),
 margin_minutes smallint not null default 30 check (margin_minutes between 0 and 180),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_on is null or ends_on >= starts_on)
);
create index if not exists idx_home_shifts_home on public.home_shifts(home_id) where home_id is not null;
create index if not exists idx_home_shifts_user on public.home_shifts(user_id);
comment on table public.home_shifts is 'Turni di lavoro di una persona, un giorno dopo l''altro.';

create table if not exists public.home_shift_days (
 id uuid primary key default gen_random_uuid(),
 shift_id uuid not null references public.home_shifts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null check (on_date >= date '2000-01-01'),
 slot text not null default '' check (slot ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9])?$'),
 note text not null default '' check (char_length(note) <= 80),
 created_at timestamptz not null default now(),
 unique (shift_id, on_date)
);
create index if not exists idx_home_shift_days_created_by on public.home_shift_days(created_by);
comment on table public.home_shift_days is 'Turni: un giorno diverso dal solito.';

create or replace function private.v113_shift_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_shifts:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_shifts x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 20 then raise exception 'Ci sono già i turni di 20 persone.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v113_shift_guard() from public, anon, authenticated;
drop trigger if exists v113_shift_guard on public.home_shifts;
create trigger v113_shift_guard before insert or update on public.home_shifts for each row execute function private.v113_shift_guard();

create or replace function private.v113_day_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_shifts s where s.id = new.shift_id for no key update;
 select count(*) into n from public.home_shift_days d where d.shift_id = new.shift_id;
 if n >= 1500 then raise exception 'Ci sono già 1500 giorni cambiati per questi turni.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v113_day_guard() from public, anon, authenticated;
drop trigger if exists v113_day_guard on public.home_shift_days;
create trigger v113_day_guard before insert on public.home_shift_days for each row execute function private.v113_day_guard();

create or replace function private.v113_shift_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_shifts s where s.id = target
  and case when edit then private.v19_can_edit(s.user_id, s.home_id) else private.v19_can_read(s.user_id, s.home_id) end)
$$;
revoke all on function private.v113_shift_access(uuid, boolean) from public, anon;
grant execute on function private.v113_shift_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_shifts;
create trigger v83_to_bin before delete on public.home_shifts for each row execute function private.v83_to_bin();
alter table public.home_shifts enable row level security;
drop policy if exists v113_read on public.home_shifts;
drop policy if exists v113_insert on public.home_shifts;
drop policy if exists v113_update on public.home_shifts;
drop policy if exists v113_delete on public.home_shifts;
create policy v113_read on public.home_shifts for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v113_insert on public.home_shifts for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v113_update on public.home_shifts for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v113_delete on public.home_shifts for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_shifts from anon, authenticated;
grant select, insert, delete on public.home_shifts to authenticated;
grant update (who, label, starts_on, ends_on, slots, margin_minutes) on public.home_shifts to authenticated;
grant select, insert, update, delete on public.home_shifts to service_role;
drop trigger if exists v83_to_bin on public.home_shift_days;
create trigger v83_to_bin before delete on public.home_shift_days for each row execute function private.v83_to_bin();
alter table public.home_shift_days enable row level security;
drop policy if exists v113_read on public.home_shift_days;
drop policy if exists v113_insert on public.home_shift_days;
drop policy if exists v113_update on public.home_shift_days;
drop policy if exists v113_delete on public.home_shift_days;
create policy v113_read on public.home_shift_days for select to authenticated using (private.v113_shift_access(shift_id, false));
create policy v113_insert on public.home_shift_days for insert to authenticated with check (created_by = (select auth.uid()) and private.v113_shift_access(shift_id, true));
create policy v113_update on public.home_shift_days for update to authenticated using (private.v113_shift_access(shift_id, true)) with check (private.v113_shift_access(shift_id, true));
create policy v113_delete on public.home_shift_days for delete to authenticated using (private.v113_shift_access(shift_id, true));
revoke all on public.home_shift_days from anon, authenticated;
grant select, insert, delete on public.home_shift_days to authenticated;
grant update (slot, note) on public.home_shift_days to authenticated;
grant select, insert, update, delete on public.home_shift_days to service_role;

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
  'home_shifts','home_shift_days'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
