-- Prova locale di migrate_v71_bollette_care.sql: il tipo «bill_high» è accettato negli avvisi (e un
-- tipo inventato no), quelli di prima restano; indice sulle bollette nuove.
\set ON_ERROR_STOP 0
\pset pager off
create temp table results(name text, ok boolean);
insert into results select 'v71: vincolo con bill_high', pg_get_constraintdef(oid) like '%bill_high%' from pg_constraint where conname = 'user_alerts_kind_check';
insert into results select 'v71: vincolo con i tipi di prima (tax)', pg_get_constraintdef(oid) like '%''tax''%' from pg_constraint where conname = 'user_alerts_kind_check';
insert into results select 'v71: indice su bills.created_at', exists(select 1 from pg_indexes where schemaname = 'public' and tablename = 'bills' and indexname = 'idx_bills_created_at');
do $$
declare u uuid := gen_random_uuid(); ok boolean := false;
begin
  insert into auth.users(id, email) values (u, 'v71@example.org');
  insert into public.user_alerts(user_id, kind, reference_id, event_date, title, body) values (u, 'bill_high', gen_random_uuid(), current_date, 'Bolletta', 'Più cara');
  begin
    insert into public.user_alerts(user_id, kind, reference_id, event_date, title, body) values (u, 'inventato', gen_random_uuid(), current_date, 'x', 'y');
  exception when check_violation then ok := true;
  end;
  insert into results values ('v71: avviso bill_high salvato', exists(select 1 from public.user_alerts where user_id = u and kind = 'bill_high'));
  insert into results values ('v71: tipo inventato rifiutato', ok);
  delete from auth.users where id = u;
end $$;
select name, case when ok then 'ok' else 'NO' end from results order by name;
select count(*) filter (where not ok) as falliti from results;
