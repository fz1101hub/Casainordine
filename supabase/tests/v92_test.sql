-- Prova locale di migrate_v92_scuola_figli.sql.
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
grant all on results to authenticated, anon;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
-- «Annulla»: la voce del cestino di questa riga, ripristinata.
create or replace function pg_temp.undo(tab text, rid uuid) returns uuid language sql as $$
 select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null))$$;

create temp table lun(d date); grant all on lun to authenticated;
insert into lun select date_trunc('week', (now() at time zone 'Europe/Rome')::date + 7)::date; -- lunedì prossimo
\set H '''10000000-0000-0000-0000-000000000001'''
\set S '''51000000-0000-0000-0000-000000000001'''
\set S2 '''51000000-0000-0000-0000-000000000002'''
\set LU '''52000000-0000-0000-0000-000000000001'''
\set NU '''52000000-0000-0000-0000-000000000002'''

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');

-- ===== Figli e settimana =====
insert into public.home_students(id,home_id,name,school,class_name,term_start,term_end) values (:S,:H,'Giulia','Primaria Rodari','3B','2026-09-14','2027-06-10'),(:S2,:H,'Marco','','',null,null);
insert into results select 'due figli senza account', (select count(*)=2 from public.home_students);
select pg_temp.refused('stesso nome due volte nella casa', $$insert into public.home_students(home_id,name) values ('10000000-0000-0000-0000-000000000001',' giulia ')$$);
select pg_temp.refused('l''ultimo giorno prima del primo', $$insert into public.home_students(home_id,name,term_start,term_end) values ('10000000-0000-0000-0000-000000000001','Ada','2027-06-10','2026-09-14')$$);
insert into public.home_student_slots(id,student_id,kind,weekday,title,subjects,starts,ends,bring,takes,collects) values
 (:LU,:S,'school',1,'','Italiano, Matematica, Motoria','08:20','16:20','Tuta','Papà','Nonna'),(:NU,:S,'activity',1,'Nuoto','','17:30','18:15','Cuffia','Nonna','Mamma');
insert into results select 'un giorno di scuola e uno sport nello stesso giorno', (select count(*)=2 from public.home_student_slots);
select pg_temp.refused('due orari di scuola nello stesso giorno', $$insert into public.home_student_slots(student_id,kind,weekday) values ('51000000-0000-0000-0000-000000000001','school',1)$$);
select pg_temp.works('lo stesso giorno per l''altro figlio', $$insert into public.home_student_slots(student_id,kind,weekday) values ('51000000-0000-0000-0000-000000000002','school',1)$$);
select pg_temp.refused('attività senza nome', $$insert into public.home_student_slots(student_id,kind,weekday) values ('51000000-0000-0000-0000-000000000001','activity',2)$$);
select pg_temp.refused('materie in uno sport', $$insert into public.home_student_slots(student_id,kind,weekday,title,subjects) values ('51000000-0000-0000-0000-000000000001','activity',2,'Judo','Italiano')$$);
select pg_temp.refused('finisce prima di iniziare', $$insert into public.home_student_slots(student_id,kind,weekday,title,starts,ends) values ('51000000-0000-0000-0000-000000000001','activity',2,'Judo','18:00','17:00')$$);
select pg_temp.refused('un giorno della settimana che non c''è', $$insert into public.home_student_slots(student_id,kind,weekday,title) values ('51000000-0000-0000-0000-000000000001','activity',8,'Judo')$$);

-- ===== Chi accompagna, un giorno solo =====
insert into public.home_student_rides(student_id,slot_id,on_date,takes,collects) select :S,:NU,d,'Nonna','Zia' from lun;
insert into public.home_student_rides(student_id,slot_id,on_date,takes,collects) select :S,:NU,d,'','Papà' from lun on conflict (slot_id,on_date) do update set student_id=excluded.student_id, slot_id=excluded.slot_id, on_date=excluded.on_date, takes=excluded.takes, collects=excluded.collects;
insert into results select 'il cambio si riscrive nella stessa riga', (select count(*)=1 and max(collects)='Papà' from public.home_student_rides);
select pg_temp.refused('un martedì per una voce del lunedì', $$insert into public.home_student_rides(student_id,slot_id,on_date) select '51000000-0000-0000-0000-000000000001','52000000-0000-0000-0000-000000000002',d+1 from lun$$);
select pg_temp.refused('la voce di un altro figlio', $$insert into public.home_student_rides(student_id,slot_id,on_date) select '51000000-0000-0000-0000-000000000002','52000000-0000-0000-0000-000000000002',d+7 from lun$$);

-- ===== Verifiche, gite, chiusure =====
insert into public.home_student_events(id,student_id,kind,title,on_date,at_time,bring,remind_days) select '53000000-0000-0000-0000-000000000001',:S,'trip','Museo egizio',d+2,'08:00','Pranzo al sacco',3 from lun;
select pg_temp.works('vacanze che fermano anche sport e corsi', $$insert into public.home_student_events(student_id,kind,title,on_date,until_on,stops_activities) values ('51000000-0000-0000-0000-000000000001','closed','Vacanze di Natale','2026-12-23','2027-01-06',true)$$);
select pg_temp.refused('una verifica non ferma lo sport', $$insert into public.home_student_events(student_id,kind,title,on_date,stops_activities) values ('51000000-0000-0000-0000-000000000001','test','Storia','2027-01-12',true)$$);
select pg_temp.refused('finisce prima di iniziare (gita)', $$insert into public.home_student_events(student_id,kind,title,on_date,until_on) values ('51000000-0000-0000-0000-000000000001','trip','Campo','2027-03-10','2027-03-09')$$);
select pg_temp.refused('promemoria un mese prima', $$insert into public.home_student_events(student_id,title,on_date,remind_days) values ('51000000-0000-0000-0000-000000000001','Storia','2027-01-12',30)$$);

