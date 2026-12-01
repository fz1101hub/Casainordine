-- Casa in Ordine: tributi del Comune nelle Rate e scadenze (scelta dell'utente del 1 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v67_scadenze_fiscali.sql. Rieseguibile.
--
-- - payment_plans: nuovo tipo «local_tax» (TARI, IMU e altri tributi locali). Le rate si creano
--   dall'avviso del Comune (fino a 4 date con importo) o con le date fisse dell'IMU (lib/installments.mjs).
begin;

alter table public.payment_plans drop constraint if exists payment_plans_kind_check;
alter table public.payment_plans add constraint payment_plans_kind_check
 check (kind in ('university','school','nursery','sport','activity','domestic_worker','freelance','local_tax','other'));

commit;
