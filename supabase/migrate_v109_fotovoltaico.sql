-- Casa in Ordine: fotovoltaico (scelta dell'utente del 26 dicembre 2026, giro 17).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v108_mutuo.sql. Rieseguibile.
--
-- home_solar_systems: l'impianto: potenza, quando è entrato in funzione, quanto è costato e quanto torna con detrazioni e
-- contributi. home_solar_readings: ogni mese quanto ha prodotto, quanto è finito in rete e quanto è stato pagato. Quello
-- che si è usato in casa è la differenza (lib/solar.mjs). month è sempre il primo del mese, una riga per mese.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 5 impianti per spazio,
-- 600 mesi ciascuno.
begin;

create table if not exists public.home_solar_systems (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 power_kwp numeric(6,2) not null check (power_kwp > 0 and power_kwp <= 1000),
 installed_on date not null check (installed_on >= date '1990-01-01'),
 cost_cents integer not null default 0 check (cost_cents between 0 and 1000000000),
 support_cents integer not null default 0 check (support_cents >= 0 and support_cents <= 1000000000),
 battery boolean not null default false,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (support_cents <= cost_cents)
);
create index if not exists idx_home_solar_systems_home on public.home_solar_systems(home_id) where home_id is not null;
create index if not exists idx_home_solar_systems_user on public.home_solar_systems(user_id);
comment on table public.home_solar_systems is 'Impianti fotovoltaici: potenza, data, costo e contributi.';

create table if not exists public.home_solar_readings (
 id uuid primary key default gen_random_uuid(),
 system_id uuid not null references public.home_solar_systems(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 month date not null check (extract(day from month) = 1 and month >= date '1990-01-01'),
 produced_kwh numeric(9,1) not null check (produced_kwh >= 0 and produced_kwh <= 1000000),
 exported_kwh numeric(9,1) not null default 0 check (exported_kwh >= 0),
 earned_cents integer not null default 0 check (earned_cents between 0 and 100000000),
 created_at timestamptz not null default now(),
 check (exported_kwh <= produced_kwh),
 unique (system_id, month)
);
create index if not exists idx_home_solar_readings_created_by on public.home_solar_readings(created_by);
comment on table public.home_solar_readings is 'Fotovoltaico: produzione, energia in rete e incasso di ogni mese.';

create or replace function private.v109_solar_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_solar_systems:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_solar_systems x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 5 then raise exception 'Ci sono già 5 impianti.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v109_solar_guard() from public, anon, authenticated;
drop trigger if exists v109_solar_guard on public.home_solar_systems;
create trigger v109_solar_guard before insert or update on public.home_solar_systems for each row execute function private.v109_solar_guard();

create or replace function private.v109_reading_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_solar_systems s where s.id = new.system_id for no key update;
 select count(*) into n from public.home_solar_readings r where r.system_id = new.system_id;
 if n >= 600 then raise exception 'Ci sono già 600 mesi per questo impianto.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v109_reading_guard() from public, anon, authenticated;
drop trigger if exists v109_reading_guard on public.home_solar_readings;
create trigger v109_reading_guard before insert on public.home_solar_readings for each row execute function private.v109_reading_guard();

create or replace function private.v109_solar_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_solar_systems s where s.id = target
  and case when edit then private.v19_can_edit(s.user_id, s.home_id) else private.v19_can_read(s.user_id, s.home_id) end)
$$;
revoke all on function private.v109_solar_access(uuid, boolean) from public, anon;
grant execute on function private.v109_solar_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_solar_systems;
create trigger v83_to_bin before delete on public.home_solar_systems for each row execute function private.v83_to_bin();
alter table public.home_solar_systems enable row level security;
drop policy if exists v109_read on public.home_solar_systems;
drop policy if exists v109_insert on public.home_solar_systems;
drop policy if exists v109_update on public.home_solar_systems;
drop policy if exists v109_delete on public.home_solar_systems;
create policy v109_read on public.home_solar_systems for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v109_insert on public.home_solar_systems for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v109_update on public.home_solar_systems for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v109_delete on public.home_solar_systems for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_solar_systems from anon, authenticated;
grant select, insert, delete on public.home_solar_systems to authenticated;
grant update (name, power_kwp, installed_on, cost_cents, support_cents, battery, notes) on public.home_solar_systems to authenticated;
grant select, insert, update, delete on public.home_solar_systems to service_role;
drop trigger if exists v83_to_bin on public.home_solar_readings;
create trigger v83_to_bin before delete on public.home_solar_readings for each row execute function private.v83_to_bin();
alter table public.home_solar_readings enable row level security;
drop policy if exists v109_read on public.home_solar_readings;
drop policy if exists v109_insert on public.home_solar_readings;
drop policy if exists v109_update on public.home_solar_readings;
drop policy if exists v109_delete on public.home_solar_readings;
create policy v109_read on public.home_solar_readings for select to authenticated using (private.v109_solar_access(system_id, false));
create policy v109_insert on public.home_solar_readings for insert to authenticated with check (created_by = (select auth.uid()) and private.v109_solar_access(system_id, true));
create policy v109_update on public.home_solar_readings for update to authenticated using (private.v109_solar_access(system_id, true)) with check (private.v109_solar_access(system_id, true));
create policy v109_delete on public.home_solar_readings for delete to authenticated using (private.v109_solar_access(system_id, true));
revoke all on public.home_solar_readings from anon, authenticated;
grant select, insert, delete on public.home_solar_readings to authenticated;
grant update (month, produced_kwh, exported_kwh, earned_cents) on public.home_solar_readings to authenticated;
grant select, insert, update, delete on public.home_solar_readings to service_role;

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
  'home_solar_systems','home_solar_readings'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
