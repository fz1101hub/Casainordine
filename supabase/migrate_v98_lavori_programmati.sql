-- Casa in Ordine: esito dei lavori programmati e attività di chi è uscito (audit indipendente del 25 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v97_audit_natale.sql. Rieseguibile.
--
-- Per ogni lavoro (giornaliero, posta, salute, sera, notifiche rinviate) quando è partito l'ultima volta e com'è
-- finito. La scrive e la legge solo il server (lib/cron-run.mjs); «Stato della configurazione» mostra l'esito, non i dettagli.
begin;
-- ===== 1. Esito dei lavori programmati =====
create table if not exists public.cron_runs(
 job text primary key check(job in ('daily','mail','health','waste','push')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 done_on date, -- l'ultimo giorno in cui è arrivato in fondo
 ok boolean,
 problems integer not null default 0 check(problems >= 0),
 detail text check(char_length(detail) <= 500),
 ms integer check(ms >= 0)
);
alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from public, anon, authenticated;
grant select, insert, update, delete on public.cron_runs to service_role;

-- ===== 2. Attività assegnate a chi non è più nella casa =====
create or replace function private.v41_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'DELETE' then
  if exists(select 1 from public.homes h where h.id = old.home_id and h.owner_id <> old.user_id) then
   insert into public.home_former_members(home_id, user_id, display_name, left_at)
   values (old.home_id, old.user_id, nullif(left(split_part(coalesce(old.email, ''), '@', 1), 120), ''), now())
   on conflict (home_id, user_id) do update
    set display_name = coalesce(excluded.display_name, public.home_former_members.display_name), left_at = excluded.left_at;
   -- v9.7: con un invito rimasto aperto rientrerebbe da solo.
   delete from public.home_invites i where i.home_id = old.home_id and i.email = lower(old.email) and i.claimed_at is null;
   delete from public.home_vacation_shares s where s.home_id = old.home_id and s.created_by = old.user_id;
   -- v9.7: nei turni resta con il solo nome, come una persona senza account: l'avviso va a chi può farla.
   update public.home_chores c set people = (select jsonb_agg(case when p.value->>'user_id' is null
      or exists(select 1 from public.home_members m where m.home_id = c.home_id and m.user_id = (p.value->>'user_id')::uuid) then p.value else p.value - 'user_id' end order by p.ordinality)
     from jsonb_array_elements(c.people) with ordinality p)
    where c.home_id = old.home_id and c.people @> jsonb_build_array(jsonb_build_object('user_id', old.user_id));
   -- v9.8: le attività ancora da fare di chi è uscito restano senza persona: con il suo nome nessuno poteva più segnarle o
   -- modificarle. Quelle fatte restano com'erano.
   update public.house_tasks t set assigned_to = null where t.home_id = old.home_id and t.assigned_to = old.user_id and t.done_at is null;
  end if;
  return old;
 end if;
 if tg_op = 'UPDATE' then
  if new.role = 'viewer' then delete from public.home_vacation_shares s where s.home_id = new.home_id and s.created_by = new.user_id; end if;
  return new;
 end if;
 delete from public.home_former_members where home_id = new.home_id and user_id = new.user_id;
 return new;
end $$;
revoke all on function private.v41_member_left() from public, anon, authenticated;
update public.house_tasks t set assigned_to = null
 where t.home_id is not null and t.assigned_to is not null and t.done_at is null and not exists(select 1 from public.home_members m where m.home_id = t.home_id and m.user_id = t.assigned_to);
commit;
