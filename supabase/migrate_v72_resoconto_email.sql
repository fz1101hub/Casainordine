-- Casa in Ordine: il resoconto dell'anno per email a inizio gennaio (1° dicembre 2026, sera).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v71_bollette_care.sql. Rieseguibile.
--
-- - profiles.year_report_email: la persona può spegnerlo (Impostazioni o collegamento nell'email).
-- - year_report_log: chi l'ha già ricevuto per quell'anno (il lavoro di ogni giorno lo manda dal 2 al
--   10 gennaio e non due volte). Solo il server la legge e la scrive.
-- - user_alerts accetta «year_report» (avviso nell'app e notifica, con l'interruttore dei riepiloghi).
begin;

alter table public.profiles add column if not exists year_report_email boolean not null default true;
grant update (year_report_email) on public.profiles to authenticated;

create table if not exists public.year_report_log (
 user_id uuid not null references auth.users(id) on delete cascade,
 year smallint not null check (year between 2000 and 2100),
 email_sent_at timestamptz,
 skipped boolean not null default false,
 created_at timestamptz not null default now(),
 primary key (user_id, year)
);
alter table public.year_report_log enable row level security;
revoke all on public.year_report_log from public, anon, authenticated;

alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report'));

commit;
