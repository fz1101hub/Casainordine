-- Prova locale di migrate_v72_resoconto_email.sql.
\set ON_ERROR_STOP 0
\pset pager off
create temp table results(name text, ok boolean);
grant all on results to authenticated;
insert into results select 'v72: year_report_email acceso di partenza', (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'year_report_email') = 'true';
insert into results select 'v72: la persona può cambiare year_report_email', has_column_privilege('authenticated', 'public.profiles', 'year_report_email', 'update');
insert into results select 'v72: registro chiuso a chi usa l''app', not has_table_privilege('authenticated', 'public.year_report_log', 'select') and not has_table_privilege('anon', 'public.year_report_log', 'select') and not has_table_privilege('authenticated', 'public.year_report_log', 'insert');
insert into results select 'v72: registro con RLS', (select relrowsecurity from pg_class where oid = 'public.year_report_log'::regclass);
insert into results select 'v72: avvisi con year_report e bill_high', pg_get_constraintdef(oid) like '%year_report%' and pg_get_constraintdef(oid) like '%bill_high%' from pg_constraint where conname = 'user_alerts_kind_check';
do $$
declare u uuid := gen_random_uuid(); dup boolean := false;
begin
  insert into auth.users(id, email) values (u, 'v72@example.org');
  insert into public.year_report_log(user_id, year, email_sent_at) values (u, 2026, now());
  begin insert into public.year_report_log(user_id, year) values (u, 2026); exception when unique_violation then dup := true; end;
  insert into results values ('v72: una riga per persona e anno', dup);
  delete from auth.users where id = u;
  insert into results values ('v72: eliminando l''account sparisce il registro', not exists(select 1 from public.year_report_log where user_id = u));
end $$;
select name, case when ok then 'ok' else 'NO' end from results order by name;
select count(*) filter (where not ok) as falliti from results;
