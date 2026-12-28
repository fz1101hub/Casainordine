-- Casa in Ordine: da vedere e da fare (scelta dell'utente del 28 dicembre 2026, giro 19).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v120_ricambi.sql. Rieseguibile.
--
-- home_wishes: un film, un libro, un ristorante o una gita da provare; done_on: il giorno in cui si è fatto.
-- home_wish_votes: il voto di ognuno, uno solo per persona: wants (1 lo vuole, -1 no) prima, le stelle e due parole dopo.
-- Ognuno scrive solo il proprio voto, anche chi in casa può solo leggere. Le voci le scrivono proprietario ed editor, come il
-- resto. Limite: 500 per spazio.
begin;

create table if not exists public.home_wishes (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 kind text not null default 'other' check (kind in ('film','series','book','restaurant','trip','show','game','other')),
 place text not null default '' check (char_length(place) <= 120),
 link text not null default '' check (char_length(link) <= 500 and (link = '' or link ~* '^https?://')),
 notes text not null default '' check (char_length(notes) <= 300),
 done_on date check (done_on >= date '2000-01-01'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_wishes_home on public.home_wishes(home_id) where home_id is not null;
create index if not exists idx_home_wishes_user on public.home_wishes(user_id);
comment on table public.home_wishes is 'Da vedere e da fare: film, libri, ristoranti, gite.';

create table if not exists public.home_wish_votes (
 id uuid primary key default gen_random_uuid(),
 wish_id uuid not null references public.home_wishes(id) on delete cascade,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 wants smallint check (wants in (-1,1)),
 stars smallint check (stars between 1 and 5),
 comment text not null default '' check (char_length(comment) <= 160),
 created_at timestamptz not null default now(),
 unique (wish_id, user_id)
);
create index if not exists idx_home_wish_votes_user on public.home_wish_votes(user_id);
comment on table public.home_wish_votes is 'Da vedere e da fare: il voto di ognuno.';

create or replace function private.v121_wish_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_wishes:' || coalesce(new.home_id, new.user_id)::text, 0));
 select count(*) into n from public.home_wishes x where case when new.home_id is null then x.home_id is null and x.user_id = new.user_id else x.home_id = new.home_id end;
 if n >= 500 then raise exception 'Ci sono già 500 idee: elimina quelle vecchie.' using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v121_wish_guard() from public, anon, authenticated;
drop trigger if exists v121_wish_guard on public.home_wishes;
create trigger v121_wish_guard before insert or update on public.home_wishes for each row execute function private.v121_wish_guard();

create or replace function private.v121_wish_access(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_wishes w where w.id = target and private.v19_can_read(w.user_id, w.home_id))
$$;
revoke all on function private.v121_wish_access(uuid) from public, anon;
grant execute on function private.v121_wish_access(uuid) to authenticated, service_role;

drop trigger if exists v83_to_bin on public.home_wishes;
create trigger v83_to_bin before delete on public.home_wishes for each row execute function private.v83_to_bin();
alter table public.home_wishes enable row level security;
drop policy if exists v121_read on public.home_wishes;
drop policy if exists v121_insert on public.home_wishes;
drop policy if exists v121_update on public.home_wishes;
drop policy if exists v121_delete on public.home_wishes;
create policy v121_read on public.home_wishes for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v121_insert on public.home_wishes for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v121_update on public.home_wishes for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v121_delete on public.home_wishes for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_wishes from anon, authenticated;
grant select, insert, delete on public.home_wishes to authenticated;
grant update (title, kind, place, link, notes, done_on) on public.home_wishes to authenticated;
grant select, insert, update, delete on public.home_wishes to service_role;
alter table public.home_wish_votes enable row level security;
drop policy if exists v121_read on public.home_wish_votes;
drop policy if exists v121_insert on public.home_wish_votes;
drop policy if exists v121_update on public.home_wish_votes;
drop policy if exists v121_delete on public.home_wish_votes;
create policy v121_read on public.home_wish_votes for select to authenticated using (private.v121_wish_access(wish_id));
create policy v121_insert on public.home_wish_votes for insert to authenticated with check (user_id = (select auth.uid()) and private.v121_wish_access(wish_id));
create policy v121_update on public.home_wish_votes for update to authenticated using (user_id = (select auth.uid()) and private.v121_wish_access(wish_id)) with check (user_id = (select auth.uid()) and private.v121_wish_access(wish_id));
create policy v121_delete on public.home_wish_votes for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.home_wish_votes from anon, authenticated;
grant select, insert, delete on public.home_wish_votes to authenticated;
grant update (wants, stars, comment) on public.home_wish_votes to authenticated;
grant select, insert, update, delete on public.home_wish_votes to service_role;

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
  'home_wishes'));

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
  when 'home_care_people' then $j${"children": [{"table": "home_care_slots", "key": "care_id", "as": "slots"}, {"table": "home_care_items", "key": "care_id", "as": "items"}, {"table": "home_care_notes", "key": "care_id", "as": "visits"}]}$j$::jsonb
  when 'home_care_slots' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"},"links":[{"table":"home_care_notes","column":"care_slot_id","as":"visit_links"}]}$j$::jsonb
  when 'home_care_items' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_care_notes' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_custody' then $j${"children": [{"table": "home_custody_days", "key": "custody_id", "as": "days"}, {"table": "home_custody_costs", "key": "custody_id", "as": "costs"}]}$j$::jsonb
  when 'home_custody_days' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_custody_costs' then $j${"parent": {"table": "home_custody", "key": "custody_id", "missing": "Il calendario di questa voce non c'è più: ripristina prima il calendario"}}$j$::jsonb
  when 'home_materials' then $j${}$j$::jsonb
  when 'home_wishes' then $j${"children": [{"table": "home_wish_votes", "key": "wish_id", "as": "votes"}]}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
