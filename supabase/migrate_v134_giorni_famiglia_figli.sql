-- Casa in Ordine: quattordici funzioni in tre gruppi (scelte dell'utente del 29 dicembre 2026, giri 25, 26 e 27).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v133_compiti_posti_gruppi.sql. Rieseguibile.
--
-- - home_plan_b: il piano di una giornata che salta (figlio malato, scuola chiusa…), con i passi da spuntare;
-- - home_since e home_since_log: «Da quanto tempo…», le volte in cui una cosa è stata fatta, senza scadenze;
-- - home_saving_moves: la mossa della settimana per spendere meno, scelta, fatta o saltata;
-- - home_places.plan: dove sta una stanza sulla piantina (x, y, w, h, piano);
-- - home_minds: «Chi pensa a tutto», chi pensa a una cosa e chi la fa;
-- - home_favors: i favori scambiati con altre famiglie, in minuti;
-- - home_relatives: l'albero di famiglia (compagno e due genitori, dentro lo stesso spazio e senza giri);
-- - home_moments: i momenti scritti a mano nella linea del tempo;
-- - home_skills: che cosa impara a fare da solo un figlio, passo per passo;
-- - home_hunts: le cacce al tesoro, con gli indizi in ordine; home_coupons: i buoni da regalare;
-- - home_challenges e home_challenge_log: le sfide di famiglia e quello che si aggiunge ogni volta.
-- Accesso come le altre voci della casa: chi modifica scrive, chi legge soltanto guarda. Nessun avviso nuovo.
begin;

-- ===== Ogni giorno =====
create table if not exists public.home_plan_b (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null check (kind in ('child_ill','school_closed','adult_ill','home_trouble','no_car','other')),
 who text not null default '' check (char_length(who) <= 80),
 student_id uuid references public.home_students(id) on delete set null,
 from_on date not null,
 until_on date not null,
 steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 40 and octet_length(steps::text) <= 24000),
 notes text not null default '' check (char_length(notes) <= 500),
 closed_on date,
 created_at timestamptz not null default now(),
 check (until_on >= from_on and until_on <= from_on + 60)
);
create index if not exists idx_home_plan_b_home on public.home_plan_b(home_id) where home_id is not null;
create index if not exists idx_home_plan_b_user on public.home_plan_b(user_id);
comment on table public.home_plan_b is 'Piano B: una giornata che salta, con i passi da spuntare.';
create index if not exists idx_home_plan_b_student on public.home_plan_b(student_id) where student_id is not null;
create table if not exists public.home_since (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 who text not null default '' check (char_length(who) <= 60),
 usual_days int check (usual_days between 1 and 3650),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_since_home on public.home_since(home_id) where home_id is not null;
create index if not exists idx_home_since_user on public.home_since(user_id);
comment on table public.home_since is 'Da quanto tempo: le cose senza scadenza.';
create table if not exists public.home_since_log (
 id uuid primary key default gen_random_uuid(),
 since_id uuid not null references public.home_since(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 done_on date not null,
 note text not null default '' check (char_length(note) <= 120),
 created_at timestamptz not null default now(),
 unique (since_id, done_on)
);
create index if not exists idx_home_since_log_created_by on public.home_since_log(created_by);
comment on table public.home_since_log is 'Da quanto tempo: le volte in cui è stata fatta.';
create table if not exists public.home_saving_moves (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 week_on date not null check (extract(isodow from week_on) = 1),
 move text not null check (move ~ '^[a-z0-9_-]{2,40}$'),
 state text not null default 'chosen' check (state in ('chosen','done','skipped')),
 saved_cents int check (saved_cents between 0 and 10000000),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_saving_moves_home on public.home_saving_moves(home_id) where home_id is not null;
create index if not exists idx_home_saving_moves_user on public.home_saving_moves(user_id);
comment on table public.home_saving_moves is 'La mossa della settimana per spendere meno.';
create unique index if not exists idx_home_saving_moves_once on public.home_saving_moves(home_id, week_on, move) where home_id is not null;
create unique index if not exists idx_home_saving_moves_once_user on public.home_saving_moves(user_id, week_on, move) where home_id is null;

-- ===== Casa e famiglia =====
-- La piantina: numeri interi su una griglia di 100, il piano da -3 a 20.
alter table public.home_places add column if not exists plan jsonb;
alter table public.home_places drop constraint if exists home_places_plan_check;
alter table public.home_places add constraint home_places_plan_check check (plan is null or (jsonb_typeof(plan) = 'object' and octet_length(plan::text) <= 200
 and coalesce(plan->>'x' ~ '^[0-9]{1,3}$' and plan->>'y' ~ '^[0-9]{1,3}$' and plan->>'w' ~ '^[1-9][0-9]{0,2}$' and plan->>'h' ~ '^[1-9][0-9]{0,2}$' and plan->>'floor' ~ '^(-[1-3]|1?[0-9]|20)$', false)));
grant update (plan) on public.home_places to authenticated;
create table if not exists public.home_minds (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 area text not null check (area ~ '^[a-z_]{2,20}$'),
 title text not null check (char_length(btrim(title)) between 1 and 120),
 thinks text not null default '' check (char_length(thinks) <= 60),
 does text not null default '' check (char_length(does) <= 60),
 weight smallint not null default 2 check (weight between 1 and 3),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_minds_home on public.home_minds(home_id) where home_id is not null;
create index if not exists idx_home_minds_user on public.home_minds(user_id);
comment on table public.home_minds is 'Chi pensa a tutto: chi ci pensa e chi lo fa.';
create table if not exists public.home_favors (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 who text not null check (char_length(btrim(who)) between 1 and 80),
 direction text not null check (direction in ('given','received')),
 kind text not null default 'other' check (kind in ('ride','afternoon','evening','night','errand','other')),
 minutes int not null check (minutes between 15 and 43200),
 on_date date not null,
 note text not null default '' check (char_length(note) <= 200),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_favors_home on public.home_favors(home_id) where home_id is not null;
create index if not exists idx_home_favors_user on public.home_favors(user_id);
comment on table public.home_favors is 'Banca dei favori: il tempo scambiato con altre famiglie.';
create table if not exists public.home_relatives (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 80),
 born text not null default '' check (born ~ '^([0-9]{4}(-[0-9]{2}-[0-9]{2})?)?$'),
 died text not null default '' check (died ~ '^([0-9]{4}(-[0-9]{2}-[0-9]{2})?)?$'),
 place text not null default '' check (char_length(place) <= 80),
 notes text not null default '' check (char_length(notes) <= 500),
 partner_id uuid references public.home_relatives(id) on delete set null,
 parent1_id uuid references public.home_relatives(id) on delete set null,
 parent2_id uuid references public.home_relatives(id) on delete set null,
 created_at timestamptz not null default now(),
 check (partner_id is distinct from id and parent1_id is distinct from id and parent2_id is distinct from id)
);
create index if not exists idx_home_relatives_home on public.home_relatives(home_id) where home_id is not null;
create index if not exists idx_home_relatives_user on public.home_relatives(user_id);
comment on table public.home_relatives is 'Albero di famiglia.';
create index if not exists idx_home_relatives_partner on public.home_relatives(partner_id) where partner_id is not null;
create index if not exists idx_home_relatives_parent1 on public.home_relatives(parent1_id) where parent1_id is not null;
create index if not exists idx_home_relatives_parent2 on public.home_relatives(parent2_id) where parent2_id is not null;
create table if not exists public.home_moments (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 on_date date not null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 who text not null default '' check (char_length(who) <= 80),
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_moments_home on public.home_moments(home_id) where home_id is not null;
create index if not exists idx_home_moments_user on public.home_moments(user_id);
comment on table public.home_moments is 'La linea del tempo: i momenti scritti a mano.';

-- ===== Figli =====
create table if not exists public.home_skills (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 child text not null check (char_length(btrim(child)) between 1 and 60),
 title text not null check (char_length(btrim(title)) between 1 and 120),
 steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 20 and octet_length(steps::text) <= 8000),
 notes text not null default '' check (char_length(notes) <= 300),
 done_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_skills_home on public.home_skills(home_id) where home_id is not null;
create index if not exists idx_home_skills_user on public.home_skills(user_id);
comment on table public.home_skills is 'Imparare a fare da soli: un passo alla volta.';
create table if not exists public.home_hunts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 80),
 prize text not null default '' check (char_length(prize) <= 120),
 stops jsonb not null default '[]'::jsonb check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 25 and octet_length(stops::text) <= 20000),
 found int not null default 0 check (found between 0 and 25),
 started_at timestamptz,
 finished_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_hunts_home on public.home_hunts(home_id) where home_id is not null;
create index if not exists idx_home_hunts_user on public.home_hunts(user_id);
comment on table public.home_hunts is 'Caccia al tesoro in casa.';
create table if not exists public.home_coupons (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 from_name text not null check (char_length(btrim(from_name)) between 1 and 60),
 to_name text not null check (char_length(btrim(to_name)) between 1 and 60),
 title text not null check (char_length(btrim(title)) between 1 and 120),
 message text not null default '' check (char_length(message) <= 300),
 expires_on date,
 used_on date,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_coupons_home on public.home_coupons(home_id) where home_id is not null;
create index if not exists idx_home_coupons_user on public.home_coupons(user_id);
comment on table public.home_coupons is 'Buoni da regalare in famiglia.';
create table if not exists public.home_challenges (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 goal int not null check (goal between 1 and 100000),
 unit text not null default '' check (char_length(unit) <= 30),
 prize text not null default '' check (char_length(prize) <= 120),
 starts_on date not null,
 ends_on date,
 done_on date,
 created_at timestamptz not null default now(),
 check (ends_on is null or ends_on >= starts_on)
);
create index if not exists idx_home_challenges_home on public.home_challenges(home_id) where home_id is not null;
create index if not exists idx_home_challenges_user on public.home_challenges(user_id);
comment on table public.home_challenges is 'Sfide di famiglia.';
create table if not exists public.home_challenge_log (
 id uuid primary key default gen_random_uuid(),
 challenge_id uuid not null references public.home_challenges(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 on_date date not null,
 amount int not null default 1 check (amount between 1 and 100000),
 who text not null default '' check (char_length(who) <= 60),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_challenge_log_created_by on public.home_challenge_log(created_by);
comment on table public.home_challenge_log is 'Sfide di famiglia: quello che si aggiunge ogni volta.';
create index if not exists idx_home_challenge_log_challenge on public.home_challenge_log(challenge_id, on_date);

-- ===== Regole =====
-- Quante righe al massimo: per spazio, o per la voce a cui appartengono. Argomenti: il massimo e, per le righe di una voce, la colonna.
create or replace function private.v134_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; most int := tg_argv[0]::int; owner uuid; row jsonb := to_jsonb(new);
begin
 if tg_nargs > 1 then
  owner := (row->>tg_argv[1])::uuid;
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || owner::text, 0));
  execute format('select count(*) from public.%I x where x.%I = $1', tg_table_name, tg_argv[1]) into n using owner;
 else
  owner := coalesce(row->>'home_id', row->>'user_id')::uuid;
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || owner::text, 0));
  if row->>'home_id' is null then execute format('select count(*) from public.%I x where x.home_id is null and x.user_id = $1', tg_table_name) into n using owner;
  else execute format('select count(*) from public.%I x where x.home_id = $1', tg_table_name) into n using owner; end if;
 end if;
 if n >= most then raise exception 'Ci sono già % voci: elimina quelle vecchie.', most using errcode = 'P0001'; end if;
 return new;
end $$;
revoke all on function private.v134_limit() from public, anon, authenticated;
-- Le righe di «Da quanto tempo» e delle sfide si leggono e si scrivono come la loro voce.
create or replace function private.v134_child_access(kind text, target uuid, edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select case kind
  when 'since' then exists(select 1 from public.home_since p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  when 'challenge' then exists(select 1 from public.home_challenges p where p.id = target and case when edit then private.v19_can_edit(p.user_id, p.home_id) else private.v19_can_read(p.user_id, p.home_id) end)
  else false end
$$;
revoke all on function private.v134_child_access(text, uuid, boolean) from public, anon;
grant execute on function private.v134_child_access(text, uuid, boolean) to authenticated, service_role;
-- Il figlio di un piano B è dello stesso spazio.
create or replace function private.v134_plan_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.student_id is not null and not exists(select 1 from public.home_students p where p.id = new.student_id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id)) then
  raise exception 'Questo figlio non è in questo spazio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v134_plan_guard() from public, anon, authenticated;
-- L'albero: compagno e genitori dello stesso spazio, due genitori diversi, e nessuno è antenato di sé stesso.
create or replace function private.v134_relative_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'UPDATE' and (new.partner_id, new.parent1_id, new.parent2_id) is not distinct from (old.partner_id, old.parent1_id, old.parent2_id) then return new; end if;
 if exists(select 1 from unnest(array[new.partner_id, new.parent1_id, new.parent2_id]) r(id) where r.id is not null and not exists(select 1 from public.home_relatives p where p.id = r.id and p.home_id is not distinct from new.home_id and (new.home_id is not null or p.user_id = new.user_id))) then
  raise exception 'Questa persona non è in questo spazio' using errcode = '23514';
 end if;
 if new.parent1_id = new.parent2_id or new.partner_id in (new.parent1_id, new.parent2_id) then raise exception 'Controlla i legami di questa persona' using errcode = '23514'; end if;
 if exists(with recursive up(id) as (select unnest(array[new.parent1_id, new.parent2_id]) union select unnest(array[p.parent1_id, p.parent2_id]) from up join public.home_relatives p on p.id = up.id) select 1 from up where up.id = new.id) then
  raise exception 'Nessuno può essere antenato di sé stesso' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v134_relative_guard() from public, anon, authenticated;

-- Per ogni tabella: limite, cestino, accesso e permessi.
do $do$
declare r record; can_read text; can_edit text; who text; p text;
begin
 for r in select * from (values
  ('home_plan_b','200','','','kind, who, student_id, from_on, until_on, steps, notes, closed_on','v134_plan_guard'),
  ('home_since','300','','','title, who, usual_days, notes',''),
  ('home_since_log','1000','since_id','since','done_on, note',''),
  ('home_saving_moves','600','','','move, state, saved_cents, done_on',''),
  ('home_minds','300','','','area, title, thinks, does, weight, notes',''),
  ('home_favors','3000','','','who, direction, kind, minutes, on_date, note',''),
  ('home_relatives','400','','','name, born, died, place, notes, partner_id, parent1_id, parent2_id','v134_relative_guard'),
  ('home_moments','2000','','','on_date, title, who, notes',''),
  ('home_skills','600','','','child, title, steps, notes, done_on',''),
  ('home_hunts','100','','','title, prize, stops, found, started_at, finished_at',''),
  ('home_coupons','1000','','','from_name, to_name, title, message, expires_on, used_on',''),
  ('home_challenges','200','','','title, goal, unit, prize, starts_on, ends_on, done_on',''),
  ('home_challenge_log','2000','challenge_id','challenge','on_date, amount, who','')) v(tab,most,key,parent,cols,guard) loop
  if r.key = '' then can_read := 'private.v19_can_read(user_id, home_id)'; can_edit := 'private.v19_can_edit(user_id, home_id)'; who := 'user_id';
  else can_read := format('private.v134_child_access(%L, %I, false)', r.parent, r.key); can_edit := format('private.v134_child_access(%L, %I, true)', r.parent, r.key); who := 'created_by'; end if;
  execute format('create or replace trigger v134_limit before insert on public.%I for each row execute function private.v134_limit(%s)', r.tab, concat_ws(', ', quote_literal(r.most), quote_literal(nullif(r.key, ''))));
  execute format('create or replace trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', r.tab);
  if r.guard <> '' then execute format('create or replace trigger %I before insert or update on public.%I for each row execute function private.%I()', r.guard, r.tab, r.guard); end if;
  execute format('alter table public.%I enable row level security', r.tab);
  foreach p in array array['v134_read','v134_insert','v134_update','v134_delete'] loop execute format('drop policy if exists %I on public.%I', p, r.tab); end loop;
  execute format('create policy v134_read on public.%I for select to authenticated using (%s)', r.tab, can_read);
  execute format('create policy v134_insert on public.%I for insert to authenticated with check (%I = (select auth.uid()) and %s)', r.tab, who, can_edit);
  execute format('create policy v134_update on public.%I for update to authenticated using (%s) with check (%s)', r.tab, can_edit, can_edit);
  execute format('create policy v134_delete on public.%I for delete to authenticated using (%s)', r.tab, can_edit);
  execute format('revoke all on public.%I from anon, authenticated', r.tab);
  execute format('grant select, insert, delete on public.%I to authenticated', r.tab);
  execute format('grant update (%s) on public.%I to authenticated', r.cols, r.tab);
  execute format('grant select, insert, update, delete on public.%I to service_role', r.tab);
 end loop;
end $do$;

-- ===== Cestino e «Annulla»: le regole di prima, con le tabelle nuove =====
do $do$
declare def text; was text;
begin
 select pg_get_constraintdef(oid) into strict was from pg_constraint where conrelid = 'public.home_recycle_bin'::regclass and conname = 'home_recycle_bin_source_table_check';
 if strpos(was, 'home_plan_b') = 0 then
  def := replace(was, $a$'home_group_costs'::text$a$, $a$'home_group_costs'::text, 'home_plan_b'::text, 'home_since'::text, 'home_since_log'::text, 'home_saving_moves'::text, 'home_minds'::text, 'home_favors'::text, 'home_relatives'::text, 'home_moments'::text, 'home_skills'::text, 'home_hunts'::text, 'home_coupons'::text, 'home_challenges'::text, 'home_challenge_log'::text$a$);
  if def = was then raise exception 'Elenco del cestino diverso da quello atteso'; end if;
  alter table public.home_recycle_bin drop constraint home_recycle_bin_source_table_check;
  execute 'alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check ' || def;
 end if;
 select prosrc into strict was from pg_proc where oid = 'private.v94_bin_rules(text)'::regprocedure;
 if strpos(was, 'home_plan_b') = 0 then
  def := replace(was, $a$ripristina prima il gruppo"}}$j$::jsonb$a$ || chr(10), $a$ripristina prima il gruppo"}}$j$::jsonb
  when 'home_plan_b' then $j${}$j$::jsonb
  when 'home_since' then $j${"children":[{"table":"home_since_log","key":"since_id","as":"times"}]}$j$::jsonb
  when 'home_since_log' then $j${"parent": {"table": "home_since", "key": "since_id", "missing": "La voce di questa volta non c'è più: ripristina prima la voce"}}$j$::jsonb
  when 'home_saving_moves' then $j${}$j$::jsonb
  when 'home_minds' then $j${}$j$::jsonb
  when 'home_favors' then $j${}$j$::jsonb
  when 'home_relatives' then $j${"links":[{"table":"home_relatives","column":"partner_id","as":"partner_links"},{"table":"home_relatives","column":"parent1_id","as":"parent1_links"},{"table":"home_relatives","column":"parent2_id","as":"parent2_links"}]}$j$::jsonb
  when 'home_moments' then $j${}$j$::jsonb
  when 'home_skills' then $j${}$j$::jsonb
  when 'home_hunts' then $j${}$j$::jsonb
  when 'home_coupons' then $j${}$j$::jsonb
  when 'home_challenges' then $j${"children":[{"table":"home_challenge_log","key":"challenge_id","as":"log"}]}$j$::jsonb
  when 'home_challenge_log' then $j${"parent": {"table": "home_challenges", "key": "challenge_id", "missing": "La sfida di questa riga non c'è più: ripristina prima la sfida"}}$j$::jsonb$a$ || chr(10));
  if def = was then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  execute format('create or replace function private.v94_bin_rules(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
 -- Un figlio tolto lascia i suoi piani B, senza il collegamento: «Annulla» lo rimette.
 select prosrc into strict was from pg_proc where oid = 'private.v88_bin_config(text)'::regprocedure;
 if strpos(was, 'home_plan_b') = 0 then
  def := replace(was, '{"table":"home_break_plans","key":"student_id","as":"breaks"}]}', '{"table":"home_break_plans","key":"student_id","as":"breaks"}],"links":[{"table":"home_plan_b","column":"student_id","as":"plan_links"}]}');
  if def = was then raise exception 'Regole dei figli diverse da quelle attese'; end if;
  execute format('create or replace function private.v88_bin_config(tab text) returns jsonb language sql immutable set search_path = '''' as %L', def);
 end if;
end $do$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
