-- Casa in Ordine: turni delle faccende (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v79_differenziata.sql. Rieseguibile.
--
-- - home_chores: le faccende che si ripetono (ogni 1–90 giorni) con le persone che fanno a turno, in
--   ordine (people: [{name, user_id}], da 1 a 12; user_id solo per chi ha un account ed è nella casa,
--   i bambini senza account hanno solo il nome), a chi tocca (turn, la posizione in people), la prossima
--   volta (next_on) e il promemoria;
-- - home_chore_log: chi l'ha fatta e quando (con il nome, che resta anche se la persona esce dal turno);
-- - v80_chore_done(target, day): segna fatta la faccenda in un passo solo, con la riga bloccata: scrive
--   il registro, passa il turno al prossimo e sposta la data (dalla data prevista o da oggi se è passata).
--   Gira con i permessi di chi la chiama (security invoker): la usano proprietario ed editor.
-- - user_alert_preferences.push_chores e il tipo di avviso 'chore': la mattina del giorno, a chi tocca
--   (o a chi ha scritto la faccenda, se tocca a qualcuno senza account).
-- Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono; il registro
-- segue la sua faccenda. Limiti: 50 faccende per spazio, 3000 righe di registro per faccenda.
begin;

create table if not exists public.home_chores (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 2 and 80),
 every_days smallint not null default 7 check (every_days between 1 and 90),
 next_on date not null,
 people jsonb not null check (jsonb_typeof(people) = 'array' and jsonb_array_length(people) between 1 and 12),
 turn smallint not null default 0,
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (turn >= 0 and turn < jsonb_array_length(people))
);
create index if not exists idx_home_chores_home on public.home_chores(home_id) where home_id is not null;
create index if not exists idx_home_chores_user on public.home_chores(user_id) where home_id is null;
create index if not exists idx_home_chores_next on public.home_chores(next_on) where remind;
comment on table public.home_chores is 'Turni delle faccende: faccende ripetute e persone che le fanno a turno.';

create table if not exists public.home_chore_log (
 id uuid primary key default gen_random_uuid(),
 chore_id uuid not null references public.home_chores(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 done_on date not null,
 done_by_name text not null check (char_length(btrim(done_by_name)) between 1 and 40),
 done_by_user uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_chore_log_chore on public.home_chore_log(chore_id, done_on desc);
create index if not exists idx_home_chore_log_created_by on public.home_chore_log(created_by);
create index if not exists idx_home_chore_log_user on public.home_chore_log(done_by_user) where done_by_user is not null;
comment on table public.home_chore_log is 'Turni delle faccende: chi ha fatto la faccenda e quando.';

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_chores boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore'));

-- ===== Data di modifica =====
create or replace function private.v80_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v80_touch() from public, anon, authenticated;
drop trigger if exists v80_chores_touch on public.home_chores;
create trigger v80_chores_touch before update on public.home_chores for each row execute function private.v80_touch();

-- ===== Persone del turno =====
-- Ogni persona ha un nome (1–40 caratteri, senza doppioni) e, se ha un account, il suo user_id: deve
-- essere un membro della casa (nello spazio personale, solo chi lo possiede). Nient'altro nel JSON.
create or replace function private.v80_people_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p jsonb; names text[] := '{}'; who uuid; label text;
begin
 for p in select value from jsonb_array_elements(new.people) loop
  if jsonb_typeof(p) <> 'object' or exists(select 1 from jsonb_object_keys(p) k where k not in ('name','user_id')) then
   raise exception 'Persona del turno non valida' using errcode = '23514';
  end if;
  label := btrim(coalesce(p->>'name', ''));
  if char_length(label) not between 1 and 40 or jsonb_typeof(p->'name') <> 'string' then
   raise exception 'Ogni persona del turno ha un nome (fino a 40 caratteri)' using errcode = '23514';
  end if;
  if lower(label) = any(names) then raise exception 'Due persone con lo stesso nome nel turno' using errcode = '23514'; end if;
  names := names || lower(label);
  if p ? 'user_id' and jsonb_typeof(p->'user_id') <> 'null' then
   begin who := (p->>'user_id')::uuid; exception when others then raise exception 'Persona del turno non valida' using errcode = '23514'; end;
   if new.home_id is null then
    if who <> new.user_id then raise exception 'Nello spazio personale il turno ha solo te e persone senza account' using errcode = '23514'; end if;
   elsif not exists(select 1 from public.home_members m where m.home_id = new.home_id and m.user_id = who) then
    raise exception 'La persona non è un membro della casa' using errcode = '23514';
   end if;
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.v80_people_guard() from public, anon, authenticated;
drop trigger if exists v80_chores_people on public.home_chores;
create trigger v80_chores_people before insert or update of people, user_id, home_id on public.home_chores
 for each row execute function private.v80_people_guard();

-- ===== Limiti =====
create or replace function private.v80_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new);
begin
 if tg_table_name = 'home_chores' then
  perform pg_advisory_xact_lock(hashtextextended('v80_chores:' || coalesce(j->>'home_id', j->>'user_id'), 0));
  if (select count(*) from public.home_chores c
      where case when j->>'home_id' is null then c.home_id is null and c.user_id = (j->>'user_id')::uuid else c.home_id = (j->>'home_id')::uuid end) >= 50 then
   raise exception 'Ci sono già 50 faccende in questo spazio.' using errcode = 'P0001';
  end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('v80_log:' || (j->>'chore_id'), 0));
  if (select count(*) from public.home_chore_log l where l.chore_id = (j->>'chore_id')::uuid) >= 3000 then
   raise exception 'Il registro di questa faccenda è pieno (3000 righe).' using errcode = 'P0001';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v80_limit() from public, anon, authenticated;
