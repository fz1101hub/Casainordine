-- Casa in Ordine: eventi di famiglia e bacheca (scelta dell'utente del 25 dicembre 2026, giro 14).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v93_guida_ospiti.sql. Rieseguibile.
--
-- - home_events: gli impegni di famiglia (una cena, una visita, un viaggio di più giorni), con ora, luogo, chi
--   partecipa e ogni quanto si ripetono; gli avvisi sono quelli di tutte le voci (tipo 'event');
-- - home_notes: la bacheca. Un messaggio breve per tutta la casa, che può restare in alto (pinned) e sparire da
--   solo dopo un giorno scelto (until_on). author è chi l'ha scritto: solo lui cambia il testo, e lo elimina lui
--   o il proprietario della casa. notified_at lo scrive il server quando ha avvisato gli altri (tipo 'note');
-- - home_note_reads: chi l'ha letto. Ognuno segna solo la propria lettura, anche chi in casa può solo leggere;
-- - private.v94_bin_rules: da qui in poi le regole del cestino delle tabelle nuove stanno in questa funzione, che
--   private.v88_bin_config guarda quando non conosce una tabella: una migrazione nuova non le riscrive tutte.
-- Accesso come le altre voci: i membri della casa leggono, proprietario ed editor scrivono.
-- Limiti: 500 eventi e 200 messaggi per spazio.
begin;

create table if not exists public.home_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 2 and 120),
 on_date date not null,
 until_on date,
 at_time time,
 ends_time time,
 place text not null default '' check (char_length(place) <= 160),
 people text[] not null default '{}'::text[],
 repeats text not null default 'none' check (repeats in ('none','week','biweek','month','year')),
 repeat_until date,
 remind_days smallint default 1 check (remind_days is null or remind_days between 0 and 14),
 notes text not null default '' check (char_length(notes) <= 1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (cardinality(people) <= 12 and array_position(people, null) is null and char_length(array_to_string(people, '')) <= 480),
 -- Un evento di più giorni non si ripete; uno che si ripete dura un giorno.
 check (until_on is null or (repeats = 'none' and until_on >= on_date and until_on <= on_date + 60)),
 check (repeat_until is null or (repeats <> 'none' and repeat_until >= on_date)),
 check (ends_time is null or (at_time is not null and (ends_time > at_time or coalesce(until_on > on_date, false))))
);
create index if not exists idx_home_events_home on public.home_events(home_id, on_date) where home_id is not null;
create index if not exists idx_home_events_user on public.home_events(user_id, on_date);
create index if not exists idx_home_events_day on public.home_events(on_date) where remind_days is not null;
comment on table public.home_events is 'Eventi di famiglia: impegni con ora, luogo, chi partecipa e ripetizione.';

create table if not exists public.home_notes (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 author uuid default auth.uid() references auth.users(id) on delete set null,
 body text not null check (char_length(btrim(body)) between 1 and 600),
 pinned boolean not null default false,
 until_on date,
 notified_at timestamptz,
 edited_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_notes_home on public.home_notes(home_id, created_at desc) where home_id is not null;
create index if not exists idx_home_notes_user on public.home_notes(user_id);
create index if not exists idx_home_notes_author on public.home_notes(author);
create index if not exists idx_home_notes_waiting on public.home_notes(created_at) where notified_at is null and home_id is not null;
comment on table public.home_notes is 'Bacheca: messaggi brevi per tutta la casa.';

create table if not exists public.home_note_reads (
 id uuid primary key default gen_random_uuid(),
 note_id uuid not null references public.home_notes(id) on delete cascade,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 read_at timestamptz not null default now(),
 unique (note_id, user_id)
);
create index if not exists idx_home_note_reads_user on public.home_note_reads(user_id);
comment on table public.home_note_reads is 'Bacheca: chi ha letto un messaggio.';

-- ===== Controlli =====
create or replace function private.v94_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v94_touch() from public, anon, authenticated;
drop trigger if exists v94_touch on public.home_events;
create trigger v94_touch before update on public.home_events for each row execute function private.v94_touch();

-- Il testo lo cambia solo chi l'ha scritto; gli altri possono metterlo in alto o dargli una scadenza.
create or replace function private.v94_note_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.body is distinct from old.body then
  if (select auth.uid()) is not null and old.author is distinct from (select auth.uid()) then
   raise exception 'Il testo lo cambia solo chi ha scritto il messaggio' using errcode = '42501';
  end if;
  new.edited_at := now();
 end if;
 return new;
end $$;
revoke all on function private.v94_note_guard() from public, anon, authenticated;
drop trigger if exists v94_note_guard on public.home_notes;
create trigger v94_note_guard before update on public.home_notes for each row execute function private.v94_note_guard();

create or replace function private.v94_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; most int := case tg_table_name when 'home_events' then 500 else 200 end;
begin
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(new.home_id, new.user_id)::text, 0));
 execute format('select count(*) from public.%I x where case when $1 is null then x.home_id is null and x.user_id = $2 else x.home_id = $1 end', tg_table_name) into n using new.home_id, new.user_id;
 if n >= most then
  raise exception '%', case tg_table_name when 'home_events' then 'Ci sono già 500 eventi in questo spazio: elimina quelli vecchi.' else 'Ci sono già 200 messaggi in bacheca: elimina quelli vecchi.' end using errcode = 'P0001';
 end if;
 return new;
