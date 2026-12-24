-- Prova locale di migrate_v87_oggi_in_casa.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it');
insert into public.user_home_preferences(user_id,widget_order,layout) values ('00000000-0000-0000-0000-00000000000b',array['bills','tasks'],'expanded');
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'chi aveva già personalizzato la Home: acceso, il resto com''era', (select show_today and widget_order=array['bills','tasks'] and layout='expanded' from public.user_home_preferences);
update public.user_home_preferences set show_today=false;
insert into results select 'si spegne', (select not show_today from public.user_home_preferences);
insert into public.user_home_preferences(user_id,widget_order,layout) values ('00000000-0000-0000-0000-00000000000b',array['tasks','bills'],'compact') on conflict (user_id) do update set widget_order=excluded.widget_order, layout=excluded.layout;
insert into results select 'salvare i riquadri non lo riaccende', (select not show_today and layout='compact' from public.user_home_preferences);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into results select 'la preferenza di un''altra persona non si vede', (select count(*) from public.user_home_preferences)=0;
with x as (update public.user_home_preferences set show_today=true returning 1) insert into results select 'né si cambia', count(*)=0 from x;
reset role;
insert into results select 'anonimi senza permessi', not has_table_privilege('anon','public.user_home_preferences','select');
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
