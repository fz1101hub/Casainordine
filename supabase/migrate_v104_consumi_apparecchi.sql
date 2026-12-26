-- Casa in Ordine: quanto consuma ogni cosa (scelta dell'utente del 26 dicembre 2026, giro 16).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v103_pratiche.sql. Rieseguibile.
--
-- home_appliances: gli apparecchi elettrici di casa, con quanto si usano. Tre modi di dirlo, secondo quello che si sa:
-- potenza e ore al giorno («hours»), consumo di un ciclo e cicli a settimana («cycles»), consumo di un anno dall'etichetta
-- («label»). I calcoli e i valori di partenza sono in lib/appliances.mjs; il prezzo al kWh viene dalle bollette.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 200 per spazio.
begin;

create table if not exists public.home_appliances (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 kind text not null default 'other' check (kind ~ '^[a-z_]{2,30}$'),
 mode text not null default 'hours' check (mode in ('hours','cycles','label')),
 quantity smallint not null default 1 check (quantity between 1 and 100),
 watts numeric(7,1) check (watts > 0 and watts <= 50000),
 hours_per_day numeric(4,2) check (hours_per_day > 0 and hours_per_day <= 24),
 days_per_week smallint check (days_per_week between 1 and 7),
 kwh_per_cycle numeric(6,3) check (kwh_per_cycle > 0 and kwh_per_cycle <= 100),
 cycles_per_week numeric(5,2) check (cycles_per_week > 0 and cycles_per_week <= 200),
 kwh_year numeric(8,1) check (kwh_year > 0 and kwh_year <= 100000),
 months_per_year smallint not null default 12 check (months_per_year between 1 and 12),
 standby_watts numeric(5,1) not null default 0 check (standby_watts between 0 and 500),
 notes text not null default '' check (char_length(notes) <= 200),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint home_appliances_mode_fields check (case mode
  when 'hours' then watts is not null and hours_per_day is not null and days_per_week is not null
  when 'cycles' then kwh_per_cycle is not null and cycles_per_week is not null
  else kwh_year is not null end)
);
create index if not exists idx_home_appliances_home on public.home_appliances(home_id) where home_id is not null;
create index if not exists idx_home_appliances_user on public.home_appliances(user_id);
comment on table public.home_appliances is 'Apparecchi elettrici di casa e quanto si usano: consumo e costo stimati.';

create or replace function private.v104_appliance_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_appliances:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_appliances x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 200 then raise exception 'Ci sono già 200 apparecchi: elimina quelli che non usi più.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v104_appliance_guard() from public, anon, authenticated;
drop trigger if exists v104_appliance_guard on public.home_appliances;
create trigger v104_appliance_guard before insert or update on public.home_appliances for each row execute function private.v104_appliance_guard();
drop trigger if exists v83_to_bin on public.home_appliances;
create trigger v83_to_bin before delete on public.home_appliances for each row execute function private.v83_to_bin();
alter table public.home_appliances enable row level security;
drop policy if exists v104_read on public.home_appliances;
drop policy if exists v104_insert on public.home_appliances;
drop policy if exists v104_update on public.home_appliances;
drop policy if exists v104_delete on public.home_appliances;
create policy v104_read on public.home_appliances for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v104_insert on public.home_appliances for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v104_update on public.home_appliances for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v104_delete on public.home_appliances for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_appliances from anon, authenticated;
grant select, insert, delete on public.home_appliances to authenticated;
grant update (name, kind, mode, quantity, watts, hours_per_day, days_per_week, kwh_per_cycle, cycles_per_week, kwh_year, months_per_year, standby_watts, notes) on public.home_appliances to authenticated;
grant select, insert, update, delete on public.home_appliances to service_role;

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
  'home_appliances'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
