-- Prova locale di migrate_v91_menu_su_misura.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it');
insert into public.user_home_preferences(user_id,widget_order,layout,show_today) values ('00000000-0000-0000-0000-00000000000b',array['bills','tasks'],'expanded',false);
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova: ' || sqlerrm else '' end, sqlstate in ('23514','42501')); end $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.user_home_preferences(user_id,menu_favorites,menu_hidden) values ('00000000-0000-0000-0000-00000000000a',array['shopping','bills'],array['fraud','radar']);
insert into results select 'chi non aveva preferenze: menu salvato, la Home resta quella di partenza', (select menu_favorites=array['shopping','bills'] and menu_hidden=array['fraud','radar'] and widget_order=array['bills','shopping','tasks','five_minutes'] and show_today from public.user_home_preferences);
insert into public.user_home_preferences(user_id,widget_order,layout) values ('00000000-0000-0000-0000-00000000000a',array['tasks'],'compact') on conflict (user_id) do update set widget_order=excluded.widget_order, layout=excluded.layout;
insert into results select 'salvare i riquadri della Home non tocca il menu', (select menu_favorites=array['shopping','bills'] from public.user_home_preferences);
select pg_temp.refused('una sezione preferita e nascosta insieme', $$update public.user_home_preferences set menu_hidden=array['bills']$$);
select pg_temp.refused('nascondere la Home', $$update public.user_home_preferences set menu_hidden=array['dashboard']$$);
select pg_temp.refused('nascondere le Impostazioni', $$update public.user_home_preferences set menu_hidden=array['settings']$$);
select pg_temp.refused('nove preferiti', $$update public.user_home_preferences set menu_hidden='{}', menu_favorites=array['aa','bb','cc','dd','ee','ff','gg','hh','ii']$$);
select pg_temp.refused('testo qualsiasi', $$update public.user_home_preferences set menu_hidden=array['<script>']$$);
select pg_temp.refused('valore vuoto', $$update public.user_home_preferences set menu_hidden=array['radar',null]$$);
update public.user_home_preferences set menu_favorites='{}', menu_hidden='{}';
insert into results select 'si torna al menu completo', (select cardinality(menu_favorites)+cardinality(menu_hidden)=0 from public.user_home_preferences);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'chi aveva già personalizzato la Home: menu completo, il resto com''era', (select menu_favorites='{}' and menu_hidden='{}' and not show_today and layout='expanded' from public.user_home_preferences);
with x as (update public.user_home_preferences set menu_hidden=array['radar'] where user_id='00000000-0000-0000-0000-00000000000a' returning 1) insert into results select 'il menu di un''altra persona non si cambia', count(*)=0 from x;
reset role;
select test, case when ok then 'ok' else 'NO' end from results;
