-- Casa in Ordine: esito dei lavori programmati (audit indipendente del 25 dicembre 2026, prestazioni e robustezza).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v97_audit_natale.sql. Rieseguibile.
--
-- Per ogni lavoro (giornaliero, posta, salute, sera, notifiche rinviate) quando è partito l'ultima volta e com'è
-- finito. La scrive e la legge solo il server (lib/cron-run.mjs); «Stato della configurazione» mostra l'esito, non i dettagli.
begin;
create table if not exists public.cron_runs(
 job text primary key check(job in ('daily','mail','health','waste','push')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 ok boolean,
 problems integer not null default 0 check(problems >= 0),
 detail text check(char_length(detail) <= 500),
 ms integer check(ms >= 0)
);
alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from public, anon, authenticated;
grant select, insert, update, delete on public.cron_runs to service_role;
commit;
