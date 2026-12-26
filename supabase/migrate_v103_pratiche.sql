-- Casa in Ordine: pratiche e documenti (scelta dell'utente del 26 dicembre 2026, giro 16).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v102_carburante.sql. Rieseguibile.
--
-- - home_procedures: ISEE, passaporto, cambio di residenza e le altre: per chi, presso quale ufficio, entro quando, a che
--   punto è (da preparare, consegnata, conclusa), l'appuntamento e il numero della pratica;
-- - home_procedure_docs: i documenti da raccogliere, con quelli che ci sono già. Gli elenchi pronti sono testi dell'app;
-- - user_alert_preferences.push_procedures e il tipo di avviso 'procedure' (una settimana e il giorno prima della scadenza,
--   il giorno prima dell'appuntamento).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono; i documenti seguono la loro
-- pratica. Limiti: 300 pratiche per spazio, 60 documenti per pratica.
begin;

create table if not exists public.home_procedures (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null default 'other' check (kind in ('isee','passport','id_card','residence','driving_license','other')),
 title text not null check (char_length(btrim(title)) between 2 and 120),
 who text not null default '' check (char_length(who) <= 60),
 office text not null default '' check (char_length(office) <= 160),
 status text not null default 'todo' check (status in ('todo','waiting','done')),
 due_on date,
 appointment_on date,
 appointment_time time,
 reference text not null default '' check (char_length(reference) <= 80),
 done_on date,
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (appointment_time is null or appointment_on is not null),
 check ((status = 'done') = (done_on is not null))
);
create index if not exists idx_home_procedures_home on public.home_procedures(home_id) where home_id is not null;
create index if not exists idx_home_procedures_user on public.home_procedures(user_id);
create index if not exists idx_home_procedures_open on public.home_procedures(due_on, appointment_on) where status <> 'done';
comment on table public.home_procedures is 'Pratiche: per chi, presso chi, entro quando e a che punto sono.';

create table if not exists public.home_procedure_docs (
 id uuid primary key default gen_random_uuid(),
 procedure_id uuid not null references public.home_procedures(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 2 and 200),
 have boolean not null default false,
 position smallint not null default 0 check (position between 0 and 10000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_procedure_docs_procedure on public.home_procedure_docs(procedure_id, position);
create index if not exists idx_home_procedure_docs_created_by on public.home_procedure_docs(created_by);
comment on table public.home_procedure_docs is 'Pratiche: i documenti da raccogliere.';

-- ===== Controlli =====
create or replace function private.v103_procedure_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_procedures:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_procedures x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 300 then raise exception 'Ci sono già 300 pratiche: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v103_procedure_guard() from public, anon, authenticated;
drop trigger if exists v103_procedure_guard on public.home_procedures;
create trigger v103_procedure_guard before insert or update on public.home_procedures for each row execute function private.v103_procedure_guard();

create or replace function private.v103_doc_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 perform 1 from public.home_procedures p where p.id = new.procedure_id for no key update;
 select count(*) into n from public.home_procedure_docs d where d.procedure_id = new.procedure_id;
 if n >= 60 then raise exception 'Ci sono già 60 documenti per questa pratica.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v103_doc_guard() from public, anon, authenticated;
drop trigger if exists v103_doc_guard on public.home_procedure_docs;
create trigger v103_doc_guard before insert on public.home_procedure_docs for each row execute function private.v103_doc_guard();

create or replace function private.v103_procedure_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_procedures p where p.id = target
  and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
$$;
revoke all on function private.v103_procedure_access(uuid, boolean) from public, anon;
grant execute on function private.v103_procedure_access(uuid, boolean) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_procedures;
create trigger v83_to_bin before delete on public.home_procedures for each row execute function private.v83_to_bin();
alter table public.home_procedures enable row level security;
drop policy if exists v103_read on public.home_procedures;
drop policy if exists v103_insert on public.home_procedures;
drop policy if exists v103_update on public.home_procedures;
drop policy if exists v103_delete on public.home_procedures;
create policy v103_read on public.home_procedures for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v103_insert on public.home_procedures for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v103_update on public.home_procedures for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v103_delete on public.home_procedures for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_procedures from anon, authenticated;
grant select, insert, delete on public.home_procedures to authenticated;
grant update (kind, title, who, office, status, due_on, appointment_on, appointment_time, reference, done_on, remind, notes) on public.home_procedures to authenticated;
grant select, insert, update, delete on public.home_procedures to service_role;
drop trigger if exists v83_to_bin on public.home_procedure_docs;
create trigger v83_to_bin before delete on public.home_procedure_docs for each row execute function private.v83_to_bin();
alter table public.home_procedure_docs enable row level security;
drop policy if exists v103_read on public.home_procedure_docs;
drop policy if exists v103_insert on public.home_procedure_docs;
drop policy if exists v103_update on public.home_procedure_docs;
drop policy if exists v103_delete on public.home_procedure_docs;
create policy v103_read on public.home_procedure_docs for select to authenticated using (private.v103_procedure_access(procedure_id, false));
create policy v103_insert on public.home_procedure_docs for insert to authenticated with check (created_by = (select auth.uid()) and private.v103_procedure_access(procedure_id, true));
create policy v103_update on public.home_procedure_docs for update to authenticated using (private.v103_procedure_access(procedure_id, true)) with check (private.v103_procedure_access(procedure_id, true));
create policy v103_delete on public.home_procedure_docs for delete to authenticated using (private.v103_procedure_access(procedure_id, true));
revoke all on public.home_procedure_docs from anon, authenticated;
grant select, insert, delete on public.home_procedure_docs to authenticated;
grant update (title, have, position) on public.home_procedure_docs to authenticated;
grant select, insert, update, delete on public.home_procedure_docs to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_procedures boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening','purchase','trip','procedure'));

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
  'home_procedures','home_procedure_docs'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
