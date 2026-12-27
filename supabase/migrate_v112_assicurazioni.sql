-- Casa in Ordine: assicurazioni e sinistri (scelta dell'utente del 27 dicembre 2026, giro 18).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v111_entrate.sql. Rieseguibile.
--
-- home_policies: una polizza: che cosa copre, massimale, franchigia, premio e quando scade. auto_renew: si rinnova da sola,
-- e allora notice_days dice quanti giorni prima si deve disdire. Il premio di prima lo scrive il database. home_claims: un
-- sinistro denunciato o da denunciare, con il prossimo passo e quanto è stato pagato. Date e conti sono in
-- lib/policies.mjs. Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limiti: 60
-- polizze per spazio, 200 sinistri ciascuna.
begin;

create table if not exists public.home_policies (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 kind text not null default 'home' check (kind in ('car','home','health','accident','life','liability','travel','pet','other')),
 company text not null default '' check (char_length(company) <= 80),
 number text not null default '' check (char_length(number) <= 60),
 covered text not null default '' check (char_length(covered) <= 500),
 limit_cents bigint check (limit_cents between 0 and 100000000000),
 deductible_cents integer check (deductible_cents between 0 and 1000000000),
 premium_cents integer not null default 0 check (premium_cents between 0 and 100000000),
 pay_months smallint not null default 12 check (pay_months in (1,3,6,12)),
 expires_on date not null check (expires_on >= date '2000-01-01'),
 auto_renew boolean not null default false,
 notice_days smallint not null default 0 check (notice_days between 0 and 180),
 remind_days smallint default 30 check (remind_days between 1 and 90),
 contact text not null default '' check (char_length(contact) <= 80),
 claim_phone text not null default '' check (char_length(claim_phone) <= 40),
 claim_email text not null default '' check (char_length(claim_email) <= 120),
 ended_on date,
 old_premium_cents integer check (old_premium_cents between 0 and 100000000),
 premium_changed_on date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_policies_home on public.home_policies(home_id) where home_id is not null;
create index if not exists idx_home_policies_user on public.home_policies(user_id);
create index if not exists idx_home_policies_open on public.home_policies(expires_on) where ended_on is null and remind_days is not null;
comment on table public.home_policies is 'Polizze: copertura, massimale, franchigia, premio e scadenza.';

create table if not exists public.home_claims (
 id uuid primary key default gen_random_uuid(),
 policy_id uuid not null references public.home_policies(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 what text not null check (char_length(btrim(what)) between 1 and 120),
 happened_on date not null check (happened_on >= date '2000-01-01'),
 status text not null default 'todo' check (status in ('todo','reported','survey','paid','refused')),
 reported_on date,
 number text not null default '' check (char_length(number) <= 60),
 next_step text not null default '' check (char_length(next_step) <= 160),
 next_on date,
 asked_cents integer check (asked_cents between 0 and 1000000000),
 paid_cents integer check (paid_cents between 0 and 1000000000),
 closed_on date,
 contact text not null default '' check (char_length(contact) <= 120),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 check (reported_on is null or reported_on >= happened_on)
);
create index if not exists idx_home_claims_policy on public.home_claims(policy_id, happened_on);
create index if not exists idx_home_claims_created_by on public.home_claims(created_by);
comment on table public.home_claims is 'Sinistri: denuncia, prossimo passo e quanto è stato pagato.';

create or replace function private.v112_policy_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then
  new.updated_at := now();
  -- Il premio di prima resta scritto, per dire di quanto è cambiato: solo se si paga ancora con la stessa cadenza.
  if new.premium_cents <> old.premium_cents then
   if new.pay_months = old.pay_months then new.old_premium_cents := old.premium_cents; new.premium_changed_on := (now() at time zone 'Europe/Rome')::date;
   else new.old_premium_cents := null; new.premium_changed_on := null; end if;
  end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('home_policies:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_policies x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 60 then raise exception 'Ci sono già 60 polizze: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v112_policy_guard() from public, anon, authenticated;
drop trigger if exists v112_policy_guard on public.home_policies;
create trigger v112_policy_guard before insert or update on public.home_policies for each row execute function private.v112_policy_guard();

create or replace function private.v112_claim_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_policies p where p.id = new.policy_id for no key update;
 select count(*) into n from public.home_claims c where c.policy_id = new.policy_id;
 if n >= 200 then raise exception 'Ci sono già 200 sinistri per questa polizza.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v112_claim_guard() from public, anon, authenticated;
drop trigger if exists v112_claim_guard on public.home_claims;
create trigger v112_claim_guard before insert on public.home_claims for each row execute function private.v112_claim_guard();

create or replace function private.v112_policy_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_policies p where p.id = target
  and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
$$;
revoke all on function private.v112_policy_access(uuid, boolean) from public, anon;
grant execute on function private.v112_policy_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_policies;
create trigger v83_to_bin before delete on public.home_policies for each row execute function private.v83_to_bin();
alter table public.home_policies enable row level security;
drop policy if exists v112_read on public.home_policies;
drop policy if exists v112_insert on public.home_policies;
drop policy if exists v112_update on public.home_policies;
drop policy if exists v112_delete on public.home_policies;
create policy v112_read on public.home_policies for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v112_insert on public.home_policies for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v112_update on public.home_policies for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v112_delete on public.home_policies for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_policies from anon, authenticated;
grant select, insert, delete on public.home_policies to authenticated;
grant update (name, kind, company, number, covered, limit_cents, deductible_cents, premium_cents, pay_months, expires_on, auto_renew, notice_days, remind_days, contact, claim_phone, claim_email, ended_on, notes) on public.home_policies to authenticated;
grant select, insert, update, delete on public.home_policies to service_role;
drop trigger if exists v83_to_bin on public.home_claims;
create trigger v83_to_bin before delete on public.home_claims for each row execute function private.v83_to_bin();
alter table public.home_claims enable row level security;
drop policy if exists v112_read on public.home_claims;
drop policy if exists v112_insert on public.home_claims;
drop policy if exists v112_update on public.home_claims;
drop policy if exists v112_delete on public.home_claims;
create policy v112_read on public.home_claims for select to authenticated using (private.v112_policy_access(policy_id, false));
create policy v112_insert on public.home_claims for insert to authenticated with check (created_by = (select auth.uid()) and private.v112_policy_access(policy_id, true));
create policy v112_update on public.home_claims for update to authenticated using (private.v112_policy_access(policy_id, true)) with check (private.v112_policy_access(policy_id, true));
create policy v112_delete on public.home_claims for delete to authenticated using (private.v112_policy_access(policy_id, true));
revoke all on public.home_claims from anon, authenticated;
grant select, insert, delete on public.home_claims to authenticated;
grant update (what, happened_on, status, reported_on, number, next_step, next_on, asked_cents, paid_cents, closed_on, contact, notes) on public.home_claims to authenticated;
grant select, insert, update, delete on public.home_claims to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_policies boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating','policy'));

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
  'home_policies','home_claims'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
