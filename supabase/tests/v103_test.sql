-- Prova locale di migrate_v103_pratiche.sql.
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
\set G '''91000000-0000-0000-0000-000000000001'''
\set L '''91000000-0000-0000-0000-000000000002'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_cards(id,home_id,kind,title,code,code_format,amount_cents,expires_on) values (:G,:H,'gift','Libreria','2000000000008','ean13',5000,'2027-03-01');
\set H '''10000000-0000-0000-0000-000000000001'''
\set P '''99000000-0000-0000-0000-000000000001'''
\set D '''99100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_procedures(id,home_id,kind,title,who,due_on) values (:P,:H,'isee','ISEE 2027','Famiglia','2027-02-28');
insert into public.home_procedure_docs(id,procedure_id,title) values (:D,:P,'Codice fiscale di tutti');
insert into results select 'una pratica con un documento da raccogliere', (select status='todo' and remind from public.home_procedures) and (select not have from public.home_procedure_docs);
select pg_temp.refused('conclusa senza il giorno', $$update public.home_procedures set status='done'$$);
select pg_temp.refused('un giorno di chiusura senza essere conclusa', $$update public.home_procedures set done_on='2027-01-10'$$);
select pg_temp.refused('ora senza il giorno dell''appuntamento', $$update public.home_procedures set appointment_time='09:00'$$);
select pg_temp.works('consegnata', $$update public.home_procedures set status='waiting', reference='INPS-123'$$);
select pg_temp.works('conclusa', $$update public.home_procedures set status='done', done_on='2027-01-20'$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_procedures set home_id=null$$);
select pg_temp.refused('un documento non cambia pratica', $$update public.home_procedure_docs set procedure_id=gen_random_uuid()$$);
select pg_temp.works('una pratica personale', $$insert into public.home_procedures(title) values ('Bonus')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor spunta un documento', $$update public.home_procedure_docs set have=true$$);
insert into results select 'e non vede quelle personali di Anna', (select count(*)=1 from public.home_procedures);
select pg_temp.refused('non firma per un altro', $$insert into public.home_procedure_docs(procedure_id,created_by,title) values ('99000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','Foto')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*) from public.home_procedures)+(select count(*) from public.home_procedure_docs)=2;
with x as (update public.home_procedure_docs set have=false returning 1) insert into results select 'ma non spunta', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_procedures)+(select count(*) from public.home_procedure_docs)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_procedures$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_procedure_docs where id=:D;
select pg_temp.works('«Annulla» su un documento', $$select pg_temp.undo('home_procedure_docs','99100000-0000-0000-0000-000000000001')$$);
delete from public.home_procedures where id=:P;
select pg_temp.works('«Annulla» sulla pratica', $$select pg_temp.undo('home_procedures','99000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i documenti già raccolti', (select reference='INPS-123' and status='done' from public.home_procedures where id=:P) and (select have from public.home_procedure_docs where id=:D);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_fuel_logs') ? 'parent' and private.v88_bin_config('home_trips') ? 'children' and private.v88_bin_config('bills') ? 'children';
select pg_temp.works('avviso di una pratica', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','procedure',gen_random_uuid(),'2027-02-21','x','x')$$);
select pg_temp.works('e di un viaggio', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','trip',gen_random_uuid(),'2027-02-21','x','x')$$);
select pg_temp.works('sessanta documenti', $$insert into public.home_procedure_docs(procedure_id,title) select '99000000-0000-0000-0000-000000000001','Foglio '||n from generate_series(1,59) n$$);
select pg_temp.refused('uno di più no', $$insert into public.home_procedure_docs(procedure_id,title) values ('99000000-0000-0000-0000-000000000001','Troppo')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*) from public.home_procedures where home_id is not null)+(select count(*) from public.home_procedure_docs)=0;
select test, case when ok then 'ok' else 'NO' end from results;
