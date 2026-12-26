-- Casa in Ordine: chi usa l'auto (scelta dell'utente del 26 dicembre 2026, giro 17).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v105_prezzi_spesa.sql. Rieseguibile.
--
-- home_vehicle_bookings: chi prende un veicolo della casa, da quando a quando. Gli orari sono quelli dell'orologio di casa,
-- senza fuso. Due prenotazioni si possono sovrapporre: l'app lo dice prima di salvare e poi le segna tutte e due, perché
-- a volte si va insieme. Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono.
-- Limite: 3000 per veicolo.
begin;

create table if not exists public.home_vehicle_bookings (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid not null references public.homes(id) on delete cascade,
 vehicle_id uuid not null references public.home_vehicles(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 60),
 purpose text not null default '' check (char_length(purpose) <= 120),
 starts_at timestamp not null,
 ends_at timestamp not null,
 created_at timestamptz not null default now(),
 check (starts_at >= timestamp '2000-01-01' and ends_at > starts_at and ends_at <= starts_at + interval '60 days')
);
create index if not exists idx_home_vehicle_bookings_vehicle on public.home_vehicle_bookings(vehicle_id, starts_at);
create index if not exists idx_home_vehicle_bookings_home on public.home_vehicle_bookings(home_id, ends_at);
create index if not exists idx_home_vehicle_bookings_user on public.home_vehicle_bookings(user_id);
comment on table public.home_vehicle_bookings is 'Chi usa i veicoli della casa, da quando a quando.';

create or replace function private.v106_booking_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare house uuid; n int;
begin
 -- Il veicolo bloccato: il numero si conta uno alla volta. Cambiando veicolo resta quello della stessa casa.
 select v.home_id into house from public.home_vehicles v where v.id = new.vehicle_id for no key update;
 if house is distinct from new.home_id then raise exception 'Il veicolo è di un''altra casa' using errcode = '23514'; end if;
 if tg_op = 'UPDATE' and new.vehicle_id = old.vehicle_id then return new; end if;
 select count(*) into n from public.home_vehicle_bookings b where b.vehicle_id = new.vehicle_id;
 if n >= 3000 then raise exception 'Ci sono già 3000 prenotazioni per questo veicolo.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v106_booking_guard() from public, anon, authenticated;
drop trigger if exists v106_booking_guard on public.home_vehicle_bookings;
create trigger v106_booking_guard before insert or update on public.home_vehicle_bookings for each row execute function private.v106_booking_guard();
drop trigger if exists v83_to_bin on public.home_vehicle_bookings;
create trigger v83_to_bin before delete on public.home_vehicle_bookings for each row execute function private.v83_to_bin();
alter table public.home_vehicle_bookings enable row level security;
drop policy if exists v106_read on public.home_vehicle_bookings;
drop policy if exists v106_insert on public.home_vehicle_bookings;
drop policy if exists v106_update on public.home_vehicle_bookings;
drop policy if exists v106_delete on public.home_vehicle_bookings;
create policy v106_read on public.home_vehicle_bookings for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v106_insert on public.home_vehicle_bookings for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v106_update on public.home_vehicle_bookings for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v106_delete on public.home_vehicle_bookings for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_vehicle_bookings from anon, authenticated;
grant select, insert, delete on public.home_vehicle_bookings to authenticated;
grant update (vehicle_id, who, purpose, starts_at, ends_at) on public.home_vehicle_bookings to authenticated;
grant select, insert, update, delete on public.home_vehicle_bookings to service_role;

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
  'home_vehicle_bookings'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

-- Un veicolo eliminato porta con sé anche le prenotazioni (in cascata): vanno nel suo pacchetto con i rifornimenti.
create or replace function pg_temp.v106_edit(fn regprocedure, old_text text, new_text text) returns void
language plpgsql as $$
declare def text := pg_get_functiondef(fn); n int;
begin
 if strpos(def, new_text) > 0 then return; end if;
 n := (length(def) - length(replace(def, old_text, ''))) / length(old_text);
 if n <> 1 then raise exception 'v106: % non è come previsto (% volte)', fn, n; end if;
 execute replace(def, old_text, new_text);
end $$;
select pg_temp.v106_edit('public.cancel_vehicle_recurring()', $q$ from public.home_fuel_logs f where f.vehicle_id=old.id), '[]'::jsonb))$q$, $q$ from public.home_fuel_logs f where f.vehicle_id=old.id), '[]'::jsonb))
   || jsonb_build_object('bookings', coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at) from public.home_vehicle_bookings b where b.vehicle_id=old.id), '[]'::jsonb))$q$);
select pg_temp.v106_edit('public.v20_restore_deleted(uuid)', $q$   from jsonb_array_elements(coalesce(item->'fuel_logs','[]'::jsonb)) f on conflict (id) do nothing;$q$, $q$   from jsonb_array_elements(coalesce(item->'fuel_logs','[]'::jsonb)) f on conflict (id) do nothing;
  -- v10.6: e le prenotazioni.
  insert into public.home_vehicle_bookings select (jsonb_populate_record(null::public.home_vehicle_bookings, b || jsonb_build_object('home_id', entry.home_id, 'vehicle_id', entry.record_id,
    'user_id', case when exists(select 1 from auth.users u where u.id=(b->>'user_id')::uuid) then b->>'user_id' else entry.user_id::text end))).*
   from jsonb_array_elements(coalesce(item->'bookings','[]'::jsonb)) b on conflict (id) do nothing;$q$);

commit;
