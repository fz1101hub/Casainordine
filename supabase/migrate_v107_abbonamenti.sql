-- Casa in Ordine: abbonamenti (scelta dell'utente del 26 dicembre 2026, giro 17).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v106_uso_auto.sql. Rieseguibile.
--
-- home_subscriptions: streaming, palestra, app: quanto costano, ogni quanto si rinnovano, chi li usa e quanto. renews_on è
-- un giorno di rinnovo qualsiasi: i successivi si ricavano (lib/subscriptions.mjs). trial_until: ultimo giorno della prova
-- gratuita. notice_days: quanti giorni prima si deve disdire. Il prezzo di prima lo scrive il database.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 200 per spazio.
begin;

create table if not exists public.home_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 category text not null default 'other' check (category in ('video','music','software','cloud','gaming','news','fitness','delivery','other')),
 price_cents integer not null check (price_cents between 0 and 10000000),
 every_months smallint not null default 1 check (every_months between 1 and 36),
 renews_on date not null check (renews_on >= date '2000-01-01'),
 trial_until date,
 notice_days smallint not null default 1 check (notice_days between 0 and 180),
 remind_days smallint check (remind_days between 1 and 60),
 usage text not null default 'often' check (usage in ('often','sometimes','rarely')),
 who text not null default '' check (char_length(who) <= 60),
 payment text not null default '' check (char_length(payment) <= 80),
 link text not null default '' check (char_length(link) <= 300 and (link = '' or link ~ '^https://[^[:space:]]+$')),
 cancelled_on date,
 old_price_cents integer check (old_price_cents between 0 and 10000000),
 price_changed_on date,
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_subscriptions_home on public.home_subscriptions(home_id) where home_id is not null;
create index if not exists idx_home_subscriptions_user on public.home_subscriptions(user_id);
create index if not exists idx_home_subscriptions_open on public.home_subscriptions(renews_on) where cancelled_on is null and remind_days is not null;
comment on table public.home_subscriptions is 'Abbonamenti: costo, rinnovo, prova gratuita e quanto si usano.';

create or replace function private.v107_subscription_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then
  new.updated_at := now();
  -- Il prezzo di prima resta scritto, per dire di quanto è aumentato: solo se si paga ancora con la stessa cadenza.
  if new.price_cents <> old.price_cents then
   if new.every_months = old.every_months then new.old_price_cents := old.price_cents; new.price_changed_on := (now() at time zone 'Europe/Rome')::date;
   else new.old_price_cents := null; new.price_changed_on := null; end if;
  end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('home_subscriptions:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_subscriptions x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 200 then raise exception 'Ci sono già 200 abbonamenti: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v107_subscription_guard() from public, anon, authenticated;
drop trigger if exists v107_subscription_guard on public.home_subscriptions;
create trigger v107_subscription_guard before insert or update on public.home_subscriptions for each row execute function private.v107_subscription_guard();
drop trigger if exists v83_to_bin on public.home_subscriptions;
create trigger v83_to_bin before delete on public.home_subscriptions for each row execute function private.v83_to_bin();
alter table public.home_subscriptions enable row level security;
drop policy if exists v107_read on public.home_subscriptions;
drop policy if exists v107_insert on public.home_subscriptions;
drop policy if exists v107_update on public.home_subscriptions;
drop policy if exists v107_delete on public.home_subscriptions;
create policy v107_read on public.home_subscriptions for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v107_insert on public.home_subscriptions for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v107_update on public.home_subscriptions for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v107_delete on public.home_subscriptions for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_subscriptions from anon, authenticated;
grant select, insert, delete on public.home_subscriptions to authenticated;
grant update (name, category, price_cents, every_months, renews_on, trial_until, notice_days, remind_days, usage, who, payment, link, cancelled_on, notes) on public.home_subscriptions to authenticated;
grant select, insert, update, delete on public.home_subscriptions to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_subscriptions boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription'));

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
  'home_subscriptions'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
