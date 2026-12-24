-- Casa in Ordine: raccolta differenziata (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v78_annulla_inventario.sql. Rieseguibile.
--
-- - home_waste_rules: i ritiri del comune, uno per tipo di rifiuto (organico, carta, plastica, vetro,
--   secco…), con i giorni della settimana, ogni quante settimane (con una data di ritiro per contare
--   le settimane), le note (contenitore, orario) e il promemoria acceso o spento;
-- - home_waste_days: i giorni speciali: nessun ritiro (festivo, per un tipo o per tutti), ritiro
--   spostato a un altro giorno, ritiro in più e appuntamento per gli ingombranti (con le cose da buttare);
-- - user_alert_preferences: push_waste (notifiche della differenziata) e waste_hour, l'ora della sera
--   (17–23, ora di Roma) in cui arriva l'avviso «domani passa…»;
-- - user_alerts accetta il tipo 'waste'. Gli avvisi li manda ogni ora /api/cron/waste
--   (migrate_v79_cron_differenziata.sql), una volta sola per persona, spazio e giorno di ritiro.
-- Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono; nello spazio
-- personale solo l'autore. Un giorno speciale può citare solo un ritiro dello stesso spazio.
-- Limiti: 30 ritiri e 500 giorni speciali per spazio.
begin;

create table if not exists public.home_waste_rules (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 kind text not null default 'other' check (kind in ('organic','paper','plastic','glass','residual','metal','green','diapers','other')),
 label text not null default '' check (char_length(label) <= 60),
 weekdays smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
 every_weeks smallint not null default 1 check (every_weeks between 1 and 4),
 start_on date,
 notes text not null default '' check (char_length(notes) <= 300),
 remind boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (every_weeks = 1 or start_on is not null),
 check (kind <> 'other' or char_length(btrim(label)) >= 2)
);
create index if not exists idx_home_waste_rules_home on public.home_waste_rules(home_id) where home_id is not null;
create index if not exists idx_home_waste_rules_user on public.home_waste_rules(user_id) where home_id is null;
create index if not exists idx_home_waste_rules_remind on public.home_waste_rules(id) where remind;
comment on table public.home_waste_rules is 'Raccolta differenziata: giorni di ritiro per tipo di rifiuto.';

create table if not exists public.home_waste_days (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 type text not null check (type in ('skip','move','extra','bulky')),
 rule_id uuid references public.home_waste_rules(id) on delete cascade,
 on_date date not null,
 to_date date,
 notes text not null default '' check (char_length(notes) <= 300),
 remind boolean not null default true,
 done boolean not null default false,
 created_at timestamptz not null default now(),
 check ((type = 'move') = (to_date is not null)),
 check (to_date is null or to_date <> on_date),
 check (type not in ('move','extra') or rule_id is not null),
 check (type <> 'bulky' or rule_id is null)
);
create index if not exists idx_home_waste_days_home on public.home_waste_days(home_id, on_date) where home_id is not null;
create index if not exists idx_home_waste_days_user on public.home_waste_days(user_id, on_date) where home_id is null;
create index if not exists idx_home_waste_days_rule on public.home_waste_days(rule_id) where rule_id is not null;
create index if not exists idx_home_waste_days_on on public.home_waste_days(on_date);
create index if not exists idx_home_waste_days_to on public.home_waste_days(to_date) where to_date is not null;
comment on table public.home_waste_days is 'Raccolta differenziata: giorni senza ritiro, ritiri spostati o in più, ingombranti.';

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_waste boolean not null default true;
alter table public.user_alert_preferences add column if not exists waste_hour smallint not null default 20;
alter table public.user_alert_preferences drop constraint if exists user_alert_preferences_waste_hour_check;
alter table public.user_alert_preferences add constraint user_alert_preferences_waste_hour_check check (waste_hour between 17 and 23);
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste'));

-- ===== Data di modifica =====
create or replace function private.v79_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v79_touch() from public, anon, authenticated;
drop trigger if exists v79_waste_rules_touch on public.home_waste_rules;
create trigger v79_waste_rules_touch before update on public.home_waste_rules for each row execute function private.v79_touch();

-- ===== Limiti =====
create or replace function private.v79_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_table_name = 'home_waste_rules' then
  perform pg_advisory_xact_lock(hashtextextended('v79_rules:' || coalesce(new.home_id, new.user_id)::text, 0));
  if (select count(*) from public.home_waste_rules r
      where case when new.home_id is null then r.home_id is null and r.user_id = new.user_id else r.home_id = new.home_id end) >= 30 then
   raise exception 'Ci sono già 30 ritiri in questo spazio.' using errcode = 'P0001';
  end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('v79_days:' || coalesce(new.home_id, new.user_id)::text, 0));
  if (select count(*) from public.home_waste_days d
      where case when new.home_id is null then d.home_id is null and d.user_id = new.user_id else d.home_id = new.home_id end) >= 500 then
   raise exception 'Ci sono già 500 giorni speciali in questo spazio.' using errcode = 'P0001';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v79_limit() from public, anon, authenticated;
drop trigger if exists v79_waste_rules_limit on public.home_waste_rules;
create trigger v79_waste_rules_limit before insert on public.home_waste_rules for each row execute function private.v79_limit();
drop trigger if exists v79_waste_days_limit on public.home_waste_days;
create trigger v79_waste_days_limit before insert on public.home_waste_days for each row execute function private.v79_limit();

-- ===== Collegamenti dello stesso spazio =====
-- Un giorno speciale cita solo un ritiro dello stesso spazio (la stessa casa, o lo stesso spazio personale).
create or replace function private.v79_reference_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r_user uuid; r_home uuid;
begin
 if new.rule_id is not null then
  select r.user_id, r.home_id into r_user, r_home from public.home_waste_rules r where r.id = new.rule_id;
  if not found or not coalesce(case when new.home_id is null then r_home is null and r_user = new.user_id else r_home is not distinct from new.home_id end, false) then
   raise exception 'Il ritiro è di un altro spazio' using errcode = '23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v79_reference_guard() from public, anon, authenticated;
drop trigger if exists v79_waste_days_guard on public.home_waste_days;
create trigger v79_waste_days_guard before insert or update of rule_id, user_id, home_id on public.home_waste_days
 for each row execute function private.v79_reference_guard();

-- ===== Regole di accesso =====
do $$
declare t text;
begin
 foreach t in array array['home_waste_rules','home_waste_days'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v79_read on public.%I', t);
  execute format('drop policy if exists v79_insert on public.%I', t);
  execute format('drop policy if exists v79_update on public.%I', t);
  execute format('drop policy if exists v79_delete on public.%I', t);
  execute format('create policy v79_read on public.%I for select to authenticated using (private.v19_can_read(user_id, home_id))', t);
  execute format('create policy v79_insert on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id))', t);
  execute format('create policy v79_update on public.%I for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id))', t);
  execute format('create policy v79_delete on public.%I for delete to authenticated using (private.v19_can_edit(user_id, home_id))', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
 end loop;
end $$;
-- Si cambiano i contenuti, mai lo spazio (user_id, home_id) né il tipo del giorno speciale.
grant update (kind, label, weekdays, every_weeks, start_on, notes, remind) on public.home_waste_rules to authenticated;
grant update (rule_id, on_date, to_date, notes, remind, done) on public.home_waste_days to authenticated;
grant select, insert, update, delete on public.home_waste_rules, public.home_waste_days to service_role;

commit;