end $$;
revoke all on function private.v94_limit() from public, anon, authenticated;

create or replace function private.v94_note_access(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_notes n where n.id = target and private.v19_can_read(n.user_id, n.home_id))
$$;
revoke all on function private.v94_note_access(uuid) from public, anon;
grant execute on function private.v94_note_access(uuid) to authenticated, service_role;

-- Un messaggio lo elimina chi l'ha scritto, o il proprietario della casa.
create or replace function private.v94_note_delete(p_author uuid, p_user uuid, p_home uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select private.v19_can_edit(p_user, p_home) and (p_home is null or p_author = (select auth.uid()) or exists(select 1 from public.homes h where h.id = p_home and h.owner_id = (select auth.uid())))
$$;
revoke all on function private.v94_note_delete(uuid, uuid, uuid) from public, anon;
grant execute on function private.v94_note_delete(uuid, uuid, uuid) to authenticated, service_role;

do $$
declare t text;
begin
 foreach t in array array['home_events','home_notes'] loop
  execute format('drop trigger if exists v94_limit on public.%I', t);
  execute format('create trigger v94_limit before insert on public.%I for each row execute function private.v94_limit()', t);
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
 end loop;
 foreach t in array array['home_events','home_notes','home_note_reads'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v94_read on public.%I', t);
  execute format('drop policy if exists v94_insert on public.%I', t);
  execute format('drop policy if exists v94_update on public.%I', t);
  execute format('drop policy if exists v94_delete on public.%I', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
create policy v94_read on public.home_events for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v94_insert on public.home_events for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v94_update on public.home_events for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v94_delete on public.home_events for delete to authenticated using (private.v19_can_edit(user_id, home_id));
create policy v94_read on public.home_notes for select to authenticated using (private.v19_can_read(user_id, home_id));
-- author vuoto: un messaggio di un'altra persona, rimesso da un backup.
create policy v94_insert on public.home_notes for insert to authenticated with check (user_id = (select auth.uid()) and (author is null or author = (select auth.uid())) and private.v19_can_edit(user_id, home_id));
create policy v94_update on public.home_notes for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v94_delete on public.home_notes for delete to authenticated using (private.v94_note_delete(author, user_id, home_id));
create policy v94_read on public.home_note_reads for select to authenticated using (private.v94_note_access(note_id));
create policy v94_insert on public.home_note_reads for insert to authenticated with check (user_id = (select auth.uid()) and private.v94_note_access(note_id));
create policy v94_delete on public.home_note_reads for delete to authenticated using (user_id = (select auth.uid()));
grant update (title, on_date, until_on, at_time, ends_time, place, people, repeats, repeat_until, remind_days, notes) on public.home_events to authenticated;
grant update (body, pinned, until_on) on public.home_notes to authenticated;
-- Quando gli altri sono stati avvisati lo scrive solo il server.
revoke insert on public.home_notes from authenticated;
grant insert (id, user_id, home_id, author, body, pinned, until_on, created_at) on public.home_notes to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_events boolean not null default true;
alter table public.user_alert_preferences add column if not exists push_notes boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note'));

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
  'home_guides','home_guide_items','home_events','home_notes'));

-- Regole delle tabelle nate dalla v94 in poi.
create or replace function private.v94_bin_rules(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_events' then $j${}$j$::jsonb
  when 'home_notes' then $j${"children":[{"table":"home_note_reads","key":"note_id","as":"reads"}]}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;
-- v88_bin_config resta com'era (l'ultima versione intera è nella v93); per le altre tabelle guarda qui.
do $do$
declare src text; ending text := E'\n end\n';
begin
 select prosrc into strict src from pg_proc where oid = 'private.v88_bin_config(text)'::regprocedure;
 if strpos(src, 'v94_bin_rules') = 0 then
  if right(src, length(ending)) <> ending then raise exception 'Regole del cestino diverse da quelle attese'; end if;
  execute format('create or replace function private.v88_bin_config(tab text) returns jsonb language sql immutable set search_path = '''' as %L', left(src, -length(ending)) || E'\n  else private.v94_bin_rules(tab)' || ending);
 end if;
end $do$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

commit;
