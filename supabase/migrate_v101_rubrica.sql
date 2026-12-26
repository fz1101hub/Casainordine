-- Casa in Ordine: rubrica di famiglia (scelta dell'utente del 26 dicembre 2026, giro 16).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v100_viaggi_valigie.sql. Rieseguibile.
--
-- home_contacts: pediatra, maestre, nonni, vicini: numeri, email, indirizzo e orari per tutta la casa. I professionisti e gli
-- amministratori di condominio restano nelle loro sezioni, e la rubrica li mostra (app/Contacts.jsx).
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono. Limite: 500 per spazio.
begin;

create table if not exists public.home_contacts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 role text not null default '' check (char_length(role) <= 60),
 category text not null default 'family' check (category in ('family','health','school','neighbors','services','other')),
 phone text not null default '' check (char_length(phone) <= 40),
 phone2 text not null default '' check (char_length(phone2) <= 40),
 email text not null default '' check (char_length(email) <= 160),
 address text not null default '' check (char_length(address) <= 200),
 hours text not null default '' check (char_length(hours) <= 160),
 notes text not null default '' check (char_length(notes) <= 500),
 favorite boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (btrim(phone) <> '' or btrim(phone2) <> '' or btrim(email) <> '' or btrim(address) <> '')
);
create index if not exists idx_home_contacts_home on public.home_contacts(home_id) where home_id is not null;
create index if not exists idx_home_contacts_user on public.home_contacts(user_id);
comment on table public.home_contacts is 'Rubrica di famiglia: numeri utili per tutta la casa.';

create or replace function private.v101_contact_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_contacts:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_contacts x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 500 then raise exception 'Ci sono già 500 contatti: elimina quelli che non servono più.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v101_contact_guard() from public, anon, authenticated;
drop trigger if exists v101_contact_guard on public.home_contacts;
create trigger v101_contact_guard before insert or update on public.home_contacts for each row execute function private.v101_contact_guard();
drop trigger if exists v83_to_bin on public.home_contacts;
create trigger v83_to_bin before delete on public.home_contacts for each row execute function private.v83_to_bin();
alter table public.home_contacts enable row level security;
drop policy if exists v101_read on public.home_contacts;
drop policy if exists v101_insert on public.home_contacts;
drop policy if exists v101_update on public.home_contacts;
drop policy if exists v101_delete on public.home_contacts;
create policy v101_read on public.home_contacts for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v101_insert on public.home_contacts for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v101_update on public.home_contacts for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v101_delete on public.home_contacts for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_contacts from anon, authenticated;
grant select, insert, delete on public.home_contacts to authenticated;
grant update (name, role, category, phone, phone2, email, address, hours, notes, favorite) on public.home_contacts to authenticated;
grant select, insert, update, delete on public.home_contacts to service_role;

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
  'home_contacts'));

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
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
