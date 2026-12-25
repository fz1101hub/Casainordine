-- Casa in Ordine: guida per gli ospiti (scelta dell'utente del 25 dicembre 2026, giro 13).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v92_scuola_figli.sql. Rieseguibile.
--
-- - home_guides: una guida per casa (o più d'una, per esempio quella al mare): benvenuto, indirizzo e Wi-Fi;
-- - home_guide_items: istruzioni ('info') e numeri utili ('phone'), in ordine; sitter_only sono quelle solo
--   per chi bada alla casa, e un ospite non le vede;
-- - home_guide_links: i link. Si conserva solo l'impronta del codice (sha256): il codice lo vede una volta
--   sola chi lo crea. Un link dura da 1 a 90 giorni, si può revocare, e smette di funzionare se chi l'ha
--   creato lascia la casa, perde il permesso di scrivere o elimina l'account;
-- - v93_guide_open: che cosa vede chi apre il link. La chiama solo il server (app/ospiti/[token]): dal
--   browser, senza accesso, non si legge niente.
-- Accesso come le altre voci: i membri della casa leggono la guida (password del Wi-Fi compresa), proprietario
-- ed editor la scrivono e vedono i link. Limiti: 10 guide per spazio, 80 voci e 20 link attivi per guida.
begin;

create table if not exists public.home_guides (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 welcome text not null default '' check (char_length(welcome) <= 1000),
 address text not null default '' check (char_length(address) <= 200),
 wifi_name text not null default '' check (octet_length(wifi_name) <= 32),
 wifi_password text not null default '' check (char_length(wifi_password) <= 63),
 wifi_security text not null default 'WPA' check (wifi_security in ('WPA','WEP','nopass')),
 wifi_hidden boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (wifi_security <> 'nopass' or wifi_password = '')
);
create index if not exists idx_home_guides_home on public.home_guides(home_id) where home_id is not null;
create index if not exists idx_home_guides_user on public.home_guides(user_id);
comment on table public.home_guides is 'Guida per gli ospiti: benvenuto, indirizzo e Wi-Fi.';

create table if not exists public.home_guide_items (
 id uuid primary key default gen_random_uuid(),
 guide_id uuid not null references public.home_guides(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null default 'info' check (kind in ('info','phone')),
 title text not null check (char_length(btrim(title)) between 2 and 80),
 body text not null default '' check (char_length(body) <= 2000),
 phone text not null default '' check (char_length(phone) <= 40),
 sitter_only boolean not null default false,
 position smallint not null default 0 check (position between 0 and 1000),
 created_at timestamptz not null default now(),
 check (case kind when 'phone' then char_length(btrim(phone)) >= 2 else phone = '' and char_length(btrim(body)) >= 1 end)
);
create index if not exists idx_home_guide_items_guide on public.home_guide_items(guide_id, position);
create index if not exists idx_home_guide_items_created_by on public.home_guide_items(created_by);
comment on table public.home_guide_items is 'Guida per gli ospiti: istruzioni della casa e numeri utili.';

create table if not exists public.home_guide_links (
 id uuid primary key default gen_random_uuid(),
 guide_id uuid not null references public.home_guides(id) on delete cascade,
 created_by uuid not null references auth.users(id) on delete cascade,
 label text not null default '' check (char_length(label) <= 60),
 sitter boolean not null default false,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_guide_links_guide on public.home_guide_links(guide_id);
create index if not exists idx_home_guide_links_created_by on public.home_guide_links(created_by);
comment on table public.home_guide_links is 'Guida per gli ospiti: link a scadenza (solo l''impronta del codice).';

-- ===== Controlli =====
create or replace function private.v93_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v93_touch() from public, anon, authenticated;
drop trigger if exists v93_touch on public.home_guides;
create trigger v93_touch before update on public.home_guides for each row execute function private.v93_touch();

create or replace function private.v93_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); n int;
begin
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'guide_id', j->>'home_id', j->>'user_id'), 0));
 if tg_table_name = 'home_guides' then
  select count(*) into n from public.home_guides g where case when j->>'home_id' is null then g.home_id is null and g.user_id = (j->>'user_id')::uuid else g.home_id = (j->>'home_id')::uuid end;
  if n >= 10 then raise exception 'Ci sono già 10 guide in questo spazio.' using errcode = 'P0001'; end if;
 else
  select count(*) into n from public.home_guide_items i where i.guide_id = (j->>'guide_id')::uuid;
  if n >= 80 then raise exception 'Ci sono già 80 voci in questa guida.' using errcode = 'P0001'; end if;
 end if;
 return new;
