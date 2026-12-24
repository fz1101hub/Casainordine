-- Casa in Ordine: colf, babysitter e badanti (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v80_turni_faccende.sql. Rieseguibile.
--
-- - home_workers: chi lavora per la famiglia (colf, babysitter, badante…), con la paga oraria o mensile
--   concordata, le ore settimanali, l'inizio e la fine del rapporto, il codice del rapporto INPS e il
--   promemoria dei contributi;
-- - home_worker_entries: ore lavorate (hours), stipendi pagati (pay, con il mese o «YYYY-13» per la
--   tredicesima) e contributi INPS versati (inps, con il trimestre «YYYY-Qn»), con la ricevuta
--   dell'archivio dello stesso spazio. L'app non calcola i contributi: si segnano quelli pagati.
-- - user_alert_preferences.push_staff e il tipo di avviso 'staff': i contributi del trimestre da pagare
--   (entro il 10 del mese dopo, dieci giorni prima) e la tredicesima a dicembre, finché non sono segnati.
-- Accesso come le altre voci della casa: i membri leggono, proprietario ed editor scrivono; le voci
-- seguono il loro collaboratore. Limiti: 20 collaboratori per spazio, 5000 voci per collaboratore.
begin;

create table if not exists public.home_workers (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 home_id uuid references public.homes(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 2 and 80),
 role text not null default 'cleaner' check (role in ('cleaner','babysitter','carer','other')),
 pay_type text not null default 'hourly' check (pay_type in ('hourly','monthly')),
 pay_cents integer check (pay_cents is null or pay_cents between 1 and 10000000),
 weekly_hours numeric(5,2) check (weekly_hours is null or weekly_hours > 0 and weekly_hours <= 80),
 started_on date,
 ended_on date,
 inps_code text not null default '' check (char_length(inps_code) <= 30),
 remind boolean not null default true,
 notes text not null default '' check (char_length(notes) <= 500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ended_on is null or started_on is null or ended_on >= started_on)
);
create index if not exists idx_home_workers_home on public.home_workers(home_id) where home_id is not null;
create index if not exists idx_home_workers_user on public.home_workers(user_id) where home_id is null;
create index if not exists idx_home_workers_remind on public.home_workers(id) where remind;
comment on table public.home_workers is 'Colf, babysitter e badanti: rapporto di lavoro domestico della famiglia.';

create table if not exists public.home_worker_entries (
 id uuid primary key default gen_random_uuid(),
 worker_id uuid not null references public.home_workers(id) on delete cascade,
 created_by uuid default auth.uid() references auth.users(id) on delete set null,
 kind text not null check (kind in ('hours','pay','inps')),
 on_date date not null,
 hours numeric(6,2),
 amount_cents integer,
 period text,
 document_id uuid references public.home_documents(id) on delete set null,
 notes text not null default '' check (char_length(notes) <= 300),
 created_at timestamptz not null default now(),
 check (coalesce(case kind
  when 'hours' then hours > 0 and hours <= 24 and amount_cents is null and period is null
  when 'pay' then hours is null and amount_cents between 1 and 10000000 and period ~ '^\d{4}-(0[1-9]|1[0-3])$'
  else hours is null and amount_cents between 1 and 10000000 and period ~ '^\d{4}-Q[1-4]$' end, false))
);
create index if not exists idx_home_worker_entries_worker on public.home_worker_entries(worker_id, on_date desc);
create index if not exists idx_home_worker_entries_period on public.home_worker_entries(worker_id, kind, period) where period is not null;
create index if not exists idx_home_worker_entries_created_by on public.home_worker_entries(created_by);
create index if not exists idx_home_worker_entries_document on public.home_worker_entries(document_id) where document_id is not null;
comment on table public.home_worker_entries is 'Colf, babysitter e badanti: ore lavorate, stipendi pagati e contributi INPS versati.';

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_staff boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff'));

-- ===== Data di modifica =====
create or replace function private.v81_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function private.v81_touch() from public, anon, authenticated;
drop trigger if exists v81_workers_touch on public.home_workers;
create trigger v81_workers_touch before update on public.home_workers for each row execute function private.v81_touch();

-- ===== Limiti =====
create or replace function private.v81_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new);
begin
 if tg_table_name = 'home_workers' then
  perform pg_advisory_xact_lock(hashtextextended('v81_workers:' || coalesce(j->>'home_id', j->>'user_id'), 0));
  if (select count(*) from public.home_workers w
      where case when j->>'home_id' is null then w.home_id is null and w.user_id = (j->>'user_id')::uuid else w.home_id = (j->>'home_id')::uuid end) >= 20 then
   raise exception 'Ci sono già 20 collaboratori in questo spazio.' using errcode = 'P0001';
  end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('v81_entries:' || (j->>'worker_id'), 0));
  if (select count(*) from public.home_worker_entries e where e.worker_id = (j->>'worker_id')::uuid) >= 5000 then
   raise exception 'Il registro di questo collaboratore è pieno (5000 voci).' using errcode = 'P0001';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.v81_limit() from public, anon, authenticated;
