-- Prova locale di migrate_v118_assistenza.sql.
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


\set H '''10000000-0000-0000-0000-000000000001'''
\set C '''ac000000-0000-0000-0000-000000000001'''
\set S '''ac100000-0000-0000-0000-000000000001'''
\set I '''ac200000-0000-0000-0000-000000000001'''
\set V '''ac300000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_care_people(id,home_id,name,phone) values (:C,:H,'Nonna Rita','02 1234567');
insert into public.home_care_slots(id,care_id,weekday,at_time,who,what,start_on) values (:S,:C,1,'17:00','Anna','Spesa','2026-12-01');
insert into public.home_care_items(id,care_id,title) values (:I,:C,'Lampadina del bagno');
insert into public.home_care_notes(id,care_id,care_slot_id,on_date,at_time,who,state,diary) values (:V,:C,:S,'2026-12-28','17:00','Marco','done','Sta bene, ha mangiato poco');
insert into results select 'una persona, una visita fissa, una fatta', (select count(*)=1 from public.home_care_people) and (select every_weeks=1 from public.home_care_slots) and (select state='done' from public.home_care_notes);
select pg_temp.works('una visita in più, senza sapere chi va', $$insert into public.home_care_notes(care_id,on_date) values ('ac000000-0000-0000-0000-000000000001','2026-12-30')$$);
select pg_temp.refused('la stessa visita fissa due volte lo stesso giorno', $$insert into public.home_care_notes(care_id,care_slot_id,on_date) values ('ac000000-0000-0000-0000-000000000001','ac100000-0000-0000-0000-000000000001','2026-12-28')$$);
select pg_temp.works('un''altra persona', $$insert into public.home_care_people(id,home_id,name) values ('ac000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','Zio')$$);
select pg_temp.refused('la visita fissa di un''altra persona no', $$insert into public.home_care_notes(care_id,care_slot_id,on_date) values ('ac000000-0000-0000-0000-000000000002','ac100000-0000-0000-0000-000000000001','2027-01-04')$$);
select pg_temp.refused('giorno della settimana sbagliato', $$insert into public.home_care_slots(care_id,weekday) values ('ac000000-0000-0000-0000-000000000001',8)$$);
select pg_temp.refused('ogni tre settimane no', $$insert into public.home_care_slots(care_id,weekday,every_weeks) values ('ac000000-0000-0000-0000-000000000001',1,3)$$);
select pg_temp.refused('stato sconosciuto', $$update public.home_care_notes set state='boh'$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_care_people set home_id=null$$);
select pg_temp.refused('né una visita a un''altra persona', $$update public.home_care_notes set care_id='ac000000-0000-0000-0000-000000000002'$$);
select pg_temp.works('personale', $$insert into public.home_care_people(name) values ('Papà')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quella personale di Anna', (select count(*)=2 from public.home_care_people);
select pg_temp.works('l''editor scrive nel diario', $$update public.home_care_notes set diary='Tutto bene' where on_date='2026-12-28'$$);
select pg_temp.works('e segna una cosa portata', $$update public.home_care_items set done_on='2026-12-28'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select diary='Tutto bene' from public.home_care_notes where state='done') and (select done_on is not null from public.home_care_items);
with x as (update public.home_care_notes set diary='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_care_people returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_care_items(care_id,title) values ('ac000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_care_people)+(select count(*) from public.home_care_slots)+(select count(*) from public.home_care_items)+(select count(*) from public.home_care_notes)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_care_people$$);
select pg_temp.refused('né il diario', $$select count(*) from public.home_care_notes$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_care_slots where id=:S;
insert into results select 'tolta la visita fissa, quella fatta resta nel diario', (select care_slot_id is null and diary='Tutto bene' from public.home_care_notes where id=:V);
select pg_temp.works('«Annulla» sulla visita fissa', $$select pg_temp.undo('home_care_slots','ac100000-0000-0000-0000-000000000001')$$);
insert into results select 'e ritrova la visita del diario', (select care_slot_id=:S from public.home_care_notes where id=:V);
delete from public.home_care_items where id=:I;
select pg_temp.works('«Annulla» su una cosa', $$select pg_temp.undo('home_care_items','ac200000-0000-0000-0000-000000000001')$$);
insert into public.home_care_notes(care_id,care_slot_id,on_date,who) values (:C,:S,'2027-01-04','Marco');
delete from public.home_care_people where id=:C;
insert into results select 'eliminata la persona, via tutto', (select count(*)=0 from public.home_care_slots) and (select count(*)=0 from public.home_care_items) and (select count(*)=0 from public.home_care_notes);
select pg_temp.works('«Annulla» sulla persona', $$select pg_temp.undo('home_care_people','ac000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con visite, diario e cose', (select count(*)=1 from public.home_care_slots where id=:S) and (select count(*)=1 from public.home_care_items where id=:I) and (select count(*)=3 from public.home_care_notes) and (select care_slot_id=:S from public.home_care_notes where on_date='2027-01-04');
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_accounts') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_care_people(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,8) g; end $$;
select pg_temp.refused('al massimo 10 persone', $$insert into public.home_care_people(user_id,home_id,name) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_care_people where home_id is not null) and (select count(*)=0 from public.home_care_notes);
select test, case when ok then 'ok' else 'NO' end from results;
