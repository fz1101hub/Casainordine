-- Casa in Ordine: acquisti, pacchi e resi (scelta dell'utente del 26 dicembre 2026, giro 15).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v98_lavori_programmati.sql. Rieseguibile.
--
-- - home_purchases: che cosa si è comprato, quando deve arrivare e quando è arrivato, fino a quando si può rendere,
--   che cosa si è reso (o annullato prima della consegna) e il rimborso che si aspetta. kept_on: si tiene, il reso
--   non interessa più. Lo stato non si salva: si ricava dalle date (lib/purchases.mjs);
-- - user_alert_preferences.push_purchases e il tipo di avviso 'purchase' (tre giorni e il giorno prima della fine del
--   reso; pacco o rimborso in ritardo).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 1000 per spazio.
begin;

create table if not exists public.home_purchases (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 2 and 120),
 shop text not null default '' check (char_length(shop) <= 80),
 amount_cents integer check (amount_cents between 1 and 100000000),
 online boolean not null default true,
 bought_on date not null,
 tracking text not null default '' check (char_length(tracking) <= 300),
 arrives_on date,
 arrived_on date,
 return_by date,
 returned_on date,
 refund_cents integer check (refund_cents between 1 and 100000000),
 refund_by date,
 refunded_on date,
 kept_on date,
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (arrived_on is null or arrived_on >= bought_on),
 check (returned_on is null or returned_on >= bought_on),
 check (refunded_on is null or returned_on is not null),
 check (returned_on is not null or (refund_cents is null and refund_by is null)),
 check (kept_on is null or (arrived_on is not null and returned_on is null))
);
create index if not exists idx_home_purchases_home on public.home_purchases(home_id) where home_id is not null;
create index if not exists idx_home_purchases_user on public.home_purchases(user_id);
create index if not exists idx_home_purchases_open on public.home_purchases(bought_on) where refunded_on is null and kept_on is null;
comment on table public.home_purchases is 'Acquisti: pacchi in arrivo, termini per il reso e rimborsi in attesa.';

create or replace function private.v99_purchase_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_purchases:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_purchases p where case when new.home_id is null then p.home_id is null and p.user_id = new.user_id else p.home_id = new.home_id end;
 if n >= 1000 then raise exception 'Ci sono già 1000 acquisti: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v99_purchase_guard() from public, anon, authenticated;
drop trigger if exists v99_purchase_guard on public.home_purchases;
create trigger v99_purchase_guard before insert or update on public.home_purchases for each row execute function private.v99_purchase_guard();
drop trigger if exists v83_to_bin on public.home_purchases;
create trigger v83_to_bin before delete on public.home_purchases for each row execute function private.v83_to_bin();

alter table public.home_purchases enable row level security;
drop policy if exists v99_read on public.home_purchases;
drop policy if exists v99_insert on public.home_purchases;
drop policy if exists v99_update on public.home_purchases;
drop policy if exists v99_delete on public.home_purchases;
create policy v99_read on public.home_purchases for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v99_insert on public.home_purchases for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v99_update on public.home_purchases for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v99_delete on public.home_purchases for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_purchases from anon, authenticated;
grant select, insert, delete on public.home_purchases to authenticated;
grant update (title, shop, amount_cents, online, bought_on, tracking, arrives_on, arrived_on, return_by, returned_on, refund_cents, refund_by, refunded_on, kept_on, remind, notes) on public.home_purchases to authenticated;
grant select, insert, update, delete on public.home_purchases to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_purchases boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase'));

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
  'home_guides','home_guide_items','home_events','home_notes','home_cards','home_card_uses','home_purchases'));

-- Come nella v97, con gli acquisti.
create or replace function private.v94_bin_rules(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_events' then $j${}$j$::jsonb
  when 'home_notes' then $j${"children":[{"table":"home_note_reads","key":"note_id","as":"reads","person":"user_id"}]}$j$::jsonb
  when 'home_cards' then $j${"children":[{"table":"home_card_uses","key":"card_id","as":"uses"}]}$j$::jsonb
  when 'home_card_uses' then $j${"parent":{"table":"home_cards","key":"card_id","missing":"La carta di questo movimento non c'è più: ripristina prima la carta"}}$j$::jsonb
  when 'bills' then $j${"children":[{"table":"payment_receipts","key":"bill_id","as":"receipts"},{"table":"bill_security_reviews","key":"bill_id","as":"reviews"}],"links":[{"table":"home_documents","column":"bill_id","as":"document_links"},{"table":"pagopa_notices","column":"bill_id","as":"notice_links"},{"table":"home_refund_expectations","column":"bill_id","as":"refund_links"},{"table":"home_vehicle_deadlines","column":"bill_id","as":"deadline_links"},{"table":"mail_payment_evidence","column":"bill_id","as":"mail_links"}]}$j$::jsonb
  when 'home_purchases' then $j${}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