drop trigger if exists v81_workers_limit on public.home_workers;
create trigger v81_workers_limit before insert on public.home_workers for each row execute function private.v81_limit();
drop trigger if exists v81_entries_limit on public.home_worker_entries;
create trigger v81_entries_limit before insert on public.home_worker_entries for each row execute function private.v81_limit();

-- ===== Ricevuta dello stesso spazio =====
create or replace function private.v81_document_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o_user uuid; o_home uuid; r_user uuid; r_home uuid;
begin
 if new.document_id is null then return new; end if;
 select w.user_id, w.home_id into o_user, o_home from public.home_workers w where w.id = new.worker_id;
 if not found then raise exception 'Collaboratore non trovato' using errcode = '23503'; end if;
 select d.user_id, d.home_id into r_user, r_home from public.home_documents d where d.id = new.document_id;
 if not found or not coalesce(case when o_home is null then r_home is null and r_user = o_user else r_home is not distinct from o_home end, false) then
  raise exception 'La ricevuta è di un altro spazio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v81_document_guard() from public, anon, authenticated;
drop trigger if exists v81_entries_document on public.home_worker_entries;
create trigger v81_entries_document before insert or update of document_id, worker_id on public.home_worker_entries
 for each row execute function private.v81_document_guard();

-- Chi può vedere (write=false) o modificare (write=true) un collaboratore, e quindi le sue voci.
create or replace function private.v81_worker_access(target uuid, write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_workers w where w.id = target
  and case when write then private.v19_can_edit(w.user_id, w.home_id) else private.v19_can_read(w.user_id, w.home_id) end)
$$;
revoke all on function private.v81_worker_access(uuid, boolean) from public, anon;
grant execute on function private.v81_worker_access(uuid, boolean) to authenticated, service_role;

-- ===== Regole di accesso =====
alter table public.home_workers enable row level security;
drop policy if exists v81_read on public.home_workers;
drop policy if exists v81_insert on public.home_workers;
drop policy if exists v81_update on public.home_workers;
drop policy if exists v81_delete on public.home_workers;
create policy v81_read on public.home_workers for select to authenticated using (private.v19_can_read(user_id, home_id));
create policy v81_insert on public.home_workers for insert to authenticated with check (user_id = (select auth.uid()) and private.v19_can_edit(user_id, home_id));
create policy v81_update on public.home_workers for update to authenticated using (private.v19_can_edit(user_id, home_id)) with check (private.v19_can_edit(user_id, home_id));
create policy v81_delete on public.home_workers for delete to authenticated using (private.v19_can_edit(user_id, home_id));
revoke all on public.home_workers from anon, authenticated;
grant select, insert, delete on public.home_workers to authenticated;
grant update (name, role, pay_type, pay_cents, weekly_hours, started_on, ended_on, inps_code, remind, notes) on public.home_workers to authenticated;

alter table public.home_worker_entries enable row level security;
drop policy if exists v81_read on public.home_worker_entries;
drop policy if exists v81_insert on public.home_worker_entries;
drop policy if exists v81_update on public.home_worker_entries;
drop policy if exists v81_delete on public.home_worker_entries;
create policy v81_read on public.home_worker_entries for select to authenticated using (private.v81_worker_access(worker_id, false));
create policy v81_insert on public.home_worker_entries for insert to authenticated with check (created_by = (select auth.uid()) and private.v81_worker_access(worker_id, true));
create policy v81_update on public.home_worker_entries for update to authenticated using (private.v81_worker_access(worker_id, true)) with check (private.v81_worker_access(worker_id, true));
create policy v81_delete on public.home_worker_entries for delete to authenticated using (private.v81_worker_access(worker_id, true));
revoke all on public.home_worker_entries from anon, authenticated;
grant select, insert, delete on public.home_worker_entries to authenticated;
grant update (on_date, hours, amount_cents, period, document_id, notes) on public.home_worker_entries to authenticated;
grant select, insert, update, delete on public.home_workers, public.home_worker_entries to service_role;

commit;
