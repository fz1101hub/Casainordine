-- Casa in Ordine: prestiti e chiavi (scelta dell'utente del 24 dicembre 2026, giro 12).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v89_paghetta.sql. Rieseguibile.
--
-- - home_loans: che cosa si è prestato (kind 'lent') o preso in prestito ('borrowed'), a chi o da chi, da
--   quando, e il giorno in cui deve tornare; le copie delle chiavi in giro ('key'), con quante e chi le ha.
--   returned_on dice quando è tornato: la voce resta tra quelle chiuse;
-- - niente codici né nascondigli: per quelli ci sono le schede SOS protette da una frase;
-- - user_alert_preferences.push_loans e il tipo di avviso 'loan' (il giorno previsto, il giorno prima per
--   quello da restituire, poi una volta a settimana per un mese).
-- Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono. Limite: 300 per spazio.
begin;

create table if not exists public.home_loans (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null default 'lent' check (kind in ('lent','borrowed','key')),
 title text not null check (char_length(btrim(title)) between 2 and 120),
 person text not null check (char_length(btrim(person)) between 1 and 80),
 contact text not null default '' check (char_length(contact) <= 80),
 copies smallint not null default 1 check (copies between 1 and 20 and (kind = 'key' or copies = 1)),
 since_on date,
 due_on date,
 remind boolean not null default true,
 returned_on date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (due_on is null or since_on is null or due_on >= since_on),
 check (returned_on is null or since_on is null or returned_on >= since_on)
);
create index if not exists idx_home_loans_home on public.home_loans(home_id) where home_id is not null;
create index if not exists idx_home_loans_user on public.home_loans(user_id);
create index if not exists idx_home_loans_due on public.home_loans(due_on) where returned_on is null and remind and due_on is not null;
comment on table public.home_loans is 'Prestiti e chiavi: che cosa è fuori casa, chi ce l''ha e quando deve tornare.';

create or replace function private.v90_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v90_touch() from public, anon, authenticated;
drop trigger if exists v90_touch on public.home_loans;
create trigger v90_touch before update on public.home_loans for each row execute function private.v90_touch();

create or replace function private.v90_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('v90_loans:' || coalesce(new.home_id, new.user_id)::text, 0));
 if (select count(*) from public.home_loans l where case when new.home_id is null then l.home_id is null and l.user_id = new.user_id else l.home_id = new.home_id end) >= 300 then
  raise exception 'Ci sono già 300 voci tra prestiti e chiavi: elimina quelle chiuse che non servono più.' using errcode = 'P0001';
 end if;
 return new;
end $$;
revoke all on function private.v90_limit() from public, anon, authenticated;
drop trigger if exists v90_limit on public.home_loans;
create trigger v90_limit before insert on public.home_loans for each row execute function private.v90_limit();

alter table public.home_loans enable row level security;
drop policy if exists v90_read on public.home_loans;
drop policy if exists v90_insert on public.home_loans;
drop policy if exists v90_update on public.home_loans;
drop policy if exists v90_delete on public.home_loans;
create policy v90_read on public.home_loans for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v90_insert on public.home_loans for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v90_update on public.home_loans for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v90_delete on public.home_loans for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_loans from anon, authenticated;
grant select, insert, delete on public.home_loans to authenticated;
grant update (kind, title, person, contact, copies, since_on, due_on, remind, returned_on, notes) on public.home_loans to authenticated;
grant select, insert, update, delete on public.home_loans to service_role;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_loans boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan'));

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
  'home_allowances','home_allowance_goals','home_allowance_entries','home_loans'));

