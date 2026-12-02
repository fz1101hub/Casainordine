-- Prova locale di migrate_v74_prezzo_bloccato.sql: data di fine del prezzo bloccato nei contratti,
-- date fuori misura rifiutate, nuovo tipo di avviso «price_lock» (e i vecchi ancora accettati),
-- permessi della tabella per chi è collegato e non per anon.
\set ON_ERROR_STOP 0
\pset pager off
create temp table results(name text, ok boolean);
insert into results select 'v74: colonna price_locked_until (date)', exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'home_contracts' and column_name = 'price_locked_until' and data_type = 'date');
insert into results select 'v74: authenticated può scriverla', has_column_privilege('authenticated', 'public.home_contracts', 'price_locked_until', 'insert') and has_column_privilege('authenticated', 'public.home_contracts', 'price_locked_until', 'update');
insert into results select 'v74: anon no', not has_column_privilege('anon', 'public.home_contracts', 'price_locked_until', 'update');
insert into results select 'v74: indice per il lavoro giornaliero', exists(select 1 from pg_indexes where schemaname = 'public' and indexname = 'idx_home_contracts_price_locked_until');
insert into results select 'v74: vincolo dei tipi con price_lock e i precedenti', (select pg_get_constraintdef(oid) like '%price_lock%' and pg_get_constraintdef(oid) like '%year_report%' and pg_get_constraintdef(oid) like '%bill_high%' from pg_constraint where conname = 'user_alerts_kind_check');
do $$
declare u uuid := gen_random_uuid(); c uuid; bad int := 0;
begin
  insert into auth.users(id, email) values (u, 'v74@example.org');
  perform set_config('request.jwt.claim.sub', u::text, true);
  insert into public.home_contracts(user_id, supplier, service, renewal_on, price_locked_until)
    values (u, 'Luce Casa', 'Luce', current_date + 400, current_date + 50) returning id into c;
  insert into results values ('v74: data salvata', (select price_locked_until = current_date + 50 from public.home_contracts where id = c));
  insert into public.home_contracts(user_id, supplier, service, renewal_on) values (u, 'Senza blocco', 'Gas', current_date + 100);
  insert into results values ('v74: contratto senza prezzo bloccato', exists(select 1 from public.home_contracts where supplier = 'Senza blocco' and price_locked_until is null));
  begin update public.home_contracts set price_locked_until = date '1999-12-31' where id = c; exception when check_violation then bad := bad + 1; end;
  begin update public.home_contracts set price_locked_until = date '2101-01-01' where id = c; exception when check_violation then bad := bad + 1; end;
  insert into results values ('v74: date fuori misura rifiutate', bad = 2);
  insert into public.user_alerts(user_id, kind, reference_id, event_date, title, body) values (u, 'price_lock', c, current_date + 50, 'Prezzo bloccato in scadenza', 'prova');
  insert into results values ('v74: avviso price_lock accettato', exists(select 1 from public.user_alerts where user_id = u and kind = 'price_lock'));
  insert into public.user_alerts(user_id, kind, reference_id, event_date, title, body) values (u, 'year_report', c, current_date, 'Resoconto', 'prova');
  insert into results values ('v74: tipi precedenti ancora accettati', exists(select 1 from public.user_alerts where user_id = u and kind = 'year_report'));
  begin insert into public.user_alerts(user_id, kind, reference_id, event_date, title, body) values (u, 'inventato', c, current_date, 'x', 'x'); bad := bad + 10; exception when check_violation then null; end;
  insert into results values ('v74: tipo inventato rifiutato', bad = 2);
  delete from auth.users where id = u;
end $$;
select name, case when ok then 'ok' else 'NO' end from results order by name;
select count(*) filter (where not ok) as falliti from results;
