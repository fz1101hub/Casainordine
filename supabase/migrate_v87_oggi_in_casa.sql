-- Casa in Ordine: «Oggi in casa» nella Home (scelta dell'utente del 24 dicembre 2026, giro 12).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v86_condominio.sql. Rieseguibile.
--
-- Il riquadro in cima alla Home (ritiri, turni, pasti, alimenti, ricorrenze, assemblee di oggi e dei
-- prossimi giorni) è acceso per tutti; chi non lo vuole lo spegne da «Personalizza». I dati sono quelli
-- delle loro sezioni, con le stesse regole di accesso: qui c'è solo la preferenza di ciascuno.
begin;

alter table public.user_home_preferences add column if not exists show_today boolean not null default true;
comment on column public.user_home_preferences.show_today is '«Oggi in casa» in cima alla Home: acceso o spento.';

commit;
