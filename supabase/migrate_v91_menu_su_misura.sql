-- Casa in Ordine: menu su misura (scelta dell'utente del 25 dicembre 2026, giro 13).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v90_prestiti_chiavi.sql. Rieseguibile.
--
-- Due elenchi nella riga delle preferenze di ciascuno: le sezioni preferite, in alto nell'ordine scelto, e
-- quelle nascoste dal menu. Vale per la persona, non per la casa: gli altri vedono il loro menu. Nascondere
-- una sezione non tocca i dati né gli avvisi, e la ricerca la trova lo stesso.
-- Qui si controlla solo la forma (nomi brevi in minuscolo, quanti, nessuno nelle due liste): quali sezioni
-- esistono lo sa l'app (lib/menu-preferences.mjs), che ignora quelle che non conosce.
begin;

alter table public.user_home_preferences add column if not exists menu_favorites text[] not null default '{}'::text[];
alter table public.user_home_preferences add column if not exists menu_hidden text[] not null default '{}'::text[];
alter table public.user_home_preferences drop constraint if exists user_home_preferences_menu_check;
alter table public.user_home_preferences add constraint user_home_preferences_menu_check check (
 cardinality(menu_favorites) <= 8 and cardinality(menu_hidden) <= 80
 and array_position(menu_favorites, null) is null and array_position(menu_hidden, null) is null
 and array_to_string(menu_favorites, ',') ~ '^([a-z]{2,20}(,[a-z]{2,20})*)?$'
 and array_to_string(menu_hidden, ',') ~ '^([a-z]{2,20}(,[a-z]{2,20})*)?$'
 and not (menu_favorites && menu_hidden)
 -- La Home e le Impostazioni restano sempre: da lì si rimette tutto a posto.
 and not (menu_hidden && array['dashboard','settings']::text[]));
comment on column public.user_home_preferences.menu_favorites is 'Sezioni preferite, in alto nel menu, nell''ordine scelto.';
comment on column public.user_home_preferences.menu_hidden is 'Sezioni nascoste dal menu: dati e avvisi restano.';

commit;
