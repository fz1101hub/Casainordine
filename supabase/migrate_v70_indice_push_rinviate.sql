-- Casa in Ordine: indice per la casa delle notifiche rinviate (1° dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v69_audit_sicurezza.sql. Rieseguibile.
--
-- La v69 ha aggiunto push_deferred.home_id (chiave esterna verso homes, ON DELETE CASCADE) senza un
-- indice: eliminando una casa il database avrebbe letto tutta la tabella. L'ha trovato la prova che
-- ogni chiave esterna abbia il suo indice (supabase/tests/prove_solide_test.sql).
begin;

create index if not exists idx_push_deferred_home on public.push_deferred(home_id) where home_id is not null;

commit;
