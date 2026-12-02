-- Casa in Ordine: fine del prezzo bloccato nei contratti (2 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v73_prezzo_unitario.sql. Rieseguibile.
--
-- Molte offerte di luce e gas hanno il prezzo bloccato per 12 o 24 mesi: dopo, il fornitore può
-- cambiarlo. In «Contratti e tariffe» si scrive la data in cui finisce; il lavoro giornaliero avvisa 60
-- giorni prima, una volta sola per contratto e data (avviso «price_lock», notifica con l'interruttore
-- dei contratti), con il collegamento al Portale Offerte dell'ARERA per confrontare.
-- La colonna nuova ha gli stessi permessi della tabella (regole di accesso della v19 invariate).
begin;

alter table public.home_contracts add column if not exists price_locked_until date;
alter table public.home_contracts drop constraint if exists home_contracts_price_locked_until_check;
alter table public.home_contracts add constraint home_contracts_price_locked_until_check
 check (price_locked_until is null or price_locked_until between date '2000-01-01' and date '2100-12-31');

-- Nuovo tipo di avviso (stesso elenco della v72 più «price_lock»).
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock'));

-- Per il lavoro giornaliero: contratti con il prezzo bloccato che finisce nei prossimi giorni.
create index if not exists idx_home_contracts_price_locked_until on public.home_contracts(price_locked_until) where price_locked_until is not null;

commit;
