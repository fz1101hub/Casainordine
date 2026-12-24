-- Casa in Ordine: condominio (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v85_compleanni.sql. Rieseguibile.
--
-- - home_condos: il condominio con i contatti dell'amministratore e i millesimi, uno per tabella
--   ([{"name":"Proprietà","value":85.32,"total":1000}], al massimo 12);
-- - home_condo_meetings: le assemblee (prima e seconda convocazione, luogo, ordine del giorno, se si va o
--   si dà una delega), il promemoria e il verbale (testo, giorno in cui è arrivato, file in Archivio);
-- - home_condo_decisions: decisioni e lavori approvati, con il voto dato, l'importo, la propria parte, i
--   tempi e le rate (un impegno di «Rate e scadenze», payment_plans).
-- Assemblee e decisioni hanno lo spazio del loro condominio: lo scrive il database. Accesso come le altre
-- voci: i membri leggono, proprietario ed editor scrivono. Limiti: 10 condomini per spazio, 300 assemblee
-- e 500 decisioni per condominio.
-- user_alert_preferences.push_condo e il tipo di avviso 'condo' (lavoro giornaliero).
begin;

create table if not exists public.home_condos (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 2 and 120),
 address text not null default '' check (char_length(address) <= 200),
 tax_code text not null default '' check (char_length(tax_code) <= 16),
 admin_name text not null default '' check (char_length(admin_name) <= 120),
 admin_phone text not null default '' check (char_length(admin_phone) <= 40),
 admin_email text not null default '' check (char_length(admin_email) <= 160),
 admin_pec text not null default '' check (char_length(admin_pec) <= 160),
 admin_hours text not null default '' check (char_length(admin_hours) <= 200),
 shares jsonb not null default '[]'::jsonb,
 notes text not null default '' check (char_length(notes) <= 1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists idx_home_condos_home on public.home_condos(home_id) where home_id is not null;
create index if not exists idx_home_condos_user on public.home_condos(user_id) where home_id is null;
comment on table public.home_condos is 'Condominio: contatti dell''amministratore e millesimi.';

create table if not exists public.home_condo_meetings (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 condo_id uuid not null references public.home_condos(id) on delete cascade,
 kind text not null default 'ordinary' check (kind in ('ordinary','extraordinary')),
 first_on date not null,
 first_time time,
 second_on date,
 second_time time,
 place text not null default '' check (char_length(place) <= 200),
 agenda text not null default '' check (char_length(agenda) <= 3000),
 attendance text not null default 'undecided' check (attendance in ('undecided','going','proxy','absent')),
 proxy_to text not null default '' check (char_length(proxy_to) <= 80),
 remind_days smallint default 3 check (remind_days is null or remind_days between 0 and 30),
 minutes text not null default '' check (char_length(minutes) <= 8000),
 minutes_on date,
 document_id uuid references public.home_documents(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 -- La seconda convocazione è in un giorno successivo alla prima (art. 66 disp. att. c.c.).
 check (second_on is null or second_on > first_on)
);
create index if not exists idx_home_condo_meetings_condo on public.home_condo_meetings(condo_id, first_on desc);
create index if not exists idx_home_condo_meetings_home on public.home_condo_meetings(home_id) where home_id is not null;
create index if not exists idx_home_condo_meetings_user on public.home_condo_meetings(user_id) where home_id is null;
create index if not exists idx_home_condo_meetings_document on public.home_condo_meetings(document_id) where document_id is not null;
comment on table public.home_condo_meetings is 'Condominio: assemblee con ordine del giorno, partecipazione e verbale.';

create table if not exists public.home_condo_decisions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 condo_id uuid not null references public.home_condos(id) on delete cascade,
 meeting_id uuid references public.home_condo_meetings(id) on delete set null,
 kind text not null default 'decision' check (kind in ('decision','work')),
 title text not null check (char_length(btrim(title)) between 2 and 160),
 decided_on date not null,
 vote text check (vote is null or vote in ('favor','against','abstained','absent')),
 status text not null default 'approved' check (status in ('approved','in_progress','done','cancelled')),
 total_cents bigint check (total_cents is null or total_cents between 1 and 100000000000),
 share_table text not null default '' check (char_length(share_table) <= 40),
 share_cents integer check (share_cents is null or share_cents between 0 and 1000000000),
 starts_on date,
 ends_on date,
 contractor text not null default '' check (char_length(contractor) <= 120),
 notes text not null default '' check (char_length(notes) <= 1500),
 plan_id uuid references public.payment_plans(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists idx_home_condo_decisions_condo on public.home_condo_decisions(condo_id, decided_on desc);
create index if not exists idx_home_condo_decisions_meeting on public.home_condo_decisions(meeting_id) where meeting_id is not null;
create index if not exists idx_home_condo_decisions_plan on public.home_condo_decisions(plan_id) where plan_id is not null;
create index if not exists idx_home_condo_decisions_home on public.home_condo_decisions(home_id) where home_id is not null;
create index if not exists idx_home_condo_decisions_user on public.home_condo_decisions(user_id) where home_id is null;
comment on table public.home_condo_decisions is 'Condominio: decisioni e lavori approvati, con la propria parte e le rate.';

create or replace function private.v86_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v86_touch() from public, anon, authenticated;

-- Millesimi: nome, valore e totale della tabella, senza doppioni.
create or replace function private.v86_condo_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s jsonb; names text[] := '{}'; label text;
begin
 if new.shares is null or jsonb_typeof(new.shares) <> 'array' or jsonb_array_length(new.shares) > 12 then
  raise exception 'Millesimi non validi (al massimo 12 tabelle)' using errcode = '23514';
 end if;
 for s in select e.value from jsonb_array_elements(new.shares) e loop
  if jsonb_typeof(s) <> 'object' or exists(select 1 from jsonb_object_keys(s) k where k not in ('name','value','total'))
     or coalesce(jsonb_typeof(s->'name'), '') <> 'string' or coalesce(jsonb_typeof(s->'value'), '') <> 'number' or coalesce(jsonb_typeof(s->'total'), '') <> 'number' then
   raise exception 'Ogni tabella dei millesimi ha un nome, il tuo valore e il totale' using errcode = '23514';
  end if;
  label := btrim(s->>'name');
  if char_length(label) not between 1 and 40 or lower(label) = any(names) then raise exception 'Nome della tabella dei millesimi mancante o ripetuto' using errcode = '23514'; end if;
  names := names || lower(label);
  if (s->>'value')::numeric <= 0 or (s->>'total')::numeric <= 0 or (s->>'value')::numeric > (s->>'total')::numeric or (s->>'total')::numeric > 1000000 then
   raise exception 'I tuoi millesimi stanno tra zero e il totale della tabella' using errcode = '23514';
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.v86_condo_guard() from public, anon, authenticated;
drop trigger if exists v86_condos_guard on public.home_condos;
create trigger v86_condos_guard before insert or update of shares on public.home_condos for each row execute function private.v86_condo_guard();

-- Assemblee e decisioni: lo spazio è quello del condominio; verbale, assemblea e rate dello stesso spazio.
create or replace function private.v86_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare condo public.home_condos; j jsonb := to_jsonb(new); target uuid;
begin
 select * into condo from public.home_condos c where c.id = new.condo_id;
 if not found then raise exception 'Condominio non trovato' using errcode = '23503'; end if;
 if tg_op = 'UPDATE' and new.condo_id <> old.condo_id then raise exception 'La voce resta nel suo condominio' using errcode = '42501'; end if;
 if new.home_id is distinct from condo.home_id or (condo.home_id is null and new.user_id <> condo.user_id) then
  raise exception 'La voce sta nello stesso spazio del suo condominio' using errcode = '42501';
 end if;
 target := (j->>'document_id')::uuid;
 if target is not null and not exists(select 1 from public.home_documents d where d.id = target and d.home_id is not distinct from condo.home_id and (condo.home_id is not null or d.user_id = condo.user_id)) then
  raise exception 'Il documento non è in questo spazio' using errcode = '42501';
 end if;
 target := (j->>'meeting_id')::uuid;
 if target is not null and not exists(select 1 from public.home_condo_meetings m where m.id = target and m.condo_id = new.condo_id) then
  raise exception 'L''assemblea non è di questo condominio' using errcode = '42501';
 end if;
 target := (j->>'plan_id')::uuid;
 if target is not null and not exists(select 1 from public.payment_plans p where p.id = target and p.home_id is not distinct from condo.home_id and (condo.home_id is not null or p.user_id = condo.user_id)) then
  raise exception 'Le rate non sono in questo spazio' using errcode = '42501';
 end if;
 return new;
end $$;
revoke all on function private.v86_child_guard() from public, anon, authenticated;
drop trigger if exists v86_meetings_guard on public.home_condo_meetings;
create trigger v86_meetings_guard before insert or update of condo_id, document_id on public.home_condo_meetings for each row execute function private.v86_child_guard();
drop trigger if exists v86_decisions_guard on public.home_condo_decisions;
create trigger v86_decisions_guard before insert or update of condo_id, meeting_id, plan_id on public.home_condo_decisions for each row execute function private.v86_child_guard();

create or replace function private.v86_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); n int;
begin
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'condo_id', j->>'home_id', j->>'user_id'), 0));
 if tg_table_name = 'home_condos' then
  select count(*) into n from public.home_condos c where case when j->>'home_id' is null then c.home_id is null and c.user_id = (j->>'user_id')::uuid else c.home_id = (j->>'home_id')::uuid end;
  if n >= 10 then raise exception 'Ci sono già 10 condomini in questo spazio.' using errcode = 'P0001'; end if;
 elsif tg_table_name = 'home_condo_meetings' then
  select count(*) into n from public.home_condo_meetings m where m.condo_id = (j->>'condo_id')::uuid;
  if n >= 300 then raise exception 'Ci sono già 300 assemblee per questo condominio.' using errcode = 'P0001'; end if;
 else
  select count(*) into n from public.home_condo_decisions d where d.condo_id = (j->>'condo_id')::uuid;
  if n >= 500 then raise exception 'Ci sono già 500 decisioni per questo condominio.' using errcode = 'P0001'; end if;
 end if;
 return new;
