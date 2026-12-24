-- Casa in Ordine: giro della raccolta differenziata ogni ora (24 dicembre 2026).
-- Da eseguire nel SQL Editor di Supabase DOPO migrate_v79_differenziata.sql. Richiede migrate_v35_cron.sql
-- (pg_cron, pg_net e la funzione v35_call_app). Rieseguibile: un job con lo stesso nome viene aggiornato.
-- Resta fuori da scripts/db-tests.sh, come migrate_v35_cron.sql: pg_cron c'è solo su Supabase.
--
-- Al minuto 4 di ogni ora /api/cron/waste guarda i ritiri di domani: dalle 17 alle 23 (ora di Roma)
-- avvisa chi ha scelto quell'ora o una prima (user_alert_preferences.waste_hour, di solito le 20),
-- una volta sola per persona, spazio e giorno. Nelle altre ore finisce subito senza leggere niente.
select cron.schedule('casa-differenziata', '4 * * * *', $job$select public.v35_call_app('/api/cron/waste', 60000)$job$);
