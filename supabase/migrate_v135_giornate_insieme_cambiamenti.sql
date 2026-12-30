-- Casa in Ordine: tre funzioni per le giornate, tre per stare insieme e quattro strumenti per i cambiamenti grandi (scelte dell'utente
-- del 30 dicembre 2026, giri 28, 29 e 30), più l'apertura veloce.
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v134_giorni_famiglia_figli.sql. Rieseguibile.
--
-- - home_declutter: «Via una cosa al giorno», che cosa lascia la casa, come, e quanto si è ricavato;
-- - home_repair_checks: «Riparare o ricomprare?», il confronto e la decisione presa;
-- - home_pacts: i patti di casa, con la data per riparlarne e com'erano prima;
-- - home_draws e home_draw_log: «Decide la sorte», che cosa si estrae e che cosa è uscito;
-- - home_parties, home_party_guests e home_party_items: una festa, chi viene, che cosa fare e comprare;
-- - home_baby_log: il diario del bambino piccolo (pappe, sonno, pannolini, peso);
-- - home_away: una casa fuori (di solito di un figlio che studia), con le spese di ogni mese, la caparra e la disdetta;
-- - home_care_checks: «Come sta», per una persona che si assiste: le stesse domande ogni tanto, per vedere che cosa cambia;
-- - home_pensions e home_pension_periods: gli anni di contributi;
-- - v135_filled: quali sezioni hanno qualcosa in uno spazio. Risponde con le regole di accesso di chi chiede: all'apertura l'app non
--   chiede più, una per una, le sezioni vuote.
-- Accesso come le altre voci della casa: chi modifica scrive, chi legge soltanto guarda. Nessun avviso nuovo.
begin;

