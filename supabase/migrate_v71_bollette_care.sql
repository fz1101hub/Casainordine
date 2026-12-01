-- Casa in Ordine: avviso «bolletta più cara del solito» (1° dicembre 2026, sera).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v70_indice_push_rinviate.sql. Rieseguibile.
--
-- - user_alerts accetta il tipo «bill_high» (lib/bill-high-alerts.mjs); la push segue l'interruttore
--   delle bollette (push_bills), quindi niente colonne nuove nelle preferenze.
-- - Il controllo di ogni giorno legge le bollette create negli ultimi giorni: un indice su created_at
--   evita di leggere tutta la tabella.
begin;

alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high'));

create index if not exists idx_bills_created_at on public.bills(created_at);

commit;
