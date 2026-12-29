-- Prova locale di migrate_v132_riunione_foglietti.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it'),
 ('00000000-0000-0000-0000-00000000000c','c@x.it'),('00000000-0000-0000-0000-00000000000d','d@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','editor'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','c@x.it','viewer')
 on conflict do nothing;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
-- «Annulla»: la voce del cestino di questa riga, ripristinata.
create or replace function pg_temp.undo(tab text, rid uuid) returns uuid language sql as $$
 select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null))$$;


set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('un foglietto su: lesson', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','lesson','b1000000-0000-0000-0000-000000000001',null,'Titolo')$q$);
select pg_temp.works('un foglietto su: chore', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','chore','b1000000-0000-0000-0000-000000000001',null,'Titolo')$q$);
select pg_temp.works('un foglietto su: task', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','task','b1000000-0000-0000-0000-000000000001',null,'Titolo')$q$);
select pg_temp.works('un foglietto su: trip', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','trip','b1000000-0000-0000-0000-000000000001',null,'Titolo')$q$);
select pg_temp.works('un foglietto su: bill', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','bill','b1000000-0000-0000-0000-000000000001',null,'Titolo')$q$);
select pg_temp.refused('una lezione senza quale', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','lesson',null,null,'')$q$);
select pg_temp.refused('un viaggio con un giorno', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','trip','b1000000-0000-0000-0000-000000000001','2027-01-10','')$q$);
select pg_temp.refused('una cosa che non esiste', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','luna','b1000000-0000-0000-0000-000000000001',null,'')$q$);
select pg_temp.works('e quelli di prima', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','ciao','day',null,'2027-01-10','')$q$);
select pg_temp.works('il giorno della riunione', $q$insert into public.home_meeting_settings(user_id,home_id,weekday,at_time) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001',7,'18:30')$q$);
select pg_temp.refused('uno solo per casa', $q$insert into public.home_meeting_settings(user_id,home_id,weekday) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001',6)$q$);
select pg_temp.refused('un giorno che non esiste', $q$update public.home_meeting_settings set weekday=8 where home_id='10000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('nello spazio privato uno suo', $q$insert into public.home_meeting_settings(user_id,home_id) values ('00000000-0000-0000-0000-00000000000b',null)$q$);
select pg_temp.works('una cosa di cui parlare', $q$insert into public.home_meeting_points(id,user_id,home_id,body) values ('b2000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Le vacanze')$q$);
select pg_temp.works('un grazie', $q$insert into public.home_meeting_points(id,user_id,home_id,body,kind) values ('b2000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Grazie a Luca per i piatti','thanks')$q$);
select pg_temp.refused('vuota no', $q$insert into public.home_meeting_points(id,user_id,home_id,body) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','  ')$q$);
select pg_temp.refused('un tipo che non esiste', $q$insert into public.home_meeting_points(id,user_id,home_id,body,kind) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Le vacanze','lite')$q$);
select pg_temp.works('la riunione', $q$insert into public.home_meetings(id,user_id,home_id,held_on,summary) values ('b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-01-10','Tutto bene')$q$);
select pg_temp.refused('due nello stesso giorno', $q$insert into public.home_meetings(id,user_id,home_id,held_on,summary) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-01-10','Tutto bene')$q$);
select pg_temp.works('i punti chiusi', $q$update public.home_meeting_points set meeting_id='b1000000-0000-0000-0000-000000000001', settled=true, outcome='Al mare' where id in ('b2000000-0000-0000-0000-000000000001','b2000000-0000-0000-0000-000000000002')$q$);
select pg_temp.refused('una riunione di un altro spazio', $q$insert into public.home_meeting_points(id,user_id,home_id,body,meeting_id) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b',null,'Le vacanze','b1000000-0000-0000-0000-000000000001')$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge soltanto vede', (select count(*)=1 from public.home_meetings) and (select count(*)=2 from public.home_meeting_points) and (select count(*)=1 from public.home_meeting_settings);
select pg_temp.refused('ma non scrive', $q$insert into public.home_meeting_points(id,user_id,home_id,body) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001','Le vacanze')$q$);
select pg_temp.refused('né riunioni', $q$insert into public.home_meetings(id,user_id,home_id,held_on,summary) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001','2027-01-17','Tutto bene')$q$);
with x as (update public.home_meeting_points set body='x' returning 1) insert into results select 'né cambia', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'chi non è della casa non vede niente', (select count(*)=0 from public.home_meetings) and (select count(*)=0 from public.home_meeting_points) and (select count(*)=0 from public.home_meeting_settings);
select pg_temp.refused('né scrive', $q$insert into public.home_meeting_points(id,user_id,home_id,body) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000d','10000000-0000-0000-0000-000000000001','Le vacanze')$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('si elimina la riunione', $q$delete from public.home_meetings where id='b1000000-0000-0000-0000-000000000001'$q$);
insert into results select 'con i suoi punti', (select count(*)=0 from public.home_meeting_points where home_id='10000000-0000-0000-0000-000000000001');
select pg_temp.works('«Annulla»: la riunione torna', $q$select pg_temp.undo('home_meetings','b1000000-0000-0000-0000-000000000001')$q$);
insert into results select 'con quello che si è deciso', (select count(*)=2 from public.home_meeting_points where meeting_id='b1000000-0000-0000-0000-000000000001') and (select count(*)=1 from public.home_meeting_points where outcome='Al mare' and kind='thanks');
select pg_temp.works('si elimina un punto', $q$delete from public.home_meeting_points where id='b2000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: il punto torna', $q$select pg_temp.undo('home_meeting_points','b2000000-0000-0000-0000-000000000001')$q$);
set role anon;
select pg_temp.refused('senza accesso niente: home_meetings', $q$select 1 from public.home_meetings$q$);
select pg_temp.refused('senza accesso niente: home_meeting_points', $q$select 1 from public.home_meeting_points$q$);
select pg_temp.refused('senza accesso niente: home_meeting_settings', $q$select 1 from public.home_meeting_settings$q$);
reset role;
select pg_temp.works('l''avviso nuovo', $q$insert into public.user_alerts(user_id,kind,title,body,reference_id,event_date) values ('00000000-0000-0000-0000-00000000000a','meeting','Riunione','x','10000000-0000-0000-0000-000000000001','2027-01-10')$q$);
insert into results select 'la preferenza è accesa', (select column_default='true' from information_schema.columns where table_schema='public' and table_name='user_alert_preferences' and column_name='push_meetings');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_lessons') is not null and private.v88_bin_config('home_safety_items') is not null and (select pg_get_constraintdef(oid) ~ '''break''' from pg_constraint where conname='user_alerts_kind_check');
do $$ begin insert into public.home_meeting_points(user_id,home_id,body) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','p'||g from generate_series(1,298) g; insert into public.home_meetings(user_id,home_id,held_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001',date '2020-01-01'+g from generate_series(1,199) g; end $$;
select pg_temp.refused('al massimo 300 punti', $q$insert into public.home_meeting_points(id,user_id,home_id,body) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Le vacanze')$q$);
select pg_temp.refused('al massimo 200 riunioni', $q$insert into public.home_meetings(id,user_id,home_id,held_on,summary) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','2027-02-01','Tutto bene')$q$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_meetings where home_id is not null) and (select count(*)=0 from public.home_meeting_points where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
