-- Casa in Ordine: figli con due case, accordi e soldi (scelta dell'utente del 28 dicembre 2026, giro 20).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v123_feste_valigia.sql. Rieseguibile.
--
-- home_custody_requests: le proposte di cambio (certe notti in una casa, con altre in cambio) e la risposta.
-- home_custody_log: il quaderno fra le due case (salute, scuola…); shared: lo vede anche l'altro genitore.
-- home_custody_support: l'assegno di mantenimento, una riga per ogni importo (dal mese starts_on); revalued: la percentuale
-- con cui è stato rivalutato. home_custody_payments: i versamenti, per mese. Alle spese si aggiungono quelle da concordare
-- (planned, agreed) e quando è stato mandato il conto (sent_on). Al calendario, in quanti giorni si risponde e si rimborsa.
-- I conti sono in lib/custody-deals.mjs. Accesso come il calendario. Limiti: 500 proposte, 3000 note, 60 importi, 1000 versamenti.
begin;

alter table public.home_custody add column if not exists reply_days smallint not null default 10 check (reply_days between 1 and 90);
alter table public.home_custody add column if not exists refund_days smallint not null default 15 check (refund_days between 1 and 180);
grant update (reply_days, refund_days) on public.home_custody to authenticated;

alter table public.home_custody_costs add column if not exists planned boolean not null default false;
alter table public.home_custody_costs add column if not exists agreed text not null default '' check (agreed in ('','asked','yes','no'));
alter table public.home_custody_costs add column if not exists asked_on date;
alter table public.home_custody_costs add column if not exists answer text not null default '' check (char_length(answer) <= 300);
alter table public.home_custody_costs add column if not exists sent_on date;
grant update (planned, agreed, asked_on, answer, sent_on) on public.home_custody_costs to authenticated;

create table if not exists public.home_custody_requests (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 asked_by text not null check (asked_by in ('a','b')),
 from_on date not null check (from_on >= date '2000-01-01'),
 to_on date not null,
 place text not null check (place in ('a','b')),
 back_from date,
 back_to date,
 message text not null default '' check (char_length(message) <= 300),
 state text not null default 'open' check (state in ('open','yes','no','gone')),
 answer text not null default '' check (char_length(answer) <= 300),
 answered_on date,
 created_at timestamptz not null default now(),
 constraint home_custody_requests_days check (to_on >= from_on and to_on - from_on < 60 and (back_from is null) = (back_to is null) and (back_from is null or (back_to >= back_from and back_to - back_from < 60)))
);
create index if not exists idx_home_custody_requests_custody_id on public.home_custody_requests(custody_id, from_on);
create index if not exists idx_home_custody_requests_created_by on public.home_custody_requests(created_by);
comment on table public.home_custody_requests is 'Figli con due case: proposte di cambio e risposte.';

create table if not exists public.home_custody_log (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 author text not null check (author in ('a','b')),
 on_date date not null check (on_date >= date '2000-01-01'),
 kind text not null default 'other' check (kind in ('health','school','food','sleep','mood','other')),
 body text not null check (char_length(btrim(body)) between 1 and 1000),
 shared boolean not null default true,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_custody_log_custody_id on public.home_custody_log(custody_id, on_date);
create index if not exists idx_home_custody_log_created_by on public.home_custody_log(created_by);
comment on table public.home_custody_log is 'Figli con due case: il quaderno fra le due case.';

create table if not exists public.home_custody_support (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 payer text not null check (payer in ('a','b')),
 amount_cents integer not null check (amount_cents between 1 and 100000000),
 due_day smallint not null default 5 check (due_day between 1 and 31),
 starts_on date not null check (starts_on >= date '2000-01-01'),
 ends_on date,
 revalued numeric(5,2) check (revalued between -50 and 100),
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now(),
 check (ends_on is null or ends_on >= starts_on),
 unique (custody_id, starts_on)
);
create index if not exists idx_home_custody_support_created_by on public.home_custody_support(created_by);
comment on table public.home_custody_support is 'Figli con due case: l''assegno di mantenimento, una riga per importo.';

create table if not exists public.home_custody_payments (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 month date not null check (month >= date '2000-01-01' and extract(day from month) = 1),
 paid_on date not null check (paid_on >= date '2000-01-01'),
 amount_cents integer not null check (amount_cents between 1 and 100000000),
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_custody_payments_custody_id on public.home_custody_payments(custody_id, month);
create index if not exists idx_home_custody_payments_created_by on public.home_custody_payments(created_by);
comment on table public.home_custody_payments is 'Figli con due case: i versamenti del mantenimento.';

create or replace function private.v124_request_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_requests x where x.custody_id = new.custody_id;
 if n >= 500 then raise exception 'Ci sono già 500 proposte: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v124_request_guard() from public, anon, authenticated;
drop trigger if exists v124_request_guard on public.home_custody_requests;
create trigger v124_request_guard before insert on public.home_custody_requests for each row execute function private.v124_request_guard();

create or replace function private.v124_log_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_log x where x.custody_id = new.custody_id;
 if n >= 3000 then raise exception 'Ci sono già 3000 note: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v124_log_guard() from public, anon, authenticated;
drop trigger if exists v124_log_guard on public.home_custody_log;
create trigger v124_log_guard before insert on public.home_custody_log for each row execute function private.v124_log_guard();

create or replace function private.v124_support_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_support x where x.custody_id = new.custody_id;
 if n >= 60 then raise exception 'Ci sono già 60 importi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v124_support_guard() from public, anon, authenticated;
drop trigger if exists v124_support_guard on public.home_custody_support;
create trigger v124_support_guard before insert on public.home_custody_support for each row execute function private.v124_support_guard();

create or replace function private.v124_payment_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_custody p where p.id = new.custody_id for no key update;
 select count(*) into n from public.home_custody_payments x where x.custody_id = new.custody_id;
 if n >= 1000 then raise exception 'Ci sono già 1000 versamenti: elimina quelli vecchi.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v124_payment_guard() from public, anon, authenticated;
drop trigger if exists v124_payment_guard on public.home_custody_payments;
create trigger v124_payment_guard before insert on public.home_custody_payments for each row execute function private.v124_payment_guard();

drop trigger if exists v83_to_bin on public.home_custody_requests;
create trigger v83_to_bin before delete on public.home_custody_requests for each row execute function private.v83_to_bin();
alter table public.home_custody_requests enable row level security;
drop policy if exists v124_read on public.home_custody_requests;
drop policy if exists v124_insert on public.home_custody_requests;
drop policy if exists v124_update on public.home_custody_requests;
drop policy if exists v124_delete on public.home_custody_requests;
create policy v124_read on public.home_custody_requests for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v124_insert on public.home_custody_requests for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v124_update on public.home_custody_requests for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v124_delete on public.home_custody_requests for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_requests from anon, authenticated;
grant select, insert, delete on public.home_custody_requests to authenticated;
grant update (asked_by, from_on, to_on, place, back_from, back_to, message, state, answer, answered_on) on public.home_custody_requests to authenticated;
grant select, insert, update, delete on public.home_custody_requests to service_role;
drop trigger if exists v83_to_bin on public.home_custody_log;
create trigger v83_to_bin before delete on public.home_custody_log for each row execute function private.v83_to_bin();
alter table public.home_custody_log enable row level security;
drop policy if exists v124_read on public.home_custody_log;
drop policy if exists v124_insert on public.home_custody_log;
drop policy if exists v124_update on public.home_custody_log;
drop policy if exists v124_delete on public.home_custody_log;
create policy v124_read on public.home_custody_log for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v124_insert on public.home_custody_log for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v124_update on public.home_custody_log for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v124_delete on public.home_custody_log for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_log from anon, authenticated;
grant select, insert, delete on public.home_custody_log to authenticated;
grant update (on_date, kind, body, shared) on public.home_custody_log to authenticated;
grant select, insert, update, delete on public.home_custody_log to service_role;
drop trigger if exists v83_to_bin on public.home_custody_support;
create trigger v83_to_bin before delete on public.home_custody_support for each row execute function private.v83_to_bin();
alter table public.home_custody_support enable row level security;
drop policy if exists v124_read on public.home_custody_support;
drop policy if exists v124_insert on public.home_custody_support;
drop policy if exists v124_update on public.home_custody_support;
drop policy if exists v124_delete on public.home_custody_support;
create policy v124_read on public.home_custody_support for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v124_insert on public.home_custody_support for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v124_update on public.home_custody_support for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v124_delete on public.home_custody_support for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_support from anon, authenticated;
grant select, insert, delete on public.home_custody_support to authenticated;
grant update (payer, amount_cents, due_day, starts_on, ends_on, revalued, note) on public.home_custody_support to authenticated;
grant select, insert, update, delete on public.home_custody_support to service_role;
drop trigger if exists v83_to_bin on public.home_custody_payments;
create trigger v83_to_bin before delete on public.home_custody_payments for each row execute function private.v83_to_bin();
alter table public.home_custody_payments enable row level security;
drop policy if exists v124_read on public.home_custody_payments;
drop policy if exists v124_insert on public.home_custody_payments;
drop policy if exists v124_update on public.home_custody_payments;
drop policy if exists v124_delete on public.home_custody_payments;
create policy v124_read on public.home_custody_payments for select to authenticated using (private.v119_custody_access(custody_id, false));
create policy v124_insert on public.home_custody_payments for insert to authenticated with check (created_by = (select auth.uid()) and private.v119_custody_access(custody_id, true));
create policy v124_update on public.home_custody_payments for update to authenticated using (private.v119_custody_access(custody_id, true)) with check (private.v119_custody_access(custody_id, true));
create policy v124_delete on public.home_custody_payments for delete to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_payments from anon, authenticated;
grant select, insert, delete on public.home_custody_payments to authenticated;
grant update (month, paid_on, amount_cents, note) on public.home_custody_payments to authenticated;
grant select, insert, update, delete on public.home_custody_payments to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_custody boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure','subscription','heating','policy','fine','custody'));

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
  'home_accounts','home_account_values',
  'home_care_people','home_care_slots','home_care_items','home_care_notes',
  'home_custody','home_custody_days','home_custody_costs',
  'home_materials',
  'home_wishes',
  'home_shift_types','home_shift_leaves','home_shift_swaps',
  'home_custody_periods','home_custody_items',
  'home_custody_requests','home_custody_log','home_custody_support','home_custody_payments'));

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
  when 'home_shifts' then $j${"children":[{"table":"home_shift_days","key":"shift_id","as":"days"},{"table":"home_shift_types","key":"shift_id","as":"types"},{"table":"home_shift_leaves","key":"shift_id","as":"leaves"},{"table":"home_shift_swaps","key":"shift_id","as":"swaps"}]}$j$::jsonb
  when 'home_shift_days' then $j${"parent":{"table":"home_shifts","key":"shift_id","missing":"I turni di questo giorno non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_sizes' then $j${}$j$::jsonb
  when 'home_spaces' then $j${}$j$::jsonb
  when 'home_handover_notes' then $j${}$j$::jsonb
  when 'home_fines' then $j${}$j$::jsonb
  when 'home_accounts' then $j${"children": [{"table": "home_account_values", "key": "account_id", "as": "values"}]}$j$::jsonb
  when 'home_account_values' then $j${"parent": {"table": "home_accounts", "key": "account_id", "missing": "Il conto di questo valore non c'è più: ripristina prima il conto"}}$j$::jsonb
  when 'home_care_people' then $j${"children": [{"table": "home_care_slots", "key": "care_id", "as": "slots"}, {"table": "home_care_items", "key": "care_id", "as": "items"}, {"table": "home_care_notes", "key": "care_id", "as": "visits"}]}$j$::jsonb
  when 'home_care_slots' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"},"links":[{"table":"home_care_notes","column":"care_slot_id","as":"visit_links"}]}$j$::jsonb
  when 'home_care_items' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_care_notes' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_custody' then $j${"children": [{"table": "home_custody_days", "key": "custody_id", "as": "days"}, {"table": "home_custody_costs", "key": "custody_id", "as": "costs"}, {"table": "home_custody_periods", "key": "custody_id", "as": "periods"}, {"table": "home_custody_items", "key": "custody_id", "as": "items"}, {"table": "home_custody_requests", "key": "custody_id", "as": "requests"}, {"table": "home_custody_log", "key": "custody_id", "as": "log"}, {"table": "home_custody_support", "key": "custody_id", "as": "support"}, {"table": "home_custody_payments", "key": "custody_id", "as": "payments"}]}$j$::jsonb
  when 'home_custody_days' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_costs' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_materials' then $j${}$j$::jsonb
  when 'home_wishes' then $j${"children": [{"table": "home_wish_votes", "key": "wish_id", "as": "votes"}]}$j$::jsonb
  when 'home_shift_types' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_leaves' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_shift_swaps' then $j${"parent": {"table": "home_shifts", "key": "shift_id", "missing": "I turni di questa voce non ci sono più: ripristina prima i turni"}}$j$::jsonb
  when 'home_custody_periods' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_items' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_requests' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_log' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_support' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_payments' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
