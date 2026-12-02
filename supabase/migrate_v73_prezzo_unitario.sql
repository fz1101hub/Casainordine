-- Casa in Ordine: prezzo dell'energia dell'offerta nei contratti (1° dicembre 2026, sera tardi).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v72_resoconto_email.sql. Rieseguibile.
--
-- In «Contratti e tariffe» si può scrivere il prezzo dell'offerta per unità (per esempio 0,12 €/kWh o
-- 0,45 €/Smc, solo energia): «Quanto paghi al kWh e al Smc» lo mette accanto al costo medio delle
-- bollette (lib/unit-price.mjs). offer_price resta com'era (costo dell'offerta in euro, 2 decimali).
-- Le colonne nuove hanno gli stessi permessi della tabella (regole di accesso della v19 invariate).
begin;

alter table public.home_contracts add column if not exists unit_price numeric(10,5);
alter table public.home_contracts add column if not exists unit_price_unit text;

alter table public.home_contracts drop constraint if exists home_contracts_unit_price_check;
alter table public.home_contracts add constraint home_contracts_unit_price_check
 check (unit_price is null or (unit_price > 0 and unit_price < 100));
alter table public.home_contracts drop constraint if exists home_contracts_unit_price_unit_check;
alter table public.home_contracts add constraint home_contracts_unit_price_unit_check
 check (unit_price_unit is null or unit_price_unit in ('kWh','Smc','m³'));
-- Prezzo e unità insieme: un prezzo senza unità non si può confrontare.
alter table public.home_contracts drop constraint if exists home_contracts_unit_price_pair;
alter table public.home_contracts add constraint home_contracts_unit_price_pair
 check ((unit_price is null) = (unit_price_unit is null));

commit;
