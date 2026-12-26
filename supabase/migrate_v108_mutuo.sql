-- Casa in Ordine: mutuo e prestiti (scelta dell'utente del 26 dicembre 2026, giro 17).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v107_abbonamenti.sql. Rieseguibile.
--
-- home_mortgages: un mutuo o un prestito a rata costante: quanto si è preso, a che tasso, in quante rate, dalla prima.
-- home_mortgage_extras: quello che è cambiato dopo. «extra»: soldi versati in anticipo, per finire prima («shorter») o per
-- abbassare la rata («lower»); «rate»: il tasso nuovo; «balance»: il debito vero scritto dalla banca a quella data.
-- Le rate si ricavano (lib/mortgage.mjs). Accesso come le altre voci: i membri della casa leggono, proprietario ed editor
-- scrivono. Limiti: 20 per spazio, 300 cambiamenti ciascuno.
begin;

create table if not exists public.home_mortgages (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 kind text not null default 'mortgage' check (kind in ('mortgage','loan')),
 bank text not null default '' check (char_length(bank) <= 80),
 principal_cents integer not null check (principal_cents between 100 and 2000000000),
 annual_rate numeric(6,3) not null check (annual_rate between 0 and 40),
 rate_type text not null default 'fixed' check (rate_type in ('fixed','variable')),
 months smallint not null check (months between 1 and 600),
 first_on date not null check (first_on >= date '1970-01-01'),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_mortgages_home on public.home_mortgages(home_id) where home_id is not null;
create index if not exists idx_home_mortgages_user on public.home_mortgages(user_id);
comment on table public.home_mortgages is 'Mutui e prestiti a rata costante: importo, tasso, numero di rate e prima rata.';

create table if not exists public.home_mortgage_extras (
 id uuid primary key default gen_random_uuid(),
 mortgage_id uuid not null references public.home_mortgages(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('extra','rate','balance')),
 on_date date not null check (on_date >= date '1970-01-01'),
 amount_cents integer check (amount_cents between 0 and 2000000000),
 effect text check (effect in ('shorter','lower')),
 rate numeric(6,3) check (rate between 0 and 40),
 created_at timestamptz not null default now(),
 constraint home_mortgage_extras_fields check (case kind
  when 'extra' then amount_cents is not null and amount_cents > 0 and effect is not null and rate is null
  when 'rate' then rate is not null and amount_cents is null and effect is null
  else amount_cents is not null and effect is null and rate is null end)
);
create index if not exists idx_home_mortgage_extras_mortgage on public.home_mortgage_extras(mortgage_id, on_date);
create index if not exists idx_home_mortgage_extras_created_by on public.home_mortgage_extras(created_by);
comment on table public.home_mortgage_extras is 'Mutui: versamenti in anticipo, cambi di tasso e saldi della banca.';

create or replace function private.v108_mortgage_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_mortgages:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_mortgages x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 20 then raise exception 'Ci sono già 20 mutui e prestiti: elimina quelli finiti.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v108_mortgage_guard() from public, anon, authenticated;
drop trigger if exists v108_mortgage_guard on public.home_mortgages;
create trigger v108_mortgage_guard before insert or update on public.home_mortgages for each row execute function private.v108_mortgage_guard();

create or replace function private.v108_extra_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_mortgages m where m.id = new.mortgage_id for no key update;
 select count(*) into n from public.home_mortgage_extras e where e.mortgage_id = new.mortgage_id;
 if n >= 300 then raise exception 'Ci sono già 300 cambiamenti per questo mutuo.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v108_extra_guard() from public, anon, authenticated;
drop trigger if exists v108_extra_guard on public.home_mortgage_extras;
create trigger v108_extra_guard before insert on public.home_mortgage_extras for each row execute function private.v108_extra_guard();

create or replace function private.v108_mortgage_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_mortgages m where m.id = target
  and case when edit then private.v19_can_edit(m.user_id, m.home_id) else private.v19_can_read(m.user_id, m.home_id) end)
$$;
revoke all on function private.v108_mortgage_access(uuid, boolean) from public, anon;
grant execute on function private.v108_mortgage_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_mortgages;
create trigger v83_to_bin before delete on public.home_mortgages for each row execute function private.v83_to_bin();
alter table public.home_mortgages enable row level security;
drop policy if exists v108_read on public.home_mortgages;
drop policy if exists v108_insert on public.home_mortgages;
drop policy if exists v108_update on public.home_mortgages;
drop policy if exists v108_delete on public.home_mortgages;
create policy v108_read on public.home_mortgages for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v108_insert on public.home_mortgages for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v108_update on public.home_mortgages for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v108_delete on public.home_mortgages for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_mortgages from anon, authenticated;
grant select, insert, delete on public.home_mortgages to authenticated;
grant update (name, kind, bank, principal_cents, annual_rate, rate_type, months, first_on, notes) on public.home_mortgages to authenticated;
grant select, insert, update, delete on public.home_mortgages to service_role;
drop trigger if exists v83_to_bin on public.home_mortgage_extras;
create trigger v83_to_bin before delete on public.home_mortgage_extras for each row execute function private.v83_to_bin();
alter table public.home_mortgage_extras enable row level security;
drop policy if exists v108_read on public.home_mortgage_extras;
drop policy if exists v108_insert on public.home_mortgage_extras;
drop policy if exists v108_update on public.home_mortgage_extras;
drop policy if exists v108_delete on public.home_mortgage_extras;
create policy v108_read on public.home_mortgage_extras for select to authenticated using (private.v108_mortgage_access(mortgage_id, false));
create policy v108_insert on public.home_mortgage_extras for insert to authenticated with check (created_by = (select auth.uid()) and private.v108_mortgage_access(mortgage_id, true));
create policy v108_update on public.home_mortgage_extras for update to authenticated using (private.v108_mortgage_access(mortgage_id, true)) with check (private.v108_mortgage_access(mortgage_id, true));
create policy v108_delete on public.home_mortgage_extras for delete to authenticated using (private.v108_mortgage_access(mortgage_id, true));
revoke all on public.home_mortgage_extras from anon, authenticated;
grant select, insert, delete on public.home_mortgage_extras to authenticated;
grant update (kind, on_date, amount_cents, effect, rate) on public.home_mortgage_extras to authenticated;
grant select, insert, update, delete on public.home_mortgage_extras to service_role;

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
  'home_mortgages','home_mortgage_extras'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
