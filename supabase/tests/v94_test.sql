-- Prova locale di migrate_v94_eventi_bacheca.sql.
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


\set H '''10000000-0000-0000-0000-000000000001'''
\set E '''81000000-0000-0000-0000-000000000001'''
\set N '''82000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');

-- ===== Eventi =====
insert into public.home_events(id,home_id,title,on_date,at_time,ends_time,place,people) values (:E,:H,'Cena dai nonni','2027-01-16','20:00','22:30','Via Po 3','{Anna,Bruno,Giulia}');
select pg_temp.works('un viaggio di più giorni, con ora di partenza e di ritorno', $$insert into public.home_events(home_id,title,on_date,until_on,at_time,ends_time) values ('10000000-0000-0000-0000-000000000001','Montagna','2027-02-05','2027-02-08','18:00','12:00')$$);
select pg_temp.works('una riunione ogni due settimane', $$insert into public.home_events(home_id,title,on_date,repeats,repeat_until) values ('10000000-0000-0000-0000-000000000001','Coro','2027-01-14','biweek','2027-06-30')$$);
select pg_temp.refused('più giorni e ripetuto', $$insert into public.home_events(home_id,title,on_date,until_on,repeats) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14','2027-01-15','week')$$);
select pg_temp.refused('finisce prima di iniziare', $$insert into public.home_events(home_id,title,on_date,at_time,ends_time) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14','20:00','19:00')$$);
select pg_temp.refused('ora di fine senza inizio', $$insert into public.home_events(home_id,title,on_date,ends_time) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14','19:00')$$);
select pg_temp.refused('fine della ripetizione senza ripetizione', $$insert into public.home_events(home_id,title,on_date,repeat_until) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14','2027-06-30')$$);
select pg_temp.refused('tredici persone', $$insert into public.home_events(home_id,title,on_date,people) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14',array(select 'P'||n from generate_series(1,13) n))$$);

-- ===== Bacheca =====
insert into public.home_notes(id,home_id,body) values (:N,:H,'Domani arriva il tecnico della caldaia');
insert into results select 'il messaggio è firmato da chi scrive', (select author='00000000-0000-0000-0000-00000000000a' and notified_at is null and edited_at is null from public.home_notes);
select pg_temp.refused('non si firma con il nome di un altro', $$insert into public.home_notes(home_id,author,body) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','x')$$);
select pg_temp.refused('né si dice già avvisati', $$insert into public.home_notes(home_id,body,notified_at) values ('10000000-0000-0000-0000-000000000001','x',now())$$);
select pg_temp.refused('messaggio vuoto', $$insert into public.home_notes(home_id,body) values ('10000000-0000-0000-0000-000000000001','  ')$$);
update public.home_notes set body='Domani alle 9 arriva il tecnico' where id=:N;
insert into results select 'chi l''ha scritto lo corregge', (select edited_at is not null from public.home_notes where id=:N);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.refused('un altro no', $$update public.home_notes set body='altro'$$);
select pg_temp.works('ma può metterlo in alto', $$update public.home_notes set pinned=true$$);
with x as (delete from public.home_notes returning 1) insert into results select 'e non lo elimina', count(*)=0 from x;
insert into public.home_note_reads(note_id) values (:N);
insert into public.home_notes(id,home_id,body) values ('82000000-0000-0000-0000-000000000002',:H,'Compro io il pane');
select pg_temp.refused('non si segna letto per un altro', $$insert into public.home_note_reads(note_id,user_id) values ('82000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge soltanto vede eventi e messaggi', (select count(*)=3 from public.home_events) and (select count(*)=2 from public.home_notes);
select pg_temp.works('e segna quello che ha letto', $$insert into public.home_note_reads(note_id) values ('82000000-0000-0000-0000-000000000001')$$);
select pg_temp.refused('ma non scrive', $$insert into public.home_notes(home_id,body) values ('10000000-0000-0000-0000-000000000001','x')$$);
select pg_temp.refused('né aggiunge eventi', $$insert into public.home_events(home_id,title,on_date) values ('10000000-0000-0000-0000-000000000001','X1','2027-01-14')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_events)+(select count(*) from public.home_notes)+(select count(*) from public.home_note_reads)=0;
select pg_temp.refused('nemmeno un segno di lettura', $$insert into public.home_note_reads(note_id) values ('82000000-0000-0000-0000-000000000001')$$);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_notes$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into results select 'letto da Bruno e da chi legge', (select count(*)=2 from public.home_note_reads where note_id=:N);
with x as (delete from public.home_notes where id='82000000-0000-0000-0000-000000000002' returning 1) insert into results select 'il proprietario elimina anche i messaggi degli altri', count(*)=1 from x;
select pg_temp.works('«Annulla» sul messaggio di Bruno', $$select pg_temp.undo('home_notes','82000000-0000-0000-0000-000000000002')$$);
insert into results select 'torna firmato da Bruno', (select author='00000000-0000-0000-0000-00000000000b' from public.home_notes where id='82000000-0000-0000-0000-000000000002');
delete from public.home_notes where id=:N;
select pg_temp.works('«Annulla» sul proprio', $$select pg_temp.undo('home_notes','82000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con chi l''ha letto', (select count(*)=2 from public.home_note_reads where note_id=:N);
delete from public.home_events where id=:E;
select pg_temp.works('«Annulla» su un evento', $$select pg_temp.undo('home_events','81000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con chi partecipa', (select people='{Anna,Bruno,Giulia}' and ends_time='22:30' from public.home_events where id=:E);
select pg_temp.works('messaggio rimesso da un backup, senza autore', $$insert into public.home_notes(home_id,author,body) values ('10000000-0000-0000-0000-000000000001',null,'vecchio')$$);

-- ===== Account, limiti, cancellazioni =====
reset role;
insert into results select 'le regole vecchie ci sono ancora', private.v88_bin_config('home_guides') is not null and private.v88_bin_config('home_students')->'children' is not null and private.v88_bin_config('house_tasks') is null and private.v88_bin_config('home_notes') is not null;
select pg_temp.works('avvisi di evento e di bacheca', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) select '00000000-0000-0000-0000-00000000000a',k,gen_random_uuid(),'2026-12-25','x','x' from unnest(array['event','note']) k$$);
select pg_temp.works('Bruno elimina l''account', $$delete from auth.users where id='00000000-0000-0000-0000-00000000000b'$$);
insert into results select 'il suo messaggio resta, senza autore e non con il nome del proprietario', (select author is null from public.home_notes where id='82000000-0000-0000-0000-000000000002');
insert into public.home_notes(home_id,user_id,author,body) select :H,'00000000-0000-0000-0000-00000000000a',null,'n'||n from generate_series(1,197) n;
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.refused('non più di 200 messaggi', $$insert into public.home_notes(home_id,body) values ('10000000-0000-0000-0000-000000000001','troppi')$$);
reset role;
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*) from public.home_events)+(select count(*) from public.home_notes)+(select count(*) from public.home_note_reads)=0;
select test, case when ok then 'ok' else 'NO' end from results;