-- ===== Le giornate =====
create table if not exists public.home_declutter (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 place text not null default '' check (char_length(place) <= 80),
 way text not null default 'undecided' check (way in ('undecided','sell','give','recycle','throw','keep')),
 state text not null default 'todo' check (state in ('todo','listed','gone')),
 ask_cents int check (ask_cents between 0 and 100000000),
 got_cents int check (got_cents between 0 and 100000000),
 where_to text not null default '' check (char_length(where_to) <= 120),
 notes text not null default '' check (char_length(notes) <= 300),
 review_on date,
 gone_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_declutter_home on public.home_declutter(home_id) where home_id is not null;
create index if not exists idx_home_declutter_user on public.home_declutter(user_id);
comment on table public.home_declutter is 'Via una cosa al giorno: che cosa lascia la casa.';
create table if not exists public.home_repair_checks (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 asset_id uuid references public.maintenance_assets(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 age_years numeric(4,1) check (age_years between 0 and 80),
 life_years int check (life_years between 1 and 80),
 repair_cents int not null check (repair_cents between 0 and 100000000),
 new_cents int not null check (new_cents between 0 and 100000000),
 old_year_cents int check (old_year_cents between 0 and 100000000),
 new_year_cents int check (new_year_cents between 0 and 100000000),
 choice text not null default 'open' check (choice in ('open','repair','buy','drop')),
 decided_on date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_repair_checks_home on public.home_repair_checks(home_id) where home_id is not null;
create index if not exists idx_home_repair_checks_user on public.home_repair_checks(user_id);
comment on table public.home_repair_checks is 'Riparare o ricomprare: il confronto e la decisione.';
create index if not exists idx_home_repair_checks_asset on public.home_repair_checks(asset_id) where asset_id is not null;

-- ===== Insieme =====
create table if not exists public.home_pacts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 area text not null default 'other' check (area ~ '^[a-z_]{2,20}$'),
 body text not null default '' check (char_length(body) <= 1000),
 who text not null default '' check (char_length(who) <= 120),
 agreed_on date not null,
 review_on date,
 ended_on date,
 history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array' and jsonb_array_length(history) <= 20 and octet_length(history::text) <= 60000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_pacts_home on public.home_pacts(home_id) where home_id is not null;
create index if not exists idx_home_pacts_user on public.home_pacts(user_id);
comment on table public.home_pacts is 'Patti di casa: le regole decise insieme.';
create table if not exists public.home_draws (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 80),
 options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 40 and octet_length(options::text) <= 8000),
 fair boolean not null default true,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_draws_home on public.home_draws(home_id) where home_id is not null;
create index if not exists idx_home_draws_user on public.home_draws(user_id);
comment on table public.home_draws is 'Decide la sorte: che cosa si estrae.';
create table if not exists public.home_draw_log (
 id uuid primary key default gen_random_uuid(),
 draw_id uuid not null references public.home_draws(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null,
 picked text not null check (char_length(btrim(picked)) between 1 and 80),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_draw_log_created_by on public.home_draw_log(created_by);
comment on table public.home_draw_log is 'Decide la sorte: che cosa è uscito.';
create index if not exists idx_home_draw_log_draw on public.home_draw_log(draw_id, on_date);
create table if not exists public.home_parties (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 kind text not null default 'other' check (kind in ('birthday','kids','dinner','holiday','other')),
 on_date date not null,
 at_time time,
 ends_time time,
 place text not null default '' check (char_length(place) <= 120),
 budget_cents int check (budget_cents between 0 and 100000000),
 notes text not null default '' check (char_length(notes) <= 1000),
 closed_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_parties_home on public.home_parties(home_id) where home_id is not null;
create index if not exists idx_home_parties_user on public.home_parties(user_id);
comment on table public.home_parties is 'Organizzare una festa.';
create table if not exists public.home_party_guests (
 id uuid primary key default gen_random_uuid(),
 party_id uuid not null references public.home_parties(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 adults smallint not null default 1 check (adults between 0 and 50),
 kids smallint not null default 0 check (kids between 0 and 50),
 reply text not null default 'toask' check (reply in ('toask','asked','yes','no','maybe')),
 food text not null default '' check (char_length(food) <= 200),
 created_at timestamptz not null default now(),
 check (adults + kids >= 1)
);
create index if not exists idx_home_party_guests_created_by on public.home_party_guests(created_by);
comment on table public.home_party_guests is 'Organizzare una festa: chi viene.';
create index if not exists idx_home_party_guests_party on public.home_party_guests(party_id);
create table if not exists public.home_party_items (
 id uuid primary key default gen_random_uuid(),
 party_id uuid not null references public.home_parties(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('task','buy')),
 title text not null check (char_length(btrim(title)) between 1 and 120),
 quantity text not null default '' check (char_length(quantity) <= 40),
 who text not null default '' check (char_length(who) <= 60),
 due_on date,
 cents int check (cents between 0 and 100000000),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_party_items_created_by on public.home_party_items(created_by);
comment on table public.home_party_items is 'Organizzare una festa: che cosa fare e comprare.';
create index if not exists idx_home_party_items_party on public.home_party_items(party_id);

-- ===== Strumenti per i cambiamenti =====
create table if not exists public.home_baby_log (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 child text not null check (char_length(btrim(child)) between 1 and 60),
 kind text not null check (kind in ('feed','sleep','diaper','weight','other')),
 at timestamptz not null,
 until_at timestamptz,
 detail text not null default '' check (detail ~ '^[a-z_]{0,20}$'),
 amount int check (amount between 0 and 100000),
 note text not null default '' check (char_length(note) <= 200),
 created_at timestamptz not null default now(),
 check (until_at is null or (until_at >= at and until_at <= at + interval '24 hours'))
);
create index if not exists idx_home_baby_log_home on public.home_baby_log(home_id) where home_id is not null;
create index if not exists idx_home_baby_log_user on public.home_baby_log(user_id);
comment on table public.home_baby_log is 'Il diario del bambino piccolo.';
create index if not exists idx_home_baby_log_home_at on public.home_baby_log(home_id, at desc) where home_id is not null;
create table if not exists public.home_away (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 student_id uuid references public.home_students(id) on delete set null,
 who text not null check (char_length(btrim(who)) between 1 and 60),
 place text not null default '' check (char_length(place) <= 160),
 starts_on date,
 ends_on date,
 notice_months smallint check (notice_months between 0 and 24),
 deposit_cents int check (deposit_cents between 0 and 100000000),
 deposit_back_on date,
 costs jsonb not null default '[]'::jsonb check (jsonb_typeof(costs) = 'array' and jsonb_array_length(costs) <= 30 and octet_length(costs::text) <= 12000),
 notes text not null default '' check (char_length(notes) <= 500),
 closed_on date,
 created_at timestamptz not null default now(),
 check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists idx_home_away_home on public.home_away(home_id) where home_id is not null;
create index if not exists idx_home_away_user on public.home_away(user_id);
comment on table public.home_away is 'Una casa fuori: che cosa costa ogni mese, la caparra e la disdetta.';
create index if not exists idx_home_away_student on public.home_away(student_id) where student_id is not null;
create table if not exists public.home_care_checks (
 id uuid primary key default gen_random_uuid(),
 care_id uuid not null references public.home_care_people(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null,
 marks jsonb not null default '{}'::jsonb check (jsonb_typeof(marks) = 'object' and octet_length(marks::text) <= 1000),
 falls smallint not null default 0 check (falls between 0 and 99),
 weight_g int check (weight_g between 20000 and 300000),
 notes text not null default '' check (char_length(notes) <= 1000),
 created_at timestamptz not null default now(),
 unique (care_id, on_date)
);
create index if not exists idx_home_care_checks_created_by on public.home_care_checks(created_by);
comment on table public.home_care_checks is 'Assistenza: come sta, con le stesse domande ogni volta.';
create table if not exists public.home_pensions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 60),
 born_on date check (born_on >= date '1900-01-01'),
 sex text not null default '' check (sex in ('','f','m')),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_pensions_home on public.home_pensions(home_id) where home_id is not null;
create index if not exists idx_home_pensions_user on public.home_pensions(user_id);
comment on table public.home_pensions is 'Anni di contributi: per chi.';
create table if not exists public.home_pension_periods (
 id uuid primary key default gen_random_uuid(),
 pension_id uuid not null references public.home_pensions(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind ~ '^[a-z_]{2,20}$'),
 title text not null default '' check (char_length(title) <= 120),
 from_on date not null check (from_on >= date '1930-01-01'),
 to_on date,
 weeks smallint check (weeks between 0 and 3200),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 check (to_on is null or to_on >= from_on)
);
create index if not exists idx_home_pension_periods_created_by on public.home_pension_periods(created_by);
comment on table public.home_pension_periods is 'Anni di contributi: i periodi.';
create index if not exists idx_home_pension_periods_pension on public.home_pension_periods(pension_id, from_on);

-- ===== Regole =====
-- Le righe collegate si leggono e si scrivono come la loro voce. Il limite di righe è quello della v134.
create or replace function private.v135_child_access(kind text, target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select case kind
  when 'draw' then exists(select 1 from public.home_draws p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  when 'party' then exists(select 1 from public.home_parties p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  when 'care' then exists(select 1 from public.home_care_people p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  when 'pension' then exists(select 1 from public.home_pensions p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  else false end
$$;
revoke all on function private.v135_child_access(text, uuid, boolean) from public, anon;
grant execute on function private.v135_child_access(text, uuid, boolean) to authenticated, service_role;
-- L'apparecchio di un confronto è dello stesso spazio.
create or replace function private.v135_asset_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.asset_id is not null and not exists(select 1 from public.maintenance_assets p where p.id = new.asset_id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id)) then
  raise exception 'Questo apparecchio non è in questo spazio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v135_asset_guard() from public, anon, authenticated;

-- Per ogni tabella: limite, cestino, accesso e permessi.
do $do$
declare r record; can_read text; can_edit text; who text; p text;
begin
 for r in select * from (values
  ('home_declutter','3000','','','title, place, way, state, ask_cents, got_cents, where_to, notes, review_on, gone_on',''),
  ('home_repair_checks','300','','','asset_id, title, age_years, life_years, repair_cents, new_cents, old_year_cents, new_year_cents, choice, decided_on, notes','v135_asset_guard'),
  ('home_pacts','200','','','title, area, body, who, agreed_on, review_on, ended_on, history',''),
  ('home_draws','100','','','title, options, fair',''),
  ('home_draw_log','2000','draw_id','draw','on_date, picked',''),
  ('home_parties','200','','','title, kind, on_date, at_time, ends_time, place, budget_cents, notes, closed_on',''),
  ('home_party_guests','300','party_id','party','name, adults, kids, reply, food',''),
  ('home_party_items','500','party_id','party','kind, title, quantity, who, due_on, cents, done_on',''),
  ('home_baby_log','20000','','','child, kind, at, until_at, detail, amount, note',''),
  ('home_away','60','','','student_id, who, place, starts_on, ends_on, notice_months, deposit_cents, deposit_back_on, costs, notes, closed_on','v134_plan_guard'),
  ('home_care_checks','600','care_id','care','on_date, marks, falls, weight_g, notes',''),
  ('home_pensions','60','','','who, born_on, sex, notes',''),
  ('home_pension_periods','200','pension_id','pension','kind, title, from_on, to_on, weeks, notes','')) v(tab,most,key,parent,cols,guard) loop
  if r.key = '' then can_read := 'private.v19_can_read(user_id, home_id)'; can_edit := 'private.v19_can_edit(user_id, home_id)'; who := 'user_id';
  else can_read := format('private.v135_child_access(%L, %I, false)', r.parent, r.key); can_edit := format('private.v135_child_access(%L, %I, true)', r.parent, r.key); who := 'created_by'; end if;
  execute format('create or replace trigger v135_limit before insert on public.%I for each row execute function private.v134_limit(%s)', r.tab, concat_ws(', ', quote_literal(r.most), quote_literal(nullif(r.key, ''))));
  execute format('create or replace trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', r.tab);
  if r.guard <> '' then execute format('create or replace trigger %I before insert or update on public.%I for each row execute function private.%I()', r.guard, r.tab, r.guard); end if;
  execute format('alter table public.%I enable row level security', r.tab);
  foreach p in array array['v135_read','v135_insert','v135_update','v135_delete'] loop execute format('drop policy if exists %I on public.%I', p, r.tab); end loop;
  execute format('create policy v135_read on public.%I for select to authenticated using (%s)', r.tab, can_read);
  execute format('create policy v135_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', r.tab, who, can_edit);
  execute format('create policy v135_update on public.%I for update to authenticated using (%s) with check (%s)', r.tab, can_edit, can_edit);
  execute format('create policy v135_delete on public.%I for delete to authenticated using (%s)', r.tab, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', r.tab);
  execute format('grant select, insert, delete on public.%I to authenticated', r.tab);
  execute format('grant update (%s) on public.%I to authenticated', r.cols, r.tab);
  execute format('grant select, insert, update, delete on public.%I to service_role', r.tab);
 end loop;
end $do$;

-- ===== Apertura veloce =====
-- Quali tabelle hanno almeno una riga nello spazio. Senza «security definer»: valgono le regole di accesso di chi chiede.
create or replace function public.v135_filled(p_home uuid default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare t text; found_any boolean; filled text[] := '{}'; me uuid := auth.uid();
 known constant text[] := array['bills', 'family_documents', 'health_people', 'home_allowances', 'home_away', 'home_baby_log', 'home_benefits', 'home_break_plans', 'home_cards', 'home_care_people', 'home_chores', 'home_condo_decisions', 'home_condo_meetings', 'home_condos', 'home_contracts', 'home_covers', 'home_custody', 'home_declutter', 'home_draws', 'home_events', 'home_fines', 'home_garden_plants', 'home_loans', 'home_materials', 'home_meals', 'home_meeting_settings', 'home_notes', 'home_occasions', 'home_pacts', 'home_parties', 'home_pensions', 'home_pets', 'home_plan_b', 'home_policies', 'home_procedures', 'home_purchases', 'home_repair_checks', 'home_safety_items', 'home_safety_plans', 'home_saving_moves', 'home_shifts', 'home_stock_items', 'home_students', 'home_subscriptions', 'home_trips', 'home_vehicle_bookings', 'home_waste_days', 'home_waste_rules', 'home_workers', 'house_tasks', 'maintenance_assets', 'meter_reminders', 'payment_plans', 'tax_calendar_settings'];
begin
 if me is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
 foreach t in array known loop
  if p_home is null then execute format('select exists(select 1 from public.%I where user_id = $1 and home_id is null)', t) into found_any using me;
  else execute format('select exists(select 1 from public.%I where home_id = $1)', t) into found_any using p_home; end if;
  if found_any then filled := filled || t; end if;
 end loop;
 return jsonb_build_object('known', to_jsonb(known), 'filled', to_jsonb(filled));
end $$;
revoke all on function public.v135_filled(uuid) from public, anon;
grant execute on function public.v135_filled(uuid) to authenticated;

-- ===== Cestino e «Annulla»: le regole di prima, con le tabelle nuove =====
do $do$
declare def text; was text;
begin
 select pg_get_constraintdef(oid) into strict was from pg_constraint where conrelid = 'public.home_recycle_bin'::regclass and conname = 'home_recycle_bin_source_table_check';
 if strpos(was, 'home_declutter') = 0 then
  def := replace(was, $a$'home_challenge_log'::text$a$, $a$'home_challenge_log'::text, 'home_declutter'::text, 'home_repair_checks'::text, 'home_pacts'::text, 'home_draws'::text, 'home_draw_log'::text, 'home_parties'::text, 'home_party_guests'::text, 'home_party_items'::text, 'home_baby_log'::text, 'home_away'::text, 'home_care_checks'::text, 'home_pensions'::text, 'home_pension_periods'::text$a$);
  if def = was then raise exception 'Elenco del cestino diverso da quello atteso'; end if;
  alter table public.home_recycle_bin drop constraint home_recycle_bin_source_table_check;
  execute 'alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check ' || def;
 end if;
 select prosrc into strict was from pg_proc where oid = 'private.v94_bin_rules(text)'::regprocedure;
 if strpos(was, 'home_declutter') = 0 then
  def := replace(was, $a$ripristina prima la sfida"}}$j$::jsonb$a$, $a$ripristina prima la sfida"}}$j$::jsonb
  when 'home_declutter' then $j${}$j$::jsonb
  when 'home_repair_checks' then $j${}$j$::jsonb
  when 'home_pacts' then $j${}$j$::jsonb
  when 'home_draws' then $j${"children":[{"table":"home_draw_log","key":"draw_id","as":"log"}]}$j$::jsonb
  when 'home_draw_log' then $j${"parent": {"table": "home_draws", "key": "draw_id", "missing": "Il sorteggio di questa riga non c'è più: ripristina prima il sorteggio"}}$j$::jsonb
  when 'home_parties' then $j${"children":[{"table":"home_party_guests","key":"party_id","as":"guests"},{"table":"home_party_items","key":"party_id","as":"items"}]}$j$::jsonb
  when 'home_party_guests' then $j${"parent": {"table": "home_parties", "key": "party_id", "missing": "La festa di questo invitato non c'è più: ripristina prima la festa"}}$j$::jsonb
  when 'home_party_items' then $j${"parent": {"table": "home_parties", "key": "party_id", "missing": "La festa di questa voce non c'è più: ripristina prima la festa"}}$j$::jsonb
  when 'home_baby_log' then $j${}$j$::jsonb
  when 'home_away' then $j${}$j$::jsonb
  when 'home_care_checks' then $j${"parent": {"table": "home_care_people", "key": "care_id", "missing": "La persona di questa voce non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_pensions' then $j${"children":[{"table":"home_pension_periods","key":"pension_id","as":"periods"}]}$j$::jsonb
  when 'home_pension_periods' then $j${"parent": {"table": "home_pensions", "key": "pension_id", "missing": "La persona di questo periodo non c'è più: ripristina prima la persona"}}$j$::jsonb$a$);
  if def = was then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  was := def;
  def := replace(was, '{"table": "home_care_notes", "key": "care_id", "as": "visits"}]}', '{"table": "home_care_notes", "key": "care_id", "as": "visits"}, {"table": "home_care_checks", "key": "care_id", "as": "checks"}]}');
  if def = was then raise exception 'Regole dell''assistenza diverse da quelle attese'; end if;
  execute format('create or replace function private.v94_bin_rules(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
 -- Un figlio tolto lascia la sua casa fuori, senza il collegamento: «Annulla» lo rimette.
 select prosrc into strict was from pg_proc where oid = 'private.v88_bin_config(text)'::regprocedure;
 if strpos(was, 'home_away') = 0 then
  def := replace(was, '{"table":"home_plan_b","column":"student_id","as":"plan_links"}]}', '{"table":"home_plan_b","column":"student_id","as":"plan_links"},{"table":"home_away","column":"student_id","as":"away_links"}]}');
  if def = was then raise exception 'Regole dei figli diverse da quelle attese'; end if;
  execute format('create or replace function private.v88_bin_config(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
end $do$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
