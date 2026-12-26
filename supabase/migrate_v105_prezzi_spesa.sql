-- Casa in Ordine: prezzi della spesa (scelta dell'utente del 26 dicembre 2026, giro 16).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v104_consumi_apparecchi.sql. Rieseguibile.
--
-- home_price_points: quanto costa un prodotto in un negozio in un certo giorno. Quantità e unità della confezione servono
-- a confrontare confezioni diverse al chilo, al litro o al pezzo (lib/grocery-prices.mjs); grammi e millilitri si salvano
-- già in chili e litri. Ogni prezzo resta: si vede se un prodotto è aumentato.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 5000 per spazio.
begin;

create table if not exists public.home_price_points (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 product text not null check (char_length(btrim(product)) between 1 and 120),
 shop text not null check (char_length(btrim(shop)) between 1 and 60),
 price_cents integer not null check (price_cents between 1 and 10000000),
 amount numeric(9,3) not null default 1 check (amount > 0 and amount <= 100000),
 unit text not null default 'pz' check (unit in ('kg','l','pz')),
 promo boolean not null default false,
 seen_on date not null default current_date check (seen_on >= date '2000-01-01'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_price_points_home on public.home_price_points(home_id) where home_id is not null;
create index if not exists idx_home_price_points_user on public.home_price_points(user_id);
comment on table public.home_price_points is 'Prezzi della spesa: quanto costa un prodotto in un negozio in un certo giorno.';

create or replace function private.v105_price_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_price_points:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_price_points x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 5000 then raise exception 'Ci sono già 5000 prezzi: elimina quelli più vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v105_price_guard() from public, anon, authenticated;
drop trigger if exists v105_price_guard on public.home_price_points;
create trigger v105_price_guard before insert or update on public.home_price_points for each row execute function private.v105_price_guard();
drop trigger if exists v83_to_bin on public.home_price_points;
create trigger v83_to_bin before delete on public.home_price_points for each row execute function private.v83_to_bin();
alter table public.home_price_points enable row level security;
drop policy if exists v105_read on public.home_price_points;
drop policy if exists v105_insert on public.home_price_points;
drop policy if exists v105_update on public.home_price_points;
drop policy if exists v105_delete on public.home_price_points;
create policy v105_read on public.home_price_points for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v105_insert on public.home_price_points for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v105_update on public.home_price_points for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v105_delete on public.home_price_points for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_price_points from anon, authenticated;
grant select, insert, delete on public.home_price_points to authenticated;
grant update (product, shop, price_cents, amount, unit, promo, seen_on) on public.home_price_points to authenticated;
grant select, insert, update, delete on public.home_price_points to service_role;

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
  'home_price_points'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
