-- Casa in Ordine: pellet, legna, GPL e gasolio (scelta dell'utente del 26 dicembre 2026, giro 17).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v109_fotovoltaico.sql. Rieseguibile.
--
-- home_heating_stocks: una scorta per scaldarsi: che cosa, in che unità, quando è poca. home_heating_moves: «delivery» è
-- una consegna (quanto e quanto è costata), «level» è quanto ne resta contandola o leggendo il serbatoio. Il consumo e il
-- giorno in cui finisce si ricavano (lib/heating.mjs). Accesso come le altre voci: i membri della casa leggono,
-- proprietario ed editor scrivono. Limiti: 10 scorte per spazio, 2000 righe ciascuna.
begin;

create table if not exists public.home_heating_stocks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 fuel text not null default 'pellet' check (fuel in ('pellet','wood','lpg','oil','other')),
 unit text not null default 'bag' check (unit in ('bag','kg','quintal','litre','m3')),
 low_level numeric(9,1) not null default 0 check (low_level between 0 and 1000000),
 supplier text not null default '' check (char_length(supplier) <= 80),
 phone text not null default '' check (char_length(phone) <= 40),
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_heating_stocks_home on public.home_heating_stocks(home_id) where home_id is not null;
create index if not exists idx_home_heating_stocks_user on public.home_heating_stocks(user_id);
comment on table public.home_heating_stocks is 'Scorte per scaldarsi: pellet, legna, GPL, gasolio.';

create table if not exists public.home_heating_moves (
 id uuid primary key default gen_random_uuid(),
 stock_id uuid not null references public.home_heating_stocks(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('delivery','level')),
 on_date date not null check (on_date >= date '2000-01-01'),
 quantity numeric(9,1) not null check (quantity >= 0 and quantity <= 1000000 and (kind = 'level' or quantity > 0)),
 total_cents integer check (total_cents between 0 and 100000000 and (kind = 'delivery' or total_cents is null)),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_heating_moves_stock on public.home_heating_moves(stock_id, on_date);
create index if not exists idx_home_heating_moves_created_by on public.home_heating_moves(created_by);
comment on table public.home_heating_moves is 'Scorte per scaldarsi: consegne e quanto ne resta.';

create or replace function private.v110_heating_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_heating_stocks:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_heating_stocks x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 10 then raise exception 'Ci sono già 10 scorte per scaldarsi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v110_heating_guard() from public, anon, authenticated;
drop trigger if exists v110_heating_guard on public.home_heating_stocks;
create trigger v110_heating_guard before insert or update on public.home_heating_stocks for each row execute function private.v110_heating_guard();

create or replace function private.v110_move_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_heating_stocks s where s.id = new.stock_id for no key update;
 select count(*) into n from public.home_heating_moves m where m.stock_id = new.stock_id;
 if n >= 2000 then raise exception 'Ci sono già 2000 righe per questa scorta.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v110_move_guard() from public, anon, authenticated;
drop trigger if exists v110_move_guard on public.home_heating_moves;
create trigger v110_move_guard before insert on public.home_heating_moves for each row execute function private.v110_move_guard();

create or replace function private.v110_heating_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_heating_stocks s where s.id = target
  and case when edit then private.v19_can_edit(s.user_id, s.home_id) else private.v19_can_read(s.user_id, s.home_id) end)
$$;
revoke all on function private.v110_heating_access(uuid, boolean) from public, anon;
grant execute on function private.v110_heating_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_heating_stocks;
create trigger v83_to_bin before delete on public.home_heating_stocks for each row execute function private.v83_to_bin();
alter table public.home_heating_stocks enable row level security;
drop policy if exists v110_read on public.home_heating_stocks;
drop policy if exists v110_insert on public.home_heating_stocks;
drop policy if exists v110_update on public.home_heating_stocks;
drop policy if exists v110_delete on public.home_heating_stocks;
create policy v110_read on public.home_heating_stocks for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v110_insert on public.home_heating_stocks for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v110_update on public.home_heating_stocks for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v110_delete on public.home_heating_stocks for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_heating_stocks from anon, authenticated;
grant select, insert, delete on public.home_heating_stocks to authenticated;
grant update (name, fuel, unit, low_level, supplier, phone, remind, notes) on public.home_heating_stocks to authenticated;
grant select, insert, update, delete on public.home_heating_stocks to service_role;
drop trigger if exists v83_to_bin on public.home_heating_moves;
create trigger v83_to_bin before delete on public.home_heating_moves for each row execute function private.v83_to_bin();
alter table public.home_heating_moves enable row level security;
drop policy if exists v110_read on public.home_heating_moves;
drop policy if exists v110_insert on public.home_heating_moves;
drop policy if exists v110_update on public.home_heating_moves;
drop policy if exists v110_delete on public.home_heating_moves;
create policy v110_read on public.home_heating_moves for select to authenticated using (private.v110_heating_access(stock_id, false));
create policy v110_insert on public.home_heating_moves for insert to authenticated with check (created_by = (select auth.uid()) and private.v110_heating_access(stock_id, true));
create policy v110_update on public.home_heating_moves for update to authenticated using (private.v110_heating_access(stock_id, true)) with check (private.v110_heating_access(stock_id, true));
create policy v110_delete on public.home_heating_moves for delete to authenticated using (private.v110_heating_access(stock_id, true));
revoke all on public.home_heating_moves from anon, authenticated;
grant select, insert, delete on public.home_heating_moves to authenticated;
grant update (kind, on_date, quantity, total_cents) on public.home_heating_moves to authenticated;
grant select, insert, update, delete on public.home_heating_moves to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_heating boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating'));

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
  'home_heating_stocks','home_heating_moves'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
