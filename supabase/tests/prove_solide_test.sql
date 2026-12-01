-- Prove più solide (scelta dell'utente del 1° dicembre 2026): il comportamento vero del database al
-- posto delle prove che cercavano pezzi di testo nei file SQL (tests/v34-saldi, v46-permessi,
-- v32-language-rls-policy).
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-00000000000a','anna@x.it',now()),('00000000-0000-0000-0000-00000000000b','bruno@x.it',now()),
 ('00000000-0000-0000-0000-00000000000c','carla@x.it',now());
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — ' || sqlstate || ' ' || sqlerrm else '' end,
 sqlstate = '42501' or sqlstate not like '42%'); end $$;

-- ===== Permessi generali (v42): chi non ha fatto l'accesso non ha permessi su nessuna tabella;
-- chi l'ha fatto non svuota tabelle, non crea riferimenti né trigger. Su tutte le tabelle, anche future.
insert into results select 'anon: nessun permesso su ' || c.relname, false
 from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r','v','m','p')
  and case when n.nspname = 'public' and c.relkind in ('r','v','m','p') then has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
   or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete') else false end;
insert into results select 'authenticated: niente truncate, references, trigger su ' || c.relname, false
 from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r','p')
  and case when n.nspname = 'public' and c.relkind in ('r','p') then has_table_privilege('authenticated', c.oid, 'truncate') or has_table_privilege('authenticated', c.oid, 'references')
   or has_table_privilege('authenticated', c.oid, 'trigger') else false end;
-- CASE: il controllo dei permessi parte solo sulle righe giuste (altrimenti il pianificatore può provarlo
-- anche su tabelle interne come pg_toast e la prova fallisce a caso).
insert into results select 'anon: nessuna sequenza', not exists(select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage') else false end);
insert into results select 'controllate tutte le tabelle', count(*) > 60 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r';

-- ===== Documenti condivisi (v38): la funzione che trova la casa di un file non è nell'API =====
insert into results select 'v38: nessuna v33_shared_document_home in public', to_regprocedure('public.v33_shared_document_home(text)') is null
 and to_regprocedure('private.v33_shared_document_home(text)') is not null;
insert into results select 'v38: le regole dei file usano quella privata', (select count(*) from pg_policies where schemaname = 'storage'
 and policyname in ('v19_download_allowed','v19_delete_allowed') and qual like '%private.v33_shared_document_home%') = 2;
-- ===== Chiavi esterne (v38): ognuna con un indice che comincia dalle sue colonne =====
insert into results select 'chiave esterna senza indice: ' || c.conrelid::regclass || ' (' || c.conname || ')', false
 from pg_constraint c join pg_namespace n on n.oid = c.connamespace
 where c.contype = 'f' and n.nspname = 'public'
  and not exists(select 1 from pg_index i where i.indrelid = c.conrelid
   and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey);
-- ===== Lista della spesa (v39): si cambiano solo testo, quantità e spunta =====
insert into results select 'v39: ' || col || case when ok then ' modificabile' else ' non modificabile' end,
 has_column_privilege('authenticated', 'public.home_shopping', col, 'update') = ok
 from (values ('title', true), ('quantity', true), ('checked', true), ('created_by', false), ('home_id', false), ('id', false)) v(col, ok);

set role authenticated;
-- ===== Lingua dell'app (v32): ognuno solo la propria, sei lingue =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.user_language_preferences(user_id, language) values ('00000000-0000-0000-0000-00000000000a', 'en');
select pg_temp.refused('lingua: non si scrive quella di un altro',
 $s$insert into public.user_language_preferences(user_id, language) values ('00000000-0000-0000-0000-00000000000b', 'de')$s$);
select pg_temp.refused('lingua: solo le sei dell''app',
 $s$update public.user_language_preferences set language = 'xx' where user_id = '00000000-0000-0000-0000-00000000000a'$s$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.user_language_preferences(user_id, language) values ('00000000-0000-0000-0000-00000000000b', 'fr');
insert into results select 'lingua: non si legge quella di un altro', (select count(*) from public.user_language_preferences) = 1;
with u as (update public.user_language_preferences set language = 'it' where user_id = '00000000-0000-0000-0000-00000000000a' returning 1)
 insert into results select 'lingua: non si cambia quella di un altro', count(*) = 0 from u;
with d as (delete from public.user_language_preferences where user_id = '00000000-0000-0000-0000-00000000000a' returning 1)
 insert into results select 'lingua: non si cancella quella di un altro', count(*) = 0 from d;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into results select 'lingua: la propria resta', (select language from public.user_language_preferences) = 'en';

-- ===== Saldi tra coinquilini (v34): calcolati su tutte le spese, solo per i membri =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table casa(id uuid);
grant all on casa to authenticated;
insert into casa select public.create_home('Casa dei saldi');
reset role;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-00000000000b', 'bruno@x.it', 'editor' from casa;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
-- 300 spese da 10,00 € pagate da Anna e divise a metà: Anna +1500 €, Bruno −1500 € (prima: solo le ultime 250).
select public.add_home_expense((select id from casa), 'Spesa ' || n, 'Spesa', 1000, date '2026-11-01' + (n % 25),
 '00000000-0000-0000-0000-00000000000a', array['00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b']::uuid[])
 from generate_series(1, 300) n;
insert into results select 'saldi: su tutte le 300 spese', (select array_agg(balance_cents order by balance_cents desc) from public.v33_home_balances((select id from casa))) = array[150000, -150000]::bigint[];
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'saldi: anche per l''altro membro', (select count(*) from public.v33_home_balances((select id from casa))) = 2;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'saldi: chi non è della casa non vede niente', (select count(*) from public.v33_home_balances((select id from casa))) = 0;

-- ===== Ricevute (v19): la bolletta si segna pagata solo con una ricevuta dello stesso importo =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table bolletta(id uuid);
grant all on bolletta to authenticated;
with b as (insert into public.bills(title, amount, due_date) values ('Luce', 84.50, '2026-12-10') returning id) insert into bolletta select id from b;
insert into public.payment_receipts(bill_id, paid_on, amount) select id, '2026-12-01', 80.00 from bolletta;
select pg_temp.refused('ricevuta di un altro importo: la bolletta non si segna pagata',
 $s$select public.confirm_payment_receipt((select r.id from public.payment_receipts r where r.amount = 80.00))$s$);
insert into results select 'la bolletta resta da pagare', (select paid_at is null from public.bills where id = (select id from bolletta));
insert into public.payment_receipts(bill_id, paid_on, amount) select id, '2026-12-01', 84.50 from bolletta;
select public.confirm_payment_receipt((select r.id from public.payment_receipts r where r.amount = 84.50));
insert into results select 'ricevuta dello stesso importo: bolletta pagata', (select paid_at is not null from public.bills where id = (select id from bolletta));
select pg_temp.refused('ricevuta: lo stato non si cambia a mano', $s$update public.payment_receipts set status = 'confirmed' where amount = 80.00$s$);
reset role;
insert into results select 'saldi: anon non chiama la funzione', not has_function_privilege('anon', 'public.v33_home_balances(uuid)', 'execute');

select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