end $$;
revoke all on function private.v93_limit() from public, anon, authenticated;

-- Voci e link: chi può leggere o scrivere la loro guida.
create or replace function private.v93_guide_access(target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_guides g where g.id = target
  and case when edit then private.v19_can_edit(g.user_id, g.home_id) else private.v19_can_read(g.user_id, g.home_id) end)
$$;
revoke all on function private.v93_guide_access(uuid, boolean) from public, anon;
grant execute on function private.v93_guide_access(uuid, boolean) to authenticated, service_role;

do $$
declare t text; can_read text; can_edit text; author text;
begin
 foreach t in array array['home_guides','home_guide_items'] loop
  can_read := case when t = 'home_guides' then 'private.v19_can_read(user_id, home_id)' else 'private.v93_guide_access(guide_id, false)' end;
  can_edit := case when t = 'home_guides' then 'private.v19_can_edit(user_id, home_id)' else 'private.v93_guide_access(guide_id, true)' end;
  author := case when t = 'home_guides' then 'user_id' else 'created_by' end;
  execute format('drop trigger if exists v93_limit on public.%I', t);
  execute format('create trigger v93_limit before insert on public.%I for each row execute function private.v93_limit()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v93_read on public.%I', t);
  execute format('drop policy if exists v93_insert on public.%I', t);
  execute format('drop policy if exists v93_update on public.%I', t);
  execute format('drop policy if exists v93_delete on public.%I', t);
  execute format('create policy v93_read on public.%I for select to authenticated using (%s)', t, can_read);
  execute format('create policy v93_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', t, author, can_edit);
  execute format('create policy v93_update on public.%I for update to authenticated using (%s) with check (%s)', t, can_edit, can_edit);
  execute format('create policy v93_delete on public.%I for delete to authenticated using (%s)', t, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (name, welcome, address, wifi_name, wifi_password, wifi_security, wifi_hidden) on public.home_guides to authenticated;
grant update (title, body, phone, sitter_only, position) on public.home_guide_items to authenticated;

-- I link li vede solo chi può scrivere, senza l'impronta del codice; si creano e si revocano con le funzioni qui sotto.
alter table public.home_guide_links enable row level security;
drop policy if exists v93_read on public.home_guide_links;
create policy v93_read on public.home_guide_links for select to authenticated using (private.v93_guide_access(guide_id, true));
revoke all on public.home_guide_links from anon, authenticated;
grant select (id, guide_id, created_by, label, sitter, expires_at, revoked_at, created_at) on public.home_guide_links to authenticated;
grant select, insert, update, delete on public.home_guide_links to service_role;

-- ===== Link a scadenza =====
create or replace function public.v93_guide_link(p_guide uuid, p_label text default '', p_sitter boolean default false, p_days int default 7) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare code text; made public.home_guide_links;
begin
 if (select auth.uid()) is null or not private.v93_guide_access(p_guide, true) then raise exception 'Accesso negato' using errcode = '42501'; end if;
 if p_days is null or p_days not between 1 and 90 or char_length(btrim(coalesce(p_label, ''))) > 60 then raise exception 'Durata o nome non validi' using errcode = '22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_guide_links:' || p_guide::text, 0));
 -- Quelli scaduti o revocati da più di 30 giorni non servono più.
 delete from public.home_guide_links l where l.guide_id = p_guide and least(l.expires_at, coalesce(l.revoked_at, l.expires_at)) < now() - interval '30 days';
 if (select count(*) from public.home_guide_links l where l.guide_id = p_guide and l.revoked_at is null and l.expires_at > now()) >= 20 then
  raise exception 'Ci sono già 20 link attivi per questa guida: revocane uno.' using errcode = 'P0001';
 end if;
 code := encode(extensions.gen_random_bytes(32), 'hex');
 insert into public.home_guide_links(guide_id, created_by, label, sitter, token_hash, expires_at)
  values (p_guide, (select auth.uid()), btrim(coalesce(p_label, '')), coalesce(p_sitter, false), encode(extensions.digest(code, 'sha256'), 'hex'), now() + make_interval(days => p_days))
  returning * into made;
 return jsonb_build_object('token', code, 'id', made.id, 'guide_id', made.guide_id, 'label', made.label, 'sitter', made.sitter, 'expires_at', made.expires_at, 'revoked_at', null, 'created_at', made.created_at);