drop trigger if exists v80_chores_limit on public.home_chores;
create trigger v80_chores_limit before insert on public.home_chores for each row execute function private.v80_limit();
drop trigger if exists v80_chore_log_limit on public.home_chore_log;
create trigger v80_chore_log_limit before insert on public.home_chore_log for each row execute function private.v80_limit();

-- Chi può vedere (write=false) o modificare (write=true) una faccenda, e quindi il suo registro.
create or replace function private.v80_chore_access(target uuid, write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_chores c where c.id = target
  and case when write then private.v19_can_edit(c.user_id, c.home_id) else private.v19_can_read(c.user_id, c.home_id) end)
$$;
revoke all on function private.v80_chore_access(uuid, boolean) from public, anon;
grant execute on function private.v80_chore_access(uuid, boolean) to authenticated, service_role;

-- ===== Regole di accesso =====
alter table public.home_chores enable row level security;
drop policy if exists v80_read on public.home_chores;
drop policy if exists v80_insert on public.home_chores;
drop policy if exists v80_update on public.home_chores;
drop policy if exists v80_delete on public.home_chores;
create policy v80_read on public.home_chores for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v80_insert on public.home_chores for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v80_update on public.home_chores for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v80_delete on public.home_chores for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_chores from anon, authenticated;
grant select, insert, delete on public.home_chores to authenticated;
grant update (title, every_days, next_on, people, turn, remind, notes) on public.home_chores to authenticated;

alter table public.home_chore_log enable row level security;
drop policy if exists v80_read on public.home_chore_log;
drop policy if exists v80_insert on public.home_chore_log;
drop policy if exists v80_delete on public.home_chore_log;
create policy v80_read on public.home_chore_log for select to authenticated using (private.v80_chore_access(chore_id, false));
create policy v80_insert on public.home_chore_log for insert to authenticated with check (created_by = (select auth.uid()) and private.v80_chore_access(chore_id, true));
create policy v80_delete on public.home_chore_log for delete to authenticated using (private.v80_chore_access(chore_id, true));
revoke all on public.home_chore_log from anon, authenticated;
grant select, insert, delete on public.home_chore_log to authenticated;
grant select, insert, update, delete on public.home_chores, public.home_chore_log to service_role;

-- ===== Fatta: registro, turno e data in un passo =====
create or replace function public.v80_chore_done(target uuid, day date) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare c public.home_chores; n int; who jsonb; next_turn int; next_day date; log_id uuid;
begin
 if day is null then raise exception 'Manca il giorno' using errcode = '22023'; end if;
 select * into c from public.home_chores where id = target for update;
 if not found then raise exception 'Faccenda non trovata' using errcode = 'P0002'; end if;
 n := jsonb_array_length(c.people);
 who := c.people -> c.turn;
 insert into public.home_chore_log(chore_id, done_on, done_by_name, done_by_user)
  values (c.id, day, btrim(who->>'name'), case when jsonb_typeof(who->'user_id') = 'string' then (who->>'user_id')::uuid end)
  returning id into log_id;
 next_turn := (c.turn + 1) % n;
 next_day := greatest(c.next_on, day) + c.every_days;
 update public.home_chores set turn = next_turn, next_on = next_day where id = c.id;
 return jsonb_build_object('log_id', log_id, 'turn', next_turn, 'next_on', next_day, 'previous_turn', c.turn, 'previous_next_on', c.next_on);
end $$;
revoke all on function public.v80_chore_done(uuid, date) from public, anon;
grant execute on function public.v80_chore_done(uuid, date) to authenticated;

commit;
