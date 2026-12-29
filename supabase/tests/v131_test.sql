-- Prova locale di migrate_v131_vacanze_lezioni.sql.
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
select pg_temp.works('un figlio', $q$insert into public.home_students(id,user_id,home_id,name) values ('b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Luca')$q$);
select pg_temp.works('una settimana dai nonni', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,student_id,cost_cents,starts_at,ends_at) values ('b2000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa','b1000000-0000-0000-0000-000000000001',0,'08:30','17:00')$q$);
select pg_temp.works('il centro estivo per tutti', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,kind,state) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa','camp','asked')$q$);
select pg_temp.refused('la fine prima dell''inizio', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-18','2027-06-14','Nonna Rosa')$q$);
select pg_temp.refused('più di quattro mesi', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-01','2027-10-30','Nonna Rosa')$q$);
select pg_temp.refused('un''ora sola', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,starts_at) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa','08:30')$q$);
select pg_temp.refused('orari al contrario', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,starts_at,ends_at) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa','17:00','08:30')$q$);
select pg_temp.refused('un costo sotto zero', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,cost_cents) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa',-1)$q$);
select pg_temp.refused('un tipo che non esiste', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who,kind) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa','luna')$q$);
select pg_temp.refused('il figlio di un altro spazio', $q$insert into public.home_break_plans(user_id,home_id,student_id,from_on,until_on,who) values ('00000000-0000-0000-0000-00000000000b',null,'b1000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','x')$q$);
select pg_temp.works('una lezione', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject,room,teacher,bring) values ('b3000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',1,'08:10','09:10','Italiano','Aula 4','Bianchi','il libro')$q$);
select pg_temp.works('settimane alterne', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject,weeks) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',1,'08:10','09:10','Italiano','a')$q$);
select pg_temp.works('università, con il lunedì da cui si contano', $q$update public.home_students set week_a_on='2027-01-11', level='university', course='Biologia' where id='b1000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('le settimane si contano da un lunedì', $q$update public.home_students set week_a_on='2027-01-12' where id='b1000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('una scuola che non esiste', $q$update public.home_students set level='asilo' where id='b1000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('una lezione che finisce prima', $q$update public.home_lessons set ends_at='08:00' where id='b3000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('un collegamento non sicuro', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject,url) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',1,'08:10','09:10','Italiano','http://esempio.it')$q$);
select pg_temp.refused('una lezione a nome di un altro', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a',1,'08:10','09:10','Italiano')$q$);
select pg_temp.works('un appello con crediti e voto', $q$insert into public.home_student_events(student_id,created_by,kind,title,on_date,at_time,place,credits,grade) values ('b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','exam','Biochimica','2027-02-10','09:00','Aula Magna',9,'30L')$q$);
select pg_temp.refused('una verifica non ha crediti', $q$insert into public.home_student_events(student_id,created_by,kind,title,on_date,credits) values ('b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','test','Storia','2027-02-10',6)$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge soltanto vede piano e orario', (select count(*)=2 from public.home_break_plans) and (select count(*)=2 from public.home_lessons);
select pg_temp.refused('ma non aggiunge un piano', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa')$q$);
select pg_temp.refused('né una lezione', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c',1,'08:10','09:10','Italiano')$q$);
with x as (update public.home_break_plans set who='x' returning 1) insert into results select 'e non cambia niente', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'chi non è della casa non vede niente', (select count(*)=0 from public.home_break_plans) and (select count(*)=0 from public.home_lessons);
select pg_temp.refused('né scrive', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000d','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa')$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('si elimina un piano', $q$delete from public.home_break_plans where id='b2000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: il piano torna', $q$select pg_temp.undo('home_break_plans','b2000000-0000-0000-0000-000000000001')$q$);
insert into results select 'con gli orari e il figlio', (select count(*)=1 from public.home_break_plans where id='b2000000-0000-0000-0000-000000000001' and student_id='b1000000-0000-0000-0000-000000000001' and starts_at='08:30');
select pg_temp.works('si elimina una lezione', $q$delete from public.home_lessons where id='b3000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: la lezione torna', $q$select pg_temp.undo('home_lessons','b3000000-0000-0000-0000-000000000001')$q$);
select pg_temp.works('si elimina il figlio', $q$delete from public.home_students where id='b1000000-0000-0000-0000-000000000001'$q$);
insert into results select 'con il suo orario e i suoi piani', (select count(*)=0 from public.home_lessons) and (select count(*)=1 from public.home_break_plans);
select pg_temp.works('«Annulla»: torna il figlio', $q$select pg_temp.undo('home_students','b1000000-0000-0000-0000-000000000001')$q$);
insert into results select 'con l''orario, l''appello e i piani', (select count(*)=2 from public.home_lessons) and (select count(*)=2 from public.home_break_plans) and (select count(*)=1 from public.home_student_events where grade='30L');
set role anon;
select pg_temp.refused('senza accesso niente vacanze', $q$select 1 from public.home_break_plans$q$);
select pg_temp.refused('senza accesso niente orario', $q$select 1 from public.home_lessons$q$);
reset role;
select pg_temp.works('l''avviso nuovo', $q$insert into public.user_alerts(user_id,kind,title,body,reference_id,event_date) values ('00000000-0000-0000-0000-00000000000a','break','Vacanze','x','10000000-0000-0000-0000-000000000001','2027-06-14')$q$);
insert into results select 'la preferenza è accesa', (select column_default='true' from information_schema.columns where table_schema='public' and table_name='user_alert_preferences' and column_name='push_breaks');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_safety_items') is not null and private.v88_bin_config('home_covers') is not null and (select pg_get_constraintdef(oid) ~ '''kit''' from pg_constraint where conname='user_alerts_kind_check');
do $$ begin insert into public.home_lessons(student_id,created_by,weekday,starts_at,ends_at,subject) select 'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',2,'08:00','09:00','m'||g from generate_series(1,118) g; insert into public.home_break_plans(user_id,home_id,from_on,until_on,who) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','2027-07-01','2027-07-02','n'||g from generate_series(1,298) g; end $$;
select pg_temp.refused('al massimo 120 lezioni', $q$insert into public.home_lessons(id,student_id,created_by,weekday,starts_at,ends_at,subject) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',1,'08:10','09:10','Italiano')$q$);
select pg_temp.refused('al massimo 300 piani', $q$insert into public.home_break_plans(id,user_id,home_id,from_on,until_on,who) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','2027-06-14','2027-06-18','Nonna Rosa')$q$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_break_plans) and (select count(*)=0 from public.home_lessons);
select test, case when ok then 'ok' else 'NO' end from results;