end $$;
revoke all on function private.v86_limit() from public, anon, authenticated;

do $$
declare t text;
begin
 foreach t in array array['home_condos','home_condo_meetings','home_condo_decisions'] loop
  execute format('drop trigger if exists v86_touch on public.%I', t);
  execute format('create trigger v86_touch before update on public.%I for each row execute function private.v86_touch()', t);
  execute format('drop trigger if exists v86_limit on public.%I', t);
  execute format('create trigger v86_limit before insert on public.%I for each row execute function private.v86_limit()', t);
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
  -- Regole di accesso.
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists v86_read on public.%I', t);
  execute format('drop policy if exists v86_insert on public.%I', t);
  execute format('drop policy if exists v86_update on public.%I', t);
  execute format('drop policy if exists v86_delete on public.%I', t);
  execute format('create policy v86_read on public.%I for select to authenticated using (private.v19_can_read(user_id, home_id))', t);
  execute format('create policy v86_insert on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id))', t);
  execute format('create policy v86_update on public.%I for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id))', t);
  execute format('create policy v86_delete on public.%I for delete to authenticated using (private.v19_can_edit(user_id, home_id))', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select, insert, delete on public.%I to authenticated', t);
  execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;
grant update (name, address, tax_code, admin_name, admin_phone, admin_email, admin_pec, admin_hours, shares, notes) on public.home_condos to authenticated;
grant update (kind, first_on, first_time, second_on, second_time, place, agenda, attendance, proxy_to, remind_days, minutes, minutes_on, document_id) on public.home_condo_meetings to authenticated;
grant update (meeting_id, kind, title, decided_on, vote, status, total_cents, share_table, share_cents, starts_on, ends_on, contractor, notes, plan_id) on public.home_condo_decisions to authenticated;

-- ===== Cestino e «Annulla» (meccanismo della v83) =====
alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets',
  'home_inventory_items','home_savings_goals','pagopa_notices',
  'home_waste_rules','home_waste_days','home_chores','home_workers','home_meals','home_occasions',
  'home_condos','home_condo_meetings','home_condo_decisions'));

