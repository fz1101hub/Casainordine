-- Prova locale di migrate_v86_condominio.sql.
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
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
set role authenticated;


-- ===== A (proprietaria) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('condominio con l''amministratore e i millesimi', $$insert into public.home_condos(id,home_id,name,address,admin_name,admin_phone,admin_pec,shares) values
 ('d1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Condominio Aurora','Via Roma 10','Studio Bianchi','011 123456','bianchi@pec.example','[{"name":"Proprietà","value":85.32,"total":1000},{"name":"Scale","value":120,"total":1000}]')$$);
select pg_temp.works('condominio personale', $$insert into public.home_condos(id,name) values ('d1000000-0000-0000-0000-000000000009','Mio condominio')$$);
select pg_temp.refused('millesimi oltre il totale', $$update public.home_condos set shares='[{"name":"Proprietà","value":1001,"total":1000}]' where id='d1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('tabella ripetuta', $$update public.home_condos set shares='[{"name":"Scale","value":1,"total":1000},{"name":"scale","value":2,"total":1000}]' where id='d1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('millesimi senza valore', $$update public.home_condos set shares='[{"name":"Scale","total":1000}]' where id='d1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('millesimi non numerici', $$update public.home_condos set shares='[{"name":"Scale","value":"85","total":1000}]' where id='d1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('assemblea con due convocazioni', $$insert into public.home_condo_meetings(id,home_id,condo_id,first_on,first_time,second_on,second_time,place,agenda) values
 ('d2000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','2027-01-20','06:00','2027-01-21','19:00','Sala parrocchiale','1. Bilancio')$$);
select pg_temp.refused('seconda convocazione lo stesso giorno', $$insert into public.home_condo_meetings(home_id,condo_id,first_on,second_on) values ('10000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','2027-01-20','2027-01-20')$$);
select pg_temp.refused('assemblea in uno spazio diverso dal condominio', $$insert into public.home_condo_meetings(condo_id,first_on) values ('d1000000-0000-0000-0000-000000000001','2027-01-20')$$);
select pg_temp.works('impegno di rate della casa e uno personale', $$insert into public.payment_plans(id,home_id,title) values ('d4000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Facciata'),('d4000000-0000-0000-0000-000000000002',null,'Personale')$$);
select pg_temp.works('lavori approvati con la propria parte', $$insert into public.home_condo_decisions(id,home_id,condo_id,meeting_id,kind,title,decided_on,vote,total_cents,share_table,share_cents,starts_on,ends_on,plan_id) values
 ('d3000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','work','Rifacimento facciata','2027-01-21','against',12000000,'Proprietà',1023840,'2027-04-01','2027-09-30','d4000000-0000-0000-0000-000000000001')$$);
select pg_temp.refused('fine dei lavori prima dell''inizio', $$update public.home_condo_decisions set ends_on='2027-03-01' where id='d3000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('rate di un altro spazio', $$update public.home_condo_decisions set plan_id='d4000000-0000-0000-0000-000000000002' where id='d3000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('assemblea di un altro condominio', $$insert into public.home_condo_decisions(condo_id,meeting_id,title,decided_on) values ('d1000000-0000-0000-0000-000000000009','d2000000-0000-0000-0000-000000000001','Prova','2027-01-21')$$);
select pg_temp.refused('spostare la decisione in un altro condominio', $$update public.home_condo_decisions set condo_id='d1000000-0000-0000-0000-000000000009' where id='d3000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('verbale arrivato', $$update public.home_condo_meetings set minutes='Approvata la facciata.', minutes_on='2027-02-03', attendance='going' where id='d2000000-0000-0000-0000-000000000001'$$);

-- ===== C (sola lettura) e D (fuori dalla casa) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'C vede condominio, assemblea e lavori della casa', (select count(*) from public.home_condos)=1 and (select count(*) from public.home_condo_meetings)=1 and (select count(*) from public.home_condo_decisions)=1;
select pg_temp.refused('C non aggiunge assemblee', $$insert into public.home_condo_meetings(home_id,condo_id,first_on) values ('10000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','2027-05-01')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_condos set name='Altro' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_condo_decisions returning 1) insert into touched select count(*) from x;
insert into results select 'C non cambia né cancella', (select sum(n) from touched)=0;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'D non vede niente', (select count(*) from public.home_condos)=0 and (select count(*) from public.home_condo_meetings)=0 and (select count(*) from public.home_condo_decisions)=0;

-- ===== B (editor): documento di un altro, cestino =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('documento personale di B', $$insert into public.home_documents(id,name,doc_type,mime_type,storage_path,file_size) values ('d5000000-0000-0000-0000-000000000001','Verbale','condominio','application/pdf','00000000-0000-0000-0000-00000000000b/v.pdf',10)$$);
select pg_temp.refused('verbale personale di B su un''assemblea della casa', $$update public.home_condo_meetings set document_id='d5000000-0000-0000-0000-000000000001' where id='d2000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('B elimina l''assemblea', $$delete from public.home_condo_meetings where id='d2000000-0000-0000-0000-000000000001'$$);
insert into results select 'la decisione resta, senza assemblea', (select meeting_id is null from public.home_condo_decisions where id='d3000000-0000-0000-0000-000000000001');
select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_condo_meetings'));
insert into results select '«Annulla»: torna l''assemblea con la sua decisione e il verbale', (select meeting_id='d2000000-0000-0000-0000-000000000001' from public.home_condo_decisions where id='d3000000-0000-0000-0000-000000000001')
 and (select minutes='Approvata la facciata.' and second_time='19:00' from public.home_condo_meetings);
select pg_temp.works('B elimina il condominio', $$delete from public.home_condos where id='d1000000-0000-0000-0000-000000000001'$$);
insert into results select 'nel cestino una voce sola, con assemblee e decisioni', (select count(*) from public.home_recycle_bin where restored_at is null)=1 and (select jsonb_array_length(snapshot->'meetings')=1 and jsonb_array_length(snapshot->'decisions')=1 from public.home_recycle_bin where source_table='home_condos');
reset role;
delete from public.payment_plans where id='d4000000-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_condos'));
insert into results select 'torna tutto; le rate tolte nel frattempo restano vuote', (select meeting_id='d2000000-0000-0000-0000-000000000001' and plan_id is null and share_cents=1023840 from public.home_condo_decisions) and (select count(*) from public.home_condos where home_id is not null)=1;
select pg_temp.works('B elimina la decisione e poi il condominio', $$delete from public.home_condo_decisions where id='d3000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('(condominio)', $$delete from public.home_condos where id='d1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('la decisione non torna senza il condominio', $$select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_condo_decisions' and restored_at is null))$$);

reset role;
select pg_temp.works('avviso di tipo condo accettato', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','condo','d2000000-0000-0000-0000-000000000001','2027-01-18','Assemblea','x')$$);
insert into results select 'funzioni interne non chiamabili, anonimi senza permessi', not has_function_privilege('authenticated','private.v86_child_guard()','execute')
 and not has_function_privilege('authenticated','private.v83_restore(public.home_recycle_bin)','execute') and not has_table_privilege('anon','public.home_condos','select') and not has_table_privilege('anon','public.home_condo_meetings','select');
insert into public.home_condos(user_id,name) select '00000000-0000-0000-0000-00000000000d','C'||g||' prova' from generate_series(1,10) g;
select pg_temp.refused('l''undicesimo condominio rifiutato', $$insert into public.home_condos(user_id,name) values ('00000000-0000-0000-0000-00000000000d','Troppi')$$);
-- Le sezioni di prima passano ancora dal cestino.
insert into public.home_occasions(id,user_id,home_id,name,month,day) values ('c1000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Prova',5,5);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_occasions where id='c1000000-0000-0000-0000-000000000005';
select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_occasions'));
insert into results select 'ricorrenze: cestino come prima', (select count(*) from public.home_occasions)=1;
reset role;
delete from public.homes where id='10000000-0000-0000-0000-000000000001';
insert into results select 'casa cancellata: condominio via', (select count(*) from public.home_condos where home_id is not null)=0 and (select count(*) from public.home_condo_decisions)=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