end $$;
revoke all on function public.v93_guide_link(uuid, text, boolean, int) from public, anon;
grant execute on function public.v93_guide_link(uuid, text, boolean, int) to authenticated;

create or replace function public.v93_guide_link_revoke(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 update public.home_guide_links l set revoked_at = now() where l.id = target and l.revoked_at is null and private.v93_guide_access(l.guide_id, true);
 if not found then raise exception 'Link non trovato' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.v93_guide_link_revoke(uuid) from public, anon;
grant execute on function public.v93_guide_link_revoke(uuid) to authenticated;

-- Quello che vede chi apre il link, o niente. Solo per il server.
create or replace function public.v93_guide_open(p_hash text) returns jsonb
language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object('name', g.name, 'welcome', g.welcome, 'address', g.address, 'wifi_name', g.wifi_name, 'wifi_password', g.wifi_password,
  'wifi_security', g.wifi_security, 'wifi_hidden', g.wifi_hidden, 'sitter', l.sitter, 'expires_at', l.expires_at,
  'items', coalesce((select jsonb_agg(jsonb_build_object('kind', i.kind, 'title', i.title, 'body', i.body, 'phone', i.phone) order by i.position, i.created_at, i.id)
   from public.home_guide_items i where i.guide_id = g.id and (l.sitter or not i.sitter_only)), '[]'::jsonb))
 from public.home_guide_links l join public.home_guides g on g.id = l.guide_id
 where l.token_hash = p_hash and l.revoked_at is null and l.expires_at > now()
  and case when g.home_id is null then g.user_id = l.created_by
   else exists(select 1 from public.home_members m where m.home_id = g.home_id and m.user_id = l.created_by and m.role in ('owner','editor')) end
$$;
revoke all on function public.v93_guide_open(text) from public, anon, authenticated;
grant execute on function public.v93_guide_open(text) to service_role;

-- ===== Cestino e «Annulla» =====
-- Una guida ripristinata torna con le sue voci, non con i link: quelli vanno creati di nuovo.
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
  'home_guides','home_guide_items'));

-- Come nella v92, con le guide e le loro voci.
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
  when 'home_guides' then $j${"children":[{"table":"home_guide_items","key":"guide_id","as":"items"}]}$j$::jsonb
  when 'home_guide_items' then $j${"parent":{"table":"home_guides","key":"guide_id","missing":"La guida di questa voce non c'è più: ripristina prima la guida"}}$j$::jsonb
  when 'home_students' then $j${"children":[{"table":"home_student_slots","key":"student_id","as":"slots","children":[{"table":"home_student_rides","key":"slot_id","as":"rides"}]},{"table":"home_student_rides","key":"student_id","as":"rides"},{"table":"home_student_events","key":"student_id","as":"events"}]}$j$::jsonb
  when 'home_student_slots' then $j${"parent":{"table":"home_students","key":"student_id","missing":"Il figlio di questa voce non c'è più: ripristina prima il figlio"},"children":[{"table":"home_student_rides","key":"slot_id","as":"rides"}]}$j$::jsonb
  when 'home_student_events' then $j${"parent":{"table":"home_students","key":"student_id","missing":"Il figlio di questa voce non c'è più: ripristina prima il figlio"}}$j$::jsonb
 end
$$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;
do $$
declare t text;
begin
 foreach t in array array['home_guides','home_guide_items'] loop
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
 end loop;
end $$;

commit;