-- Come nella v89, con i prestiti e le chiavi.
create or replace function private.v88_bin_config(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_waste_rules' then $j${"children":[{"table":"home_waste_days","key":"rule_id","as":"days"}]}$j$::jsonb
  when 'home_waste_days' then $j${"parent":{"table":"home_waste_rules","key":"rule_id","missing":"Il ritiro di questo giorno speciale non c'è più: ripristina prima il ritiro"}}$j$::jsonb
  when 'home_chores' then $j${"children":[{"table":"home_chore_log","key":"chore_id","as":"log"}]}$j$::jsonb
  when 'home_workers' then $j${"children":[{"table":"home_worker_entries","key":"worker_id","as":"entries"}]}$j$::jsonb
  when 'home_worker_entries' then $j${"parent":{"table":"home_workers","key":"worker_id","missing":"Il collaboratore di questa voce non c'è più: ripristina prima il collaboratore"}}$j$::jsonb
  when 'home_meals' then $j${}$j$::jsonb
  when 'home_occasions' then $j${"children":[{"table":"home_gifts","key":"occasion_id","as":"gifts"},{"table":"home_gift_budgets","key":"occasion_id","as":"budgets"}]}$j$::jsonb
  when 'home_gifts' then $j${"parent":{"table":"home_occasions","key":"occasion_id","missing":"La ricorrenza di questa idea regalo non c'è più: ripristina prima la ricorrenza"}}$j$::jsonb
  when 'home_condos' then $j${"children":[{"table":"home_condo_meetings","key":"condo_id","as":"meetings"},{"table":"home_condo_decisions","key":"condo_id","as":"decisions"}]}$j$::jsonb
  when 'home_condo_meetings' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"},"links":[{"table":"home_condo_decisions","column":"meeting_id","as":"decision_links"}]}$j$::jsonb
  when 'home_condo_decisions' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"}}$j$::jsonb
  when 'health_people' then $j${"children":[{"table":"health_therapies","key":"person_id","as":"therapies","children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]},{"table":"health_appointments","key":"person_id","as":"appointments","children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}]},{"table":"health_expenses","key":"person_id","as":"expenses","children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}]}$j$::jsonb
  when 'health_therapies' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa terapia non c'è più: ripristina prima la persona"},"children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]}$j$::jsonb
  when 'health_appointments' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa visita non c'è più: ripristina prima la persona"},"children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}],"links":[{"table":"health_expenses","column":"appointment_id","as":"expense_links"}]}$j$::jsonb
  when 'health_expenses' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa spesa non c'è più: ripristina prima la persona"},"children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}$j$::jsonb
  when 'home_pets' then $j${"children":[{"table":"home_pet_tasks","key":"pet_id","as":"tasks"},{"table":"home_pet_log","key":"pet_id","as":"log"}]}$j$::jsonb
  when 'home_pet_tasks' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"},"links":[{"table":"home_pet_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_pet_log' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"}}$j$::jsonb
  when 'home_garden_plants' then $j${"children":[{"table":"home_garden_tasks","key":"plant_id","as":"tasks"},{"table":"home_garden_log","key":"plant_id","as":"log"},{"table":"home_garden_photos","key":"plant_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_garden_tasks' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_garden_log' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_photos","column":"log_id","as":"photo_links"}]}$j$::jsonb
  when 'payment_plans' then $j${"children":[{"table":"payment_installments","key":"plan_id","as":"installments"}],"links":[{"table":"home_condo_decisions","column":"plan_id","as":"condo_links"}]}$j$::jsonb
  when 'payment_installments' then $j${"parent":{"table":"payment_plans","key":"plan_id","missing":"L'impegno di questa rata non c'è più: ripristina prima l'impegno"}}$j$::jsonb
  when 'family_documents' then $j${}$j$::jsonb
  when 'home_projects' then $j${"children":[{"table":"home_project_phases","key":"project_id","as":"phases"},{"table":"home_project_quotes","key":"project_id","as":"quotes"},{"table":"home_project_expenses","key":"project_id","as":"expenses"},{"table":"home_project_photos","key":"project_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_project_phases' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_project_quotes' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"},"links":[{"table":"home_project_expenses","column":"quote_id","as":"expense_links"}]}$j$::jsonb
  when 'home_project_expenses' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_professionals' then $j${"links":[{"table":"home_project_quotes","column":"professional_id","as":"quote_links"},{"table":"maintenance_events","column":"professional_id","as":"event_links"}]}$j$::jsonb
  when 'home_stock_items' then $j${"links":[{"table":"health_therapies","column":"stock_item_id","as":"therapy_links"},{"table":"home_pets","column":"food_stock_item_id","as":"pet_links"},{"table":"home_pet_tasks","column":"stock_item_id","as":"pet_task_links"},{"table":"home_garden_tasks","column":"stock_item_id","as":"garden_task_links"}]}$j$::jsonb
  when 'home_automations' then $j${}$j$::jsonb
  when 'home_tax_items' then $j${}$j$::jsonb
  when 'home_vacation_plans' then $j${}$j$::jsonb
  when 'home_move_plans' then $j${"children":[{"table":"home_move_steps","key":"plan_id","as":"steps"}]}$j$::jsonb
  when 'utilities' then $j${"links":[{"table":"bills","column":"utility_id","as":"bill_links"},{"table":"home_vehicle_deadlines","column":"utility_id","as":"deadline_links"}]}$j$::jsonb
  when 'home_allowances' then $j${"children":[{"table":"home_allowance_goals","key":"allowance_id","as":"goals","children":[{"table":"home_allowance_entries","key":"goal_id","as":"entries"}]},{"table":"home_allowance_entries","key":"allowance_id","as":"entries"}]}$j$::jsonb
  when 'home_allowance_goals' then $j${"parent":{"table":"home_allowances","key":"allowance_id","missing":"La paghetta di questo obiettivo non c'è più: ripristina prima la paghetta"},"children":[{"table":"home_allowance_entries","key":"goal_id","as":"entries"}]}$j$::jsonb
  when 'home_allowance_entries' then $j${"parent":{"table":"home_allowances","key":"allowance_id","missing":"La paghetta di questo movimento non c'è più: ripristina prima la paghetta"}}$j$::jsonb
  when 'home_loans' then $j${}$j$::jsonb
 end
$$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;
drop trigger if exists v83_to_bin on public.home_loans;
create trigger v83_to_bin before delete on public.home_loans for each row execute function private.v83_to_bin();

commit;
