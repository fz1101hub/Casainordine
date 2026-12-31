-- Casa in Ordine: primi passi, lettere pronte, routine dei bambini, ricettario, tempo libero alla pari, usato da vendere e conto alla
-- rovescia (scelte dell'utente del 31 dicembre 2026, giri 34-37).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v135_giornate_insieme_cambiamenti.sql. Rieseguibile.
--
-- - home_letters: le lettere scritte (disdette, reclami, rimborsi), come sono partite ed entro quando aspettarsi una risposta;
-- - home_routines e home_routine_log: la mattina e la sera di un bambino, passo per passo, e i giorni in cui è andata;
-- - home_recipes: il ricettario; home_meals.recipe_id: il pasto della settimana che viene da una ricetta dello stesso spazio;
-- - home_free_time: le ore per sé di ogni adulto, avute e in programma;
-- - home_countdowns: un giorno da aspettare;
-- - home_declutter: in più l'annuncio, il prezzo minimo, da quando è in vendita, chi compra e quando passa;
-- - user_home_preferences.first_steps: i primi passi chiusi o saltati da ognuno;
-- - v135_filled: conosce anche le tabelle nuove e quelle della v134 che mancavano.
-- Accesso come le altre voci della casa: chi modifica scrive, chi legge soltanto guarda. Nessun avviso nuovo.
begin;

create table if not exists public.home_letters (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null check (kind ~ '^[a-z_]{2,30}$'),
 recipient text not null check (char_length(btrim(recipient)) between 1 and 160),
 address text not null default '' check (char_length(address) <= 300),
 reference text not null default '' check (char_length(reference) <= 120),
 subject text not null check (char_length(btrim(subject)) between 1 and 200),
 body text not null check (char_length(btrim(body)) between 1 and 8000),
 way text not null default 'other' check (way in ('pec','registered','email','form','hand','other')),
 sent_on date,
 reply_by date,
 closed_on date,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_letters_home on public.home_letters(home_id) where home_id is not null;
create index if not exists idx_home_letters_user on public.home_letters(user_id);
comment on table public.home_letters is 'Lettere pronte: disdette, reclami e richieste, con la risposta da aspettare.';
create table if not exists public.home_routines (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 child text not null check (char_length(btrim(child)) between 1 and 60),
 title text not null check (char_length(btrim(title)) between 1 and 80),
 moment text not null default 'morning' check (moment in ('morning','afternoon','evening','other')),
 days int[] not null default '{1,2,3,4,5,6,7}'::int[] check (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]),
 start_at time,
 ready_by time,
 steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 20 and octet_length(steps::text) <= 8000),
 prize text not null default '' check (char_length(prize) <= 120),
 paused boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_routines_home on public.home_routines(home_id) where home_id is not null;
create index if not exists idx_home_routines_user on public.home_routines(user_id);
comment on table public.home_routines is 'Routine dei bambini: mattina e sera, passo per passo.';
create table if not exists public.home_routine_log (
 id uuid primary key default gen_random_uuid(),
 routine_id uuid not null references public.home_routines(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null,
 done jsonb not null default '[]'::jsonb check (jsonb_typeof(done) = 'array' and jsonb_array_length(done) <= 20 and octet_length(done::text) <= 1000),
 finished_at timestamptz,
 minutes int check (minutes between 0 and 600),
 created_at timestamptz not null default now(),
 unique (routine_id, on_date)
);
create index if not exists idx_home_routine_log_created_by on public.home_routine_log(created_by);
comment on table public.home_routine_log is 'Routine dei bambini: com''è andata, giorno per giorno.';
create table if not exists public.home_recipes (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 2 and 120),
 kind text not null default 'other' check (kind in ('first','main','single','side','soup','dessert','bread','breakfast','sauce','other')),
 servings int not null default 4 check (servings between 1 and 60),
 minutes int check (minutes between 1 and 4320),
 ingredients jsonb not null default '[]'::jsonb check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 40 and octet_length(ingredients::text) <= 12000),
 steps text not null default '' check (char_length(steps) <= 6000),
 source text not null default '' check (char_length(source) <= 300),
 notes text not null default '' check (char_length(notes) <= 600),
 favorite boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_recipes_home on public.home_recipes(home_id) where home_id is not null;
create index if not exists idx_home_recipes_user on public.home_recipes(user_id);
comment on table public.home_recipes is 'Ricettario di famiglia.';
-- Il pasto della settimana può venire da una ricetta dello stesso spazio.
alter table public.home_meals add column if not exists recipe_id uuid references public.home_recipes(id) on delete set null;
create index if not exists idx_home_meals_recipe on public.home_meals(recipe_id) where recipe_id is not null;
grant update (recipe_id) on public.home_meals to authenticated;
create table if not exists public.home_free_time (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 80),
 on_date date not null,
 at_time time,
 minutes int not null check (minutes between 15 and 1440),
 kind text not null default 'other' check (kind ~ '^[a-z_]{2,20}$'),
 note text not null default '' check (char_length(note) <= 200),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_free_time_home on public.home_free_time(home_id) where home_id is not null;
create index if not exists idx_home_free_time_user on public.home_free_time(user_id);
comment on table public.home_free_time is 'Tempo libero alla pari: le ore per sé di ogni adulto.';
create table if not exists public.home_countdowns (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 80),
 on_date date not null,
 icon text not null default 'star' check (icon ~ '^[a-z_]{2,20}$'),
 for_who text not null default '' check (char_length(for_who) <= 60),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_countdowns_home on public.home_countdowns(home_id) where home_id is not null;
create index if not exists idx_home_countdowns_user on public.home_countdowns(user_id);
comment on table public.home_countdowns is 'Conto alla rovescia: un giorno da aspettare.';

-- ===== Usato da vendere: in più su quello che lascia la casa =====
alter table public.home_declutter add column if not exists url text not null default '' check (char_length(url) <= 500 and (url = '' or url ~ '^https://[^[:space:]]+$'));
alter table public.home_declutter add column if not exists min_cents int check (min_cents between 0 and 100000000);
alter table public.home_declutter add column if not exists listed_on date;
alter table public.home_declutter add column if not exists buyer text not null default '' check (char_length(buyer) <= 80);
alter table public.home_declutter add column if not exists meet_on date;
grant update (url, min_cents, listed_on, buyer, meet_on) on public.home_declutter to authenticated;
-- ===== Primi passi =====
alter table public.user_home_preferences add column if not exists first_steps jsonb not null default '{}'::jsonb check (jsonb_typeof(first_steps) = 'object' and octet_length(first_steps::text) <= 1000);

-- ===== Accesso =====
create or replace function private.v136_child_access(kind text, target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select case kind
  when 'routine' then exists(select 1 from public.home_routines p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  else false end
$$;
revoke all on function private.v136_child_access(text, uuid, boolean) from public, anon;
grant execute on function private.v136_child_access(text, uuid, boolean) to authenticated, service_role;
-- La ricetta di un pasto è dello stesso spazio.
create or replace function private.v136_recipe_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.recipe_id is not null and not exists(select 1 from public.home_recipes p where p.id = new.recipe_id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id)) then
  raise exception 'Questa ricetta non è in questo spazio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v136_recipe_guard() from public, anon, authenticated;
create or replace trigger v136_recipe_guard before insert or update of recipe_id, home_id on public.home_meals for each row execute function private.v136_recipe_guard();

-- Per ogni tabella: limite, cestino, accesso e permessi.
do $do$
declare r record; can_read text; can_edit text; who text; p text;
begin
 for r in select * from (values
  ('home_letters','1000','','','kind, recipient, address, reference, subject, body, way, sent_on, reply_by, closed_on, notes'),
  ('home_routines','60','','','child, title, moment, days, start_at, ready_by, steps, prize, paused'),
  ('home_routine_log','2000','routine_id','routine','done, finished_at, minutes'),
  ('home_recipes','1000','','','title, kind, servings, minutes, ingredients, steps, source, notes, favorite'),
  ('home_free_time','5000','','','who, on_date, at_time, minutes, kind, note'),
  ('home_countdowns','200','','','title, on_date, icon, for_who')) v(tab,most,key,parent,cols) loop
  if r.key = '' then can_read := 'private.v19_can_read(user_id, home_id)'; can_edit := 'private.v19_can_edit(user_id, home_id)'; who := 'user_id';
  else can_read := format('private.v136_child_access(%L, %I, false)', r.parent, r.key); can_edit := format('private.v136_child_access(%L, %I, true)', r.parent, r.key); who := 'created_by'; end if;
  execute format('create or replace trigger v136_limit before insert on public.%I for each row execute function private.v134_limit(%s)', r.tab, concat_ws(', ', quote_literal(r.most), quote_literal(nullif(r.key, ''))));
  execute format('create or replace trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', r.tab);
  execute format('alter table public.%I enable row level security', r.tab);
  foreach p in array array['v136_read','v136_insert','v136_update','v136_delete'] loop execute format('drop policy if exists %I on public.%I', p, r.tab); end loop;
  execute format('create policy v136_read on public.%I for select to authenticated using (%s)', r.tab, can_read);
  execute format('create policy v136_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', r.tab, who, can_edit);
  execute format('create policy v136_update on public.%I for update to authenticated using (%s) with check (%s)', r.tab, can_edit, can_edit);
  execute format('create policy v136_delete on public.%I for delete to authenticated using (%s)', r.tab, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', r.tab);
  execute format('grant select, insert, delete on public.%I to authenticated', r.tab);
  execute format('grant update (%s) on public.%I to authenticated', r.cols, r.tab);
  execute format('grant select, insert, update, delete on public.%I to service_role', r.tab);
 end loop;
end $do$;

-- ===== Apertura veloce: le tabelle nuove, e quelle della v134 che mancavano =====
create or replace function public.v135_filled(p_home uuid default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare t text; found_any boolean; filled text[] := '{}'; me uuid := auth.uid();
 known constant text[] := array['bills', 'family_documents', 'health_people', 'home_allowances', 'home_away', 'home_baby_log', 'home_benefits', 'home_break_plans', 'home_cards', 'home_care_people', 'home_challenges', 'home_chores', 'home_condo_decisions', 'home_condo_meetings', 'home_condos', 'home_contracts', 'home_countdowns', 'home_coupons', 'home_covers', 'home_custody', 'home_declutter', 'home_draws', 'home_events', 'home_favors', 'home_fines', 'home_free_time', 'home_garden_plants', 'home_letters', 'home_loans', 'home_materials', 'home_meals', 'home_meeting_settings', 'home_notes', 'home_occasions', 'home_pacts', 'home_parties', 'home_pensions', 'home_pets', 'home_plan_b', 'home_policies', 'home_procedures', 'home_purchases', 'home_recipes', 'home_relatives', 'home_repair_checks', 'home_routines', 'home_safety_items', 'home_safety_plans', 'home_saving_moves', 'home_shifts', 'home_skills', 'home_stock_items', 'home_students', 'home_subscriptions', 'home_trips', 'home_vehicle_bookings', 'home_waste_days', 'home_waste_rules', 'home_workers', 'house_tasks', 'maintenance_assets', 'meter_reminders', 'payment_plans', 'tax_calendar_settings'];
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
 if strpos(was, 'home_routines') = 0 then
  def := replace(was, $a$'home_pension_periods'::text$a$, $a$'home_pension_periods'::text, 'home_letters'::text, 'home_routines'::text, 'home_routine_log'::text, 'home_recipes'::text, 'home_free_time'::text, 'home_countdowns'::text$a$);
  if def = was then raise exception 'Elenco del cestino diverso da quello atteso'; end if;
  alter table public.home_recycle_bin drop constraint home_recycle_bin_source_table_check;
  execute 'alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check ' || def;
 end if;
 select prosrc into strict was from pg_proc where oid = 'private.v94_bin_rules(text)'::regprocedure;
 if strpos(was, 'home_routines') = 0 then
  def := replace(was, $a$La persona di questo periodo non c'è più: ripristina prima la persona"}}$j$::jsonb$a$, $a$La persona di questo periodo non c'è più: ripristina prima la persona"}}$j$::jsonb
  when 'home_letters' then $j${}$j$::jsonb
  when 'home_routines' then $j${"children":[{"table":"home_routine_log","key":"routine_id","as":"log"}]}$j$::jsonb
  when 'home_routine_log' then $j${"parent": {"table": "home_routines", "key": "routine_id", "missing": "La routine di questo giorno non c'è più: ripristina prima la routine"}}$j$::jsonb
  when 'home_recipes' then $j${"links":[{"table":"home_meals","column":"recipe_id","as":"meal_links"}]}$j$::jsonb
  when 'home_free_time' then $j${}$j$::jsonb
  when 'home_countdowns' then $j${}$j$::jsonb$a$);
  if def = was then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  execute format('create or replace function private.v94_bin_rules(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
end $do$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;

commit;
