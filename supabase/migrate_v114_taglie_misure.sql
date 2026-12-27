-- Casa in Ordine: taglie e misure (scelta dell'utente del 27 dicembre 2026, giro 18).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v113_turni.sql. Rieseguibile.
--
-- home_sizes: la taglia di una persona per un tipo di cosa (maglie, scarpe…), con la nota sulla marca; growing: è un
-- bambino e cresce, quindi dopo qualche mese la taglia va ricontrollata. home_spaces: le misure di casa (stanze, finestre,
-- porte, spazi per i mobili) in centimetri e i colori delle pareti (codice e tinta). I conti sono in lib/sizes.mjs.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 300 e 300 per spazio.
begin;

create table if not exists public.home_sizes (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 40),
 kind text not null default 'top' check (kind in ('top','bottom','dress','jacket','shoes','socks','underwear','hat','gloves','belt','ring','height','other')),
 size text not null check (char_length(btrim(size)) between 1 and 30),
 note text not null default '' check (char_length(note) <= 80),
 growing boolean not null default false,
 measured_on date not null default current_date check (measured_on >= date '2000-01-01'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_sizes_home on public.home_sizes(home_id) where home_id is not null;
create index if not exists idx_home_sizes_user on public.home_sizes(user_id);
comment on table public.home_sizes is 'Taglie di ognuno: vestiti, scarpe, anelli.';

create table if not exists public.home_spaces (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 place text not null check (char_length(btrim(place)) between 1 and 60),
 kind text not null default 'gap' check (kind in ('room','window','door','gap','paint','other')),
 name text not null default '' check (char_length(name) <= 80),
 width_cm numeric(7,1) check (width_cm > 0 and width_cm <= 100000),
 depth_cm numeric(7,1) check (depth_cm > 0 and depth_cm <= 100000),
 height_cm numeric(7,1) check (height_cm > 0 and height_cm <= 100000),
 paint_code text not null default '' check (char_length(paint_code) <= 80),
 paint_hex text check (paint_hex ~ '^#[0-9a-f]{6}$'),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint home_spaces_fields check (case when kind = 'paint' then (paint_code <> '' or paint_hex is not null) and width_cm is null and depth_cm is null and height_cm is null
  else coalesce(width_cm, depth_cm, height_cm) is not null and paint_code = '' and paint_hex is null end)
);
create index if not exists idx_home_spaces_home on public.home_spaces(home_id) where home_id is not null;
create index if not exists idx_home_spaces_user on public.home_spaces(user_id);
comment on table public.home_spaces is 'Misure di casa: stanze, finestre, porte, spazi per i mobili e colori delle pareti.';

create or replace function private.v114_size_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_sizes:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_sizes x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 taglie: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v114_size_guard() from public, anon, authenticated;
drop trigger if exists v114_size_guard on public.home_sizes;
create trigger v114_size_guard before insert or update on public.home_sizes for each row execute function private.v114_size_guard();

create or replace function private.v114_space_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_spaces:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_spaces x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 misure: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v114_space_guard() from public, anon, authenticated;
drop trigger if exists v114_space_guard on public.home_spaces;
create trigger v114_space_guard before insert or update on public.home_spaces for each row execute function private.v114_space_guard();

drop trigger if exists v83_to_bin on public.home_sizes;
create trigger v83_to_bin before delete on public.home_sizes for each row execute function private.v83_to_bin();
alter table public.home_sizes enable row level security;
drop policy if exists v114_read on public.home_sizes;
drop policy if exists v114_insert on public.home_sizes;
drop policy if exists v114_update on public.home_sizes;
drop policy if exists v114_delete on public.home_sizes;
create policy v114_read on public.home_sizes for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v114_insert on public.home_sizes for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v114_update on public.home_sizes for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v114_delete on public.home_sizes for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_sizes from anon, authenticated;
grant select, insert, delete on public.home_sizes to authenticated;
grant update (who, kind, size, note, growing, measured_on) on public.home_sizes to authenticated;
grant select, insert, update, delete on public.home_sizes to service_role;
drop trigger if exists v83_to_bin on public.home_spaces;
create trigger v83_to_bin before delete on public.home_spaces for each row execute function private.v83_to_bin();
alter table public.home_spaces enable row level security;
drop policy if exists v114_read on public.home_spaces;
drop policy if exists v114_insert on public.home_spaces;
drop policy if exists v114_update on public.home_spaces;
drop policy if exists v114_delete on public.home_spaces;
create policy v114_read on public.home_spaces for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v114_insert on public.home_spaces for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v114_update on public.home_spaces for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v114_delete on public.home_spaces for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_spaces from anon, authenticated;
grant select, insert, delete on public.home_spaces to authenticated;
grant update (place, kind, name, width_cm, depth_cm, height_cm, paint_code, paint_hex, notes) on public.home_spaces to authenticated;
grant select, insert, update, delete on public.home_spaces to service_role;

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
  'home_sizes','home_spaces'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
