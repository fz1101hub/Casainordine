-- Prova locale di migrate_v96_avviso_sera.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it');
insert into public.user_alert_preferences(user_id,push_waste,waste_hour) values ('00000000-0000-0000-0000-00000000000b',true,21);
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova: ' || sqlerrm else '' end, sqlstate in ('23514','42501')); end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'chi c''era già: spento, il resto com''era', (select evening_hour is null and waste_hour=21 from public.user_alert_preferences);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.user_alert_preferences(user_id,evening_hour) values ('00000000-0000-0000-0000-00000000000a',20) on conflict (user_id) do update set evening_hour=excluded.evening_hour;
insert into results select 'ognuno sceglie la sua ora', (select evening_hour=20 from public.user_alert_preferences);
select pg_temp.refused('alle otto del mattino', $$update public.user_alert_preferences set evening_hour=8$$);
update public.user_alert_preferences set evening_hour=null;
insert into results select 'e la spegne', (select evening_hour is null from public.user_alert_preferences);
reset role;
insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','evening','00000000-0000-0000-0000-00000000000a','2026-12-26','x','x');
insert into results select 'avviso della sera', count(*)=1 from public.user_alerts where kind='evening';
select test, case when ok then 'ok' else 'NO' end from results;
