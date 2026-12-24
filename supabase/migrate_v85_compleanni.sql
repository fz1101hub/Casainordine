-- Casa in Ordine: compleanni e ricorrenze con le idee regalo (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v84_scadenze_alimenti.sql. Rieseguibile.
--
-- - home_occasions: compleanni, onomastici, anniversari e altre date che tornano ogni anno (giorno e mese;
--   l'anno solo se si vuole contare gli anni), con i giorni di preavviso;
-- - home_gifts: idee regalo (for_year vuoto) e regali comprati (for_year: l'anno della ricorrenza);
-- - home_gift_budgets: quanto si vuole spendere ogni anno per quella ricorrenza.
-- Sorpresa: se la ricorrenza riguarda una persona della casa (about_user), idee, regali e budget sono
-- nascosti a lei — nelle tabelle, nel cestino (hidden_from) e negli avvisi — e non può togliersi da sola
-- il collegamento per vederli. Il registro delle modifiche conserva solo il nome della ricorrenza.
-- Accesso come le altre voci: i membri leggono, proprietario ed editor scrivono. Limiti: 200 ricorrenze
-- per spazio, 100 regali per ricorrenza.
-- user_alert_preferences.push_occasions e il tipo di avviso 'occasion' (lavoro giornaliero).
begin;

create table if not exists public.home_occasions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null default 'birthday' check (kind in ('birthday','name_day','anniversary','other')),
 name text not null check (char_length(btrim(name)) between 1 and 80),
 month smallint not null check (month between 1 and 12),
 day smallint not null check (day between 1 and 31),
 since_year smallint check (since_year between 1850 and 2200),
 about_user uuid references auth.users(id) on delete set null,
 remind_days smallint default 7 check (remind_days is null or remind_days between 0 and 60),
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 -- 29 febbraio compreso: negli anni non bisestili si festeggia il 28.
 check (day <= case when month = 2 then 29 when month in (4,6,9,11) then 30 else 31 end),
 check (about_user is null or home_id is not null)
);
create index if not exists idx_home_occasions_home on public.home_occasions(home_id) where home_id is not null;
create index if not exists idx_home_occasions_user on public.home_occasions(user_id) where home_id is null;
create index if not exists idx_home_occasions_about on public.home_occasions(about_user) where about_user is not null;
comment on table public.home_occasions is 'Compleanni, onomastici, anniversari e altre date che tornano ogni anno.';

create table if not exists public.home_gifts (
 id uuid primary key default gen_random_uuid(),
 occasion_id uuid not null references public.home_occasions(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 title text not null check (char_length(btrim(title)) between 1 and 120),
 price_cents integer check (price_cents is null or price_cents between 0 and 100000000),
 link text not null default '' check (char_length(link) <= 500 and (link = '' or link ~* '^https?://[^\s<>"]+$')),
 for_year smallint check (for_year is null or for_year between 2000 and 2200),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_gifts_occasion on public.home_gifts(occasion_id);
create index if not exists idx_home_gifts_created_by on public.home_gifts(created_by);
comment on table public.home_gifts is 'Idee regalo e regali comprati di una ricorrenza; nascosti alla persona festeggiata.';

create table if not exists public.home_gift_budgets (
 id uuid primary key default gen_random_uuid(),
 occasion_id uuid not null unique references public.home_occasions(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 budget_cents integer not null check (budget_cents between 0 and 100000000),
 created_at timestamptz not null default now()
);
create index if not exists idx_home_gift_budgets_created_by on public.home_gift_budgets(created_by);
comment on table public.home_gift_budgets is 'Budget annuale per i regali di una ricorrenza; nascosto alla persona festeggiata.';

create or replace function private.v85_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v85_touch() from public, anon, authenticated;
drop trigger if exists v85_occasions_touch on public.home_occasions;
create trigger v85_occasions_touch before update on public.home_occasions for each row execute function private.v85_touch();

-- La persona festeggiata è un membro della casa; il collegamento non lo toglie lei (vedrebbe i regali).
create or replace function private.v85_occasion_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'UPDATE' and new.about_user is not distinct from old.about_user then return new; end if;
 -- Account cancellato: il database svuota il collegamento (vincolo «set null», quindi a profondità 2).
 if tg_op = 'UPDATE' and new.about_user is null and pg_trigger_depth() > 1 then return new; end if;
 if tg_op = 'UPDATE' and old.about_user = (select auth.uid()) then
  raise exception 'Questa ricorrenza ti riguarda: il collegamento con te lo cambia un''altra persona della casa' using errcode = '42501';
 end if;
 if new.about_user is not null and not exists(select 1 from public.home_members m where m.home_id = new.home_id and m.user_id = new.about_user) then
  raise exception 'La persona festeggiata non è un membro della casa' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v85_occasion_guard() from public, anon, authenticated;
drop trigger if exists v85_occasions_guard on public.home_occasions;
create trigger v85_occasions_guard before insert or update of about_user, home_id on public.home_occasions
 for each row execute function private.v85_occasion_guard();

create or replace function private.v85_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new);
begin
 if tg_table_name = 'home_occasions' then
  perform pg_advisory_xact_lock(hashtextextended('v85_occasions:' || coalesce(j->>'home_id', j->>'user_id'), 0));
  if (select count(*) from public.home_occasions c
      where case when j->>'home_id' is null then c.home_id is null and c.user_id = (j->>'user_id')::uuid else c.home_id = (j->>'home_id')::uuid end) >= 200 then
   raise exception 'Ci sono già 200 ricorrenze in questo spazio.' using errcode = 'P0001';
  end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('v85_gifts:' || (j->>'occasion_id'), 0));
  if (select count(*) from public.home_gifts g where g.occasion_id = (j->>'occasion_id')::uuid) >= 100 then
   raise exception 'Ci sono già 100 regali per questa ricorrenza.' using errcode = 'P0001';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v85_limit() from public, anon, authenticated;
drop trigger if exists v85_occasions_limit on public.home_occasions;
create trigger v85_occasions_limit before insert on public.home_occasions for each row execute function private.v85_limit();
drop trigger if exists v85_gifts_limit on public.home_gifts;
create trigger v85_gifts_limit before insert on public.home_gifts for each row execute function private.v85_limit();

-- Chi può vedere (write=false) o modificare (write=true) i regali: mai la persona festeggiata.
create or replace function private.v85_gift_access(target uuid, write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_occasions o where o.id = target
  and o.about_user is distinct from (select auth.uid())
  and case when write then private.v19_can_edit(o.user_id, o.home_id) else private.v19_can_read(o.user_id, o.home_id) end)
$$;
revoke all on function private.v85_gift_access(uuid, boolean) from public, anon;
grant execute on function private.v85_gift_access(uuid, boolean) to authenticated, service_role;

-- ===== Regole di accesso =====
alter table public.home_occasions enable row level security;
drop policy if exists v85_read on public.home_occasions;
drop policy if exists v85_insert on public.home_occasions;
drop policy if exists v85_update on public.home_occasions;
drop policy if exists v85_delete on public.home_occasions;
create policy v85_read on public.home_occasions for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v85_insert on public.home_occasions for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v85_update on public.home_occasions for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v85_delete on public.home_occasions for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_occasions from anon, authenticated;
grant select, insert, delete on public.home_occasions to authenticated;
grant update (kind, name, month, day, since_year, about_user, remind_days, notes) on public.home_occasions to authenticated;

alter table public.home_gifts enable row level security;
drop policy if exists v85_read on public.home_gifts;
drop policy if exists v85_insert on public.home_gifts;
drop policy if exists v85_update on public.home_gifts;
drop policy if exists v85_delete on public.home_gifts;
create policy v85_read on public.home_gifts for select to authenticated using (private.v85_gift_access(occasion_id, false));
create policy v85_insert on public.home_gifts for insert to authenticated with check (created_by = (select auth.uid()) and private.v85_gift_access(occasion_id, true));
create policy v85_update on public.home_gifts for update to authenticated using (private.v85_gift_access(occasion_id, true)) with check (private.v85_gift_access(occasion_id, true));
create policy v85_delete on public.home_gifts for delete to authenticated using (private.v85_gift_access(occasion_id, true));
revoke all on public.home_gifts from anon, authenticated;
grant select, insert, delete on public.home_gifts to authenticated;
grant update (title, price_cents, link, for_year) on public.home_gifts to authenticated;

alter table public.home_gift_budgets enable row level security;
drop policy if exists v85_read on public.home_gift_budgets;
drop policy if exists v85_insert on public.home_gift_budgets;
drop policy if exists v85_update on public.home_gift_budgets;
drop policy if exists v85_delete on public.home_gift_budgets;
create policy v85_read on public.home_gift_budgets for select to authenticated using (private.v85_gift_access(occasion_id, false));
create policy v85_insert on public.home_gift_budgets for insert to authenticated with check (created_by = (select auth.uid()) and private.v85_gift_access(occasion_id, true));
create policy v85_update on public.home_gift_budgets for update to authenticated using (private.v85_gift_access(occasion_id, true)) with check (private.v85_gift_access(occasion_id, true));
create policy v85_delete on public.home_gift_budgets for delete to authenticated using (private.v85_gift_access(occasion_id, true));
revoke all on public.home_gift_budgets from anon, authenticated;
grant select, insert, delete on public.home_gift_budgets to authenticated;
grant update (budget_cents) on public.home_gift_budgets to authenticated;
grant select, insert, update, delete on public.home_occasions, public.home_gifts, public.home_gift_budgets to service_role;

-- ===== Cestino e «Annulla» (meccanismo della v83) =====
-- hidden_from: chi non deve vedere la voce nel cestino (il pacchetto contiene le idee regalo).
alter table public.home_recycle_bin add column if not exists hidden_from uuid;
drop policy if exists v20_bin_read on public.home_recycle_bin;
create policy v20_bin_read on public.home_recycle_bin for select to authenticated
 using (private.v19_can_read(user_id, home_id) and hidden_from is distinct from (select auth.uid()));
alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets',
  'home_inventory_items','home_savings_goals','pagopa_notices',
  'home_waste_rules','home_waste_days','home_chores','home_workers','home_meals','home_occasions'));

create or replace function private.v83_bin_config(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_waste_rules' then '[{"table":"home_waste_days","key":"rule_id","as":"days"}]'::jsonb
  when 'home_waste_days' then '[]'::jsonb
  when 'home_chores' then '[{"table":"home_chore_log","key":"chore_id","as":"log"}]'::jsonb
  when 'home_workers' then '[{"table":"home_worker_entries","key":"worker_id","as":"entries"}]'::jsonb
  when 'home_meals' then '[]'::jsonb
  when 'home_occasions' then '[{"table":"home_gifts","key":"occasion_id","as":"gifts"},{"table":"home_gift_budgets","key":"occasion_id","as":"budgets"}]'::jsonb
 end
$$;
revoke all on function private.v83_bin_config(text) from public, anon, authenticated;

-- Come nella v83, con hidden_from.
create or replace function private.v83_to_bin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); item jsonb := to_jsonb(old); part jsonb; child jsonb;
begin
 -- Profondità 1: la riga che la persona ha chiesto di eliminare. In cascata è di più.
 if uid is null or pg_trigger_depth() > 1 or coalesce(current_setting('casa.ex_membro', true), '') <> ''
    or not exists(select 1 from auth.users u where u.id = uid)
    or not exists(select 1 from auth.users u where u.id = old.user_id)
    or (old.home_id is not null and not exists(select 1 from public.homes h where h.id = old.home_id)) then
  return old;
 end if;
 for child in select value from jsonb_array_elements(private.v83_bin_config(tg_table_name)) loop
  execute format('select coalesce(jsonb_agg(to_jsonb(c)), ''[]''::jsonb) from public.%I c where c.%I = $1', child->>'table', child->>'key') into part using old.id;
  item := item || jsonb_build_object(child->>'as', part);
 end loop;
 insert into public.home_recycle_bin(user_id, home_id, source_table, record_id, snapshot, deleted_by, hidden_from)
 values (old.user_id, old.home_id, tg_table_name, old.id, item, uid, nullif(item->>'about_user', '')::uuid)
 on conflict (source_table, record_id) do update set deleted_at = now(), restored_at = null, snapshot = excluded.snapshot, deleted_by = excluded.deleted_by, hidden_from = excluded.hidden_from;
 insert into public.home_audit_log(user_id, home_id, actor_id, source_table, record_id, action, summary)
 values (old.user_id, old.home_id, uid, tg_table_name, old.id, 'DELETE',
  left(coalesce(nullif(btrim(item->>'title'), ''), nullif(btrim(item->>'label'), ''), nullif(btrim(item->>'name'), ''), 'Elemento'), 180));
 return old;
end $$;
revoke all on function private.v83_to_bin() from public, anon, authenticated;
drop trigger if exists v83_to_bin on public.home_occasions;
create trigger v83_to_bin before delete on public.home_occasions for each row execute function private.v83_to_bin();

-- Come nella v83, con la persona festeggiata.
create or replace function private.v83_restore(entry public.home_recycle_bin) returns void
language plpgsql security definer set search_path = '' as $$
declare cfg jsonb := private.v83_bin_config(entry.source_table); item jsonb; child jsonb; part jsonb; found_row boolean;
begin
 if cfg is null then raise exception 'Tipo di elemento non recuperabile'; end if;
 item := private.v83_clean_links(entry.snapshot || jsonb_build_object('id', entry.record_id, 'home_id', entry.home_id), entry.user_id);
 -- Un giorno speciale non può tornare senza il suo ritiro.
 if entry.source_table = 'home_waste_days' and item->>'rule_id' is not null
    and not exists(select 1 from public.home_waste_rules r where r.id = (item->>'rule_id')::uuid) then
  raise exception 'Il ritiro di questo giorno speciale non c''è più: ripristina prima il ritiro';
 end if;
 -- Turni: chi nel frattempo è uscito dalla casa resta nel turno con il solo nome.
 if entry.source_table = 'home_chores' and entry.home_id is not null then
  item := jsonb_set(item, '{people}', (select jsonb_agg(case when p->>'user_id' is null
     or exists(select 1 from public.home_members m where m.home_id = entry.home_id and m.user_id = (p->>'user_id')::uuid) then p else p - 'user_id' end order by n)
   from jsonb_array_elements(item->'people') with ordinality x(p, n)));
 end if;
 -- Ricorrenze: la persona festeggiata resta collegata solo se è ancora nella casa.
 if entry.source_table = 'home_occasions' and item->>'about_user' is not null
    and (entry.home_id is null or not exists(select 1 from public.home_members m where m.home_id = entry.home_id and m.user_id = (item->>'about_user')::uuid)) then
  item := item || '{"about_user":null}'::jsonb;
 end if;
 perform private.v83_insert(entry.source_table, item);
 for child in select value from jsonb_array_elements(cfg) loop
  for part in select value from jsonb_array_elements(coalesce(item->(child->>'as'), '[]'::jsonb)) loop
   execute format('select exists(select 1 from public.%I c where c.id = $1)', child->>'table') into found_row using (part->>'id')::uuid;
   if found_row then continue; end if;
   perform private.v83_insert(child->>'table', private.v83_clean_links(part || jsonb_build_object(child->>'key', entry.record_id), entry.user_id));
  end loop;
 end loop;
end $$;
revoke all on function private.v83_restore(public.home_recycle_bin) from public, anon, authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_occasions boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion'));

commit;