create or replace function private.v83_bin_config(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_waste_rules' then '[{"table":"home_waste_days","key":"rule_id","as":"days"}]'::jsonb
  when 'home_waste_days' then '[]'::jsonb
  when 'home_chores' then '[{"table":"home_chore_log","key":"chore_id","as":"log"}]'::jsonb
  when 'home_workers' then '[{"table":"home_worker_entries","key":"worker_id","as":"entries"}]'::jsonb
  when 'home_meals' then '[]'::jsonb
  when 'home_occasions' then '[{"table":"home_gifts","key":"occasion_id","as":"gifts"},{"table":"home_gift_budgets","key":"occasion_id","as":"budgets"}]'::jsonb
  when 'home_condos' then '[{"table":"home_condo_meetings","key":"condo_id","as":"meetings"},{"table":"home_condo_decisions","key":"condo_id","as":"decisions"}]'::jsonb
  when 'home_condo_meetings' then '[]'::jsonb
  when 'home_condo_decisions' then '[]'::jsonb
 end
$$;
revoke all on function private.v83_bin_config(text) from public, anon, authenticated;

-- Collegamenti del condominio tolti nel frattempo.
create or replace function private.v86_clean_condo(item jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if item->>'meeting_id' is not null and not exists(select 1 from public.home_condo_meetings m where m.id = (item->>'meeting_id')::uuid) then item := item || '{"meeting_id":null}'::jsonb; end if;
 if item->>'plan_id' is not null and item ? 'condo_id' and not exists(select 1 from public.payment_plans p where p.id = (item->>'plan_id')::uuid) then item := item || '{"plan_id":null}'::jsonb; end if;
 return item;
end $$;
revoke all on function private.v86_clean_condo(jsonb) from public, anon, authenticated;

-- Come nella v85, con le decisioni collegate a un'assemblea.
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
 if tg_table_name = 'home_condo_meetings' then
  item := item || jsonb_build_object('decision_links', (select coalesce(jsonb_agg(d.id), '[]'::jsonb) from public.home_condo_decisions d where d.meeting_id = old.id));
 end if;
 insert into public.home_recycle_bin(user_id, home_id, source_table, record_id, snapshot, deleted_by, hidden_from)
 values (old.user_id, old.home_id, tg_table_name, old.id, item, uid, nullif(item->>'about_user', '')::uuid)
 on conflict (source_table, record_id) do update set deleted_at = now(), restored_at = null, snapshot = excluded.snapshot, deleted_by = excluded.deleted_by, hidden_from = excluded.hidden_from;
 insert into public.home_audit_log(user_id, home_id, actor_id, source_table, record_id, action, summary)
 values (old.user_id, old.home_id, uid, tg_table_name, old.id, 'DELETE',
  left(coalesce(nullif(btrim(item->>'title'), ''), nullif(btrim(item->>'label'), ''), nullif(btrim(item->>'name'), ''), 'Elemento'), 180));
 return old;
end $$;
revoke all on function private.v83_to_bin() from public, anon, authenticated;

-- Come nella v85, con il condominio.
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
 -- Condominio: assemblea, rate e verbale tolti nel frattempo restano vuoti; senza il condominio non si torna.
 if entry.source_table in ('home_condo_meetings','home_condo_decisions') and not exists(select 1 from public.home_condos c where c.id = (item->>'condo_id')::uuid) then
  raise exception 'Il condominio di questa voce non c''è più: ripristina prima il condominio';
 end if;
 item := private.v86_clean_condo(item);
 perform private.v83_insert(entry.source_table, item);
 -- Le decisioni prese in quell'assemblea, rimaste senza collegamento.
 if entry.source_table = 'home_condo_meetings' then
  update public.home_condo_decisions d set meeting_id = entry.record_id
   where d.meeting_id is null and d.condo_id = (item->>'condo_id')::uuid
     and d.id in (select (x.value#>>'{}')::uuid from jsonb_array_elements(coalesce(item->'decision_links', '[]'::jsonb)) x);
 end if;
 for child in select value from jsonb_array_elements(cfg) loop
  for part in select value from jsonb_array_elements(coalesce(item->(child->>'as'), '[]'::jsonb)) loop
   execute format('select exists(select 1 from public.%I c where c.id = $1)', child->>'table') into found_row using (part->>'id')::uuid;
   if found_row then continue; end if;
   perform private.v83_insert(child->>'table', private.v86_clean_condo(private.v83_clean_links(part || jsonb_build_object(child->>'key', entry.record_id), entry.user_id)));
  end loop;
 end loop;
end $$;
revoke all on function private.v83_restore(public.home_recycle_bin) from public, anon, authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_condo boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo'));

commit;