-- ===== Accessi =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor cambia chi va a prendere', $$update public.home_student_slots set collects='Bruno' where id='52000000-0000-0000-0000-000000000002'$$);
insert into results select 'e resta scritto', (select collects='Bruno' from public.home_student_slots where id=:NU);
select pg_temp.refused('nessuno firma per un altro', $$insert into public.home_students(home_id,user_id,name) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','Ada')$$);
select pg_temp.refused('una voce non passa a un altro figlio', $$update public.home_student_events set student_id='51000000-0000-0000-0000-000000000002'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*) from public.home_students)=2 and (select count(*) from public.home_student_slots)=3 and (select count(*) from public.home_student_rides)=1 and (select count(*) from public.home_student_events)=2;
select pg_temp.refused('chi legge non aggiunge', $$insert into public.home_student_events(student_id,title,on_date) values ('51000000-0000-0000-0000-000000000001','Storia','2027-01-12')$$);
with x as (delete from public.home_students returning 1) insert into results select 'chi legge non elimina', count(*)=0 from x;
with x as (update public.home_student_rides set collects='Altro' returning 1) insert into results select 'chi legge non cambia chi va a prendere', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa non si vede niente', (select count(*) from public.home_students)+(select count(*) from public.home_student_slots)+(select count(*) from public.home_student_rides)+(select count(*) from public.home_student_events)=0;
select pg_temp.refused('né si aggiunge', $$insert into public.home_student_slots(student_id,kind,weekday) values ('51000000-0000-0000-0000-000000000001','school',3)$$);
select pg_temp.works('lo spazio personale ha i suoi figli', $$insert into public.home_students(name) values ('Giulia')$$);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_students$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_student_slots where id=:NU;
insert into results select 'eliminato il nuoto, anche i suoi cambi', (select count(*)=0 from public.home_student_rides);
select pg_temp.works('«Annulla» sul nuoto', $$select pg_temp.undo('home_student_slots','52000000-0000-0000-0000-000000000002')$$);
insert into results select 'torna con il cambio di quel giorno', (select collects='Bruno' and starts='17:30' from public.home_student_slots where id=:NU) and (select collects='Papà' from public.home_student_rides);
delete from public.home_students where id=:S;
insert into results select 'eliminato il figlio, una sola voce nel cestino', (select count(*)=0 from public.home_student_slots where student_id=:S) and (select count(*)=0 from public.home_student_events) and (select count(*)=1 from public.home_recycle_bin where restored_at is null and source_table like 'home_student%');
select pg_temp.works('«Annulla» sul figlio', $$select pg_temp.undo('home_students','51000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con settimana, cambi e appuntamenti', (select count(*)=2 from public.home_student_slots where student_id=:S) and (select count(*)=1 from public.home_student_rides) and (select count(*)=2 from public.home_student_events) and (select class_name='3B' from public.home_students where id=:S);
delete from public.home_student_events where id='53000000-0000-0000-0000-000000000001';
select pg_temp.works('«Annulla» sulla gita', $$select pg_temp.undo('home_student_events','53000000-0000-0000-0000-000000000001')$$);
insert into results select 'la gita è tornata', (select bring='Pranzo al sacco' from public.home_student_events where id='53000000-0000-0000-0000-000000000001');
update public.home_student_slots set weekday=4 where id=:NU;
insert into results select 'spostato a giovedì, i cambi del lunedì se ne vanno', (select count(*)=0 from public.home_student_rides);

-- ===== Limiti, avvisi, cancellazioni =====
select pg_temp.works('altri dieci figli', $$insert into public.home_students(home_id,name) select '10000000-0000-0000-0000-000000000001','Figlio '||n from generate_series(1,10) n$$);
select pg_temp.refused('il tredicesimo no', $$insert into public.home_students(home_id,name) values ('10000000-0000-0000-0000-000000000001','Tredici')$$);
reset role;
insert into public.home_student_rides(student_id,slot_id,on_date) select :S,:LU,d-140 from lun;
insert into public.home_student_rides(student_id,slot_id,on_date) select :S,:LU,d from lun;
insert into results select 'i cambi di più di 90 giorni fa si tolgono da soli', (select count(*)=1 from public.home_student_rides where slot_id=:LU);
select pg_temp.works('avviso di scuola', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','school',gen_random_uuid(),'2026-12-25','x','x')$$);
insert into results select 'preferenza accesa', (select column_default='true' from information_schema.columns where table_name='user_alert_preferences' and column_name='push_school');
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'con lei figli, settimane e appuntamenti', (select count(*) from public.home_students where home_id is not null)+(select count(*) from public.home_student_slots)+(select count(*) from public.home_student_rides)+(select count(*) from public.home_student_events)=0;
select pg_temp.works('si elimina l''account', $$delete from auth.users where id='00000000-0000-0000-0000-00000000000d'$$);
insert into results select 'nessun figlio rimasto', (select count(*)=0 from public.home_students);
select test, case when ok then 'ok' else 'NO' end from results;
