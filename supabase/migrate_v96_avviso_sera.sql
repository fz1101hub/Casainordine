-- Casa in Ordine: avviso della sera (scelta dell'utente del 25 dicembre 2026, giro 14).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v95_tessere_buoni.sql. Rieseguibile.
--
-- - user_alert_preferences.evening_hour: l'ora (dalle 17 alle 23, di Roma) di una sola notifica con quello che
--   serve domani in tutte le proprie case; vuota se non la si vuole. Chi la sceglie non riceve a parte
--   l'avviso della differenziata, che è già compreso;
-- - il tipo di avviso 'evening'. La manda il giro di ogni ora di /api/cron/waste, che c'è già (v79):
--   non serve un altro lavoro programmato.
begin;

alter table public.user_alert_preferences add column if not exists evening_hour smallint;
alter table public.user_alert_preferences drop constraint if exists user_alert_preferences_evening_hour_check;
alter table public.user_alert_preferences add constraint user_alert_preferences_evening_hour_check check (evening_hour is null or evening_hour between 17 and 23);
comment on column public.user_alert_preferences.evening_hour is 'Ora dell''avviso della sera con quello che serve domani; vuota: nessun avviso.';
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food','occasion','condo','allowance','loan','school','event','note','voucher','evening'));

commit;
