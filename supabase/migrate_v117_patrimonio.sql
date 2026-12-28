-- Casa in Ordine: conti e patrimonio (scelta dell'utente del 28 dicembre 2026, giro 19).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v116_multe.sql. Rieseguibile.
--
-- home_accounts: un conto, dei risparmi, una casa, un'auto o un debito. home_account_values: quanto valeva in un certo
-- giorno, scritto a mano (nessun collegamento con la banca). Di un debito (kind = 'debt') si scrive quanto resta da dare.
-- Mutui e prestiti si contano da soli (lib/networth.mjs). Accesso come le altre voci: in una casa i membri leggono,
-- proprietario ed editor scrivono; nello spazio personale solo la persona. Limiti: 60 conti per spazio, 1000 valori ciascuno.
begin;

create table if not exists public.home_accounts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 60),
 kind text not null default 'bank' check (kind in ('bank','savings','cash','invest','pension','property','vehicle','other','debt')),
 who text not null default '' check (char_length(who) <= 40),
 closed_on date,
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_accounts_home on public.home_accounts(home_id) where home_id is not null;
create index if not exists idx_home_accounts_user on public.home_accounts(user_id);
comment on table public.home_accounts is 'Conti, risparmi, beni e debiti della famiglia.';

create table if not exists public.home_account_values (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.home_accounts(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null check (on_date >= date '2000-01-01'),
 value_cents bigint not null check (value_cents between -1000000000000 and 1000000000000),
 created_at timestamptz not null default now(),
 unique (account_id, on_date)
);
create index if not exists idx_home_account_values_created_by on public.home_account_values(created_by);
comment on table public.home_account_values is 'Quanto valeva un conto o un bene in un certo giorno.';

create or replace function private.v117_account_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_accounts:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_accounts x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 60 then raise exception 'Ci sono già 60 conti: elimina quelli chiusi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v117_account_guard() from public, anon, authenticated;
drop trigger if exists v117_account_guard on public.home_accounts;
create trigger v117_account_guard before insert or update on public.home_accounts for each row execute function private.v117_account_guard();

create or replace function private.v117_value_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_accounts p where p.id = new.account_id for no key update;
 select count(*) into n from public.home_account_values x where x.account_id = new.account_id;
 if n >= 1000 then raise exception 'Ci sono già 1000 valori per questo conto.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v117_value_guard() from public, anon, authenticated;
drop trigger if exists v117_value_guard on public.home_account_values;
create trigger v117_value_guard before insert on public.home_account_values for each row execute function private.v117_value_guard();

create or replace function private.v117_account_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_accounts p where p.id = target
  and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
$$;
revoke all on function private.v117_account_access(uuid, boolean) from public, anon;
grant execute on function private.v117_account_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_accounts;
create trigger v83_to_bin before delete on public.home_accounts for each row execute function private.v83_to_bin();
alter table public.home_accounts enable row level security;
drop policy if exists v117_read on public.home_accounts;
drop policy if exists v117_insert on public.home_accounts;
drop policy if exists v117_update on public.home_accounts;
drop policy if exists v117_delete on public.home_accounts;
create policy v117_read on public.home_accounts for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v117_insert on public.home_accounts for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v117_update on public.home_accounts for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v117_delete on public.home_accounts for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_accounts from anon, authenticated;
grant select, insert, delete on public.home_accounts to authenticated;
grant update (name, kind, who, closed_on, notes) on public.home_accounts to authenticated;
grant select, insert, update, delete on public.home_accounts to service_role;
drop trigger if exists v83_to_bin on public.home_account_values;
create trigger v83_to_bin before delete on public.home_account_values for each row execute function private.v83_to_bin();
alter table public.home_account_values enable row level security;
drop policy if exists v117_read on public.home_account_values;
drop policy if exists v117_insert on public.home_account_values;
drop policy if exists v117_update on public.home_account_values;
drop policy if exists v117_delete on public.home_account_values;
create policy v117_read on public.home_account_values for select to authenticated using (private.v117_account_access(account_id, false));
create policy v117_insert on public.home_account_values for insert to authenticated with check (created_by = (select auth.uid()) and private.v117_account_access(account_id, true));
create policy v117_update on public.home_account_values for update to authenticated using (private.v117_account_access(account_id, true)) with check (private.v117_account_access(account_id, true));
create policy v117_delete on public.home_account_values for delete to authenticated using (private.v117_account_access(account_id, true));
revoke all on public.home_account_values from anon, authenticated;
grant select, insert, delete on public.home_account_values to authenticated;
grant update (on_date, value_cents) on public.home_account_values to authenticated;
grant select, insert, update, delete on public.home_account_values to service_role;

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
  'home_accounts','home_account_values'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
