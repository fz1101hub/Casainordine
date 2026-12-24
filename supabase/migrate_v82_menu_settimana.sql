-- Casa in Ordine: menu della settimana (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v81_colf_badanti.sql. Rieseguibile.
--
-- - home_meals: i pasti pianificati, per giorno e momento (colazione, pranzo, cena, merenda), con il
--   piatto, gli ingredienti ([{name, qty}], fino a 40: nome di 1–80 caratteri, quantità libera fino a 30)
--   e le note. Gli ingredienti che mancano si propongono nella lista della spesa, solo con la conferma
--   di chi la usa (l'app li confronta con la lista e con le Scorte: niente aggiunte silenziose).
-- Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono; nello spazio
-- personale solo l'autore. Limite: 3000 pasti per spazio.
begin;

create table if not exists public.home_meals (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 on_date date not null,
 slot text not null default 'dinner' check (slot in ('breakfast','lunch','dinner','snack')),
 title text not null check (char_length(btrim(title)) between 2 and 120),
 ingredients jsonb not null default '[]'::jsonb check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 40),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_meals_home on public.home_meals(home_id, on_date) where home_id is not null;
create index if not exists idx_home_meals_user on public.home_meals(user_id, on_date) where home_id is null;
comment on table public.home_meals is 'Menu della settimana: pasti pianificati con gli ingredienti.';

-- ===== Data di modifica =====
create or replace function private.v82_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v82_touch() from public, anon, authenticated;
drop trigger if exists v82_meals_touch on public.home_meals;
create trigger v82_meals_touch before update on public.home_meals for each row execute function private.v82_touch();

-- ===== Ingredienti e limite =====
create or replace function private.v82_meal_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i jsonb;
begin
 for i in select value from jsonb_array_elements(new.ingredients) loop
  if jsonb_typeof(i) <> 'object' or exists(select 1 from jsonb_object_keys(i) k where k not in ('name','qty'))
     or jsonb_typeof(i->'name') is distinct from 'string' or char_length(btrim(i->>'name')) not between 1 and 80
     or (i ? 'qty' and (jsonb_typeof(i->'qty') <> 'string' or char_length(i->>'qty') > 30)) then
   raise exception 'Ingrediente non valido: nome fino a 80 caratteri e quantità fino a 30' using errcode = '23514';
  end if;
 end loop;
 if tg_op = 'INSERT' then
  perform pg_advisory_xact_lock(hashtextextended('v82_meals:' || coalesce(new.home_id, new.user_id)::text, 0));
  if (select count(*) from public.home_meals m
      where case when new.home_id is null then m.home_id is null and m.user_id = new.user_id else m.home_id = new.home_id end) >= 3000 then
   raise exception 'Ci sono già 3000 pasti in questo spazio: cancella quelli vecchi.' using errcode = 'P0001';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v82_meal_guard() from public, anon, authenticated;
drop trigger if exists v82_meals_guard on public.home_meals;
create trigger v82_meals_guard before insert or update of ingredients on public.home_meals for each row execute function private.v82_meal_guard();

-- ===== Regole di accesso =====
alter table public.home_meals enable row level security;
drop policy if exists v82_read on public.home_meals;
drop policy if exists v82_insert on public.home_meals;
drop policy if exists v82_update on public.home_meals;
drop policy if exists v82_delete on public.home_meals;
create policy v82_read on public.home_meals for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v82_insert on public.home_meals for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v82_update on public.home_meals for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v82_delete on public.home_meals for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_meals from anon, authenticated;
grant select, insert, delete on public.home_meals to authenticated;
grant update (on_date, slot, title, ingredients, notes) on public.home_meals to authenticated;
grant select, insert, update, delete on public.home_meals to service_role;

commit;
