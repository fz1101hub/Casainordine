-- Prova locale di migrate_v83_annulla_novita.sql: differenziata, turni, colf e menu nel cestino con le righe
-- collegate e ripristinati com'erano; niente voci doppie per le righe in cascata né quando si cancella la
-- casa; collegamenti tolti nel frattempo vuoti; chi può solo leggere non ripristina.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000083a1','anna83@x.it',now()),('00000000-0000-0000-0000-0000000083b1','bruno83@x.it',now()),
 ('00000000-0000-0000-0000-0000000083c1','carla83@x.it',now()),('00000000-0000-0000-0000-0000000083d1','dora83@x.it',now());
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000083','Casa del cestino 83','00000000-0000-0000-0000-0000000083a1');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-0000000083a1','anna83@x.it','owner'),
 ('10000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-0000000083b1','bruno83@x.it','editor'),
 ('10000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-0000000083c1','carla83@x.it','viewer')
 on conflict do nothing;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text, why text default null) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when why is not null and sqlerrm not like why then ' — ' || sqlerrm else '' end, why is null or sqlerrm like why); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
create or replace function pg_temp.bin(tab text, rec text) returns uuid language sql as $$
 select id from public.home_recycle_bin where source_table=tab and record_id=rec::uuid and restored_at is null $$;
set role authenticated;

-- ===== Bruno (editor) scrive le voci nella casa =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000083b1');
insert into public.home_waste_rules(id,home_id,kind,weekdays,notes) values ('83000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000083','paper','{2}','Mastello blu');
insert into public.home_waste_days(id,home_id,type,rule_id,on_date,to_date) values ('83000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000083','move','83000000-0000-0000-0000-000000000001','2026-12-29','2026-12-30');
insert into public.home_waste_days(id,home_id,type,on_date,notes) values ('83000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000083','bulky','2027-01-12','Divano');
insert into public.home_chores(id,home_id,title,every_days,next_on,people) values ('83000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000083','Bagno',7,'2026-12-24',
 '[{"name":"Bruno","user_id":"00000000-0000-0000-0000-0000000083b1"},{"name":"Carla","user_id":"00000000-0000-0000-0000-0000000083c1"},{"name":"Luca"}]');
select public.v80_chore_done('83000000-0000-0000-0000-000000000004','2026-12-24');
insert into public.home_documents(id,user_id,home_id,name,mime_type,storage_path,file_size) values
 ('83000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-0000000083b1','10000000-0000-0000-0000-000000000083','Ricevuta.pdf','application/pdf','00000000-0000-0000-0000-0000000083b1/r.pdf',100);
insert into public.home_workers(id,home_id,name,pay_cents) values ('83000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000083','Maria',950);
insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('83000000-0000-0000-0000-000000000005','hours','2026-12-21',4);
insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period,document_id) values ('83000000-0000-0000-0000-000000000005','inps','2026-10-09',18750,'2026-Q3','83000000-0000-0000-0000-000000000009');
insert into public.home_meals(id,home_id,on_date,title,ingredients) values ('83000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000083','2026-12-28','Pasta','[{"name":"Pasta","qty":"500 g"}]');

-- ===== Anna elimina e annulla =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000083a1');
delete from public.home_waste_rules where id='83000000-0000-0000-0000-000000000001';
insert into results select 'ritiro eliminato: una voce sola nel cestino, con il suo spostamento dentro',
 (select count(*) from public.home_recycle_bin where home_id='10000000-0000-0000-0000-000000000083')=1
 and (select jsonb_array_length(snapshot->'days') from public.home_recycle_bin where id=pg_temp.bin('home_waste_rules','83000000-0000-0000-0000-000000000001'))=1
 and (select count(*) from public.home_waste_days where id='83000000-0000-0000-0000-000000000002')=0;
insert into results select 'nel registro: eliminazione di Anna',
 exists(select 1 from public.home_audit_log where source_table='home_waste_rules' and action='DELETE' and actor_id='00000000-0000-0000-0000-0000000083a1' and record_id='83000000-0000-0000-0000-000000000001');
select pg_temp.works('ritiro ripristinato', $$select public.v20_restore_deleted(pg_temp.bin('home_waste_rules','83000000-0000-0000-0000-000000000001'))$$);
insert into results select 'il ritiro torna di Bruno, con giorni, note e spostamento',
 exists(select 1 from public.home_waste_rules where id='83000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-0000000083b1' and weekdays='{2}' and notes='Mastello blu')
 and exists(select 1 from public.home_waste_days where id='83000000-0000-0000-0000-000000000002' and to_date='2026-12-30' and rule_id='83000000-0000-0000-0000-000000000001');
insert into results select 'nel registro: ripristino', exists(select 1 from public.home_audit_log where source_table='home_waste_rules' and action='RESTORE');
insert into results select 'una voce ripristinata non è più nel cestino da annullare', pg_temp.bin('home_waste_rules','83000000-0000-0000-0000-000000000001') is null;

-- Un giorno speciale da solo; poi senza il suo ritiro.
delete from public.home_waste_days where id='83000000-0000-0000-0000-000000000002';
delete from public.home_waste_rules where id='83000000-0000-0000-0000-000000000001';
select pg_temp.refused('giorno speciale senza il suo ritiro: rifiutato con il motivo', $$select public.v20_restore_deleted(pg_temp.bin('home_waste_days','83000000-0000-0000-0000-000000000002'))$$, '%ripristina prima il ritiro%');
select public.v20_restore_deleted(pg_temp.bin('home_waste_rules','83000000-0000-0000-0000-000000000001'));
select pg_temp.works('dopo il ritiro torna anche il giorno speciale', $$select public.v20_restore_deleted(pg_temp.bin('home_waste_days','83000000-0000-0000-0000-000000000002'))$$);
delete from public.home_waste_days where id='83000000-0000-0000-0000-000000000003';
select pg_temp.works('ingombranti ripristinati', $$select public.v20_restore_deleted(pg_temp.bin('home_waste_days','83000000-0000-0000-0000-000000000003'))$$);

-- Faccenda con il registro; intanto Carla esce dalla casa.
delete from public.home_chores where id='83000000-0000-0000-0000-000000000004';
insert into results select 'faccenda nel cestino con il registro', (select jsonb_array_length(snapshot->'log') from public.home_recycle_bin where id=pg_temp.bin('home_chores','83000000-0000-0000-0000-000000000004'))=1;
reset role;
delete from public.home_members where home_id='10000000-0000-0000-0000-000000000083' and user_id='00000000-0000-0000-0000-0000000083c1';
set role authenticated;
select pg_temp.works('faccenda ripristinata anche se Carla è uscita', $$select public.v20_restore_deleted(pg_temp.bin('home_chores','83000000-0000-0000-0000-000000000004'))$$);
insert into results select 'turno e ordine com''erano: Carla resta con il nome, Bruno con l''account',
 (select people from public.home_chores where id='83000000-0000-0000-0000-000000000004')='[{"name":"Bruno","user_id":"00000000-0000-0000-0000-0000000083b1"},{"name":"Carla"},{"name":"Luca"}]'::jsonb
 and (select turn from public.home_chores where id='83000000-0000-0000-0000-000000000004')=1
 and (select count(*) from public.home_chore_log where chore_id='83000000-0000-0000-0000-000000000004' and done_by_name='Bruno')=1;

-- Collaboratrice con le voci; intanto la ricevuta sparisce.
delete from public.home_workers where id='83000000-0000-0000-0000-000000000005';
reset role;
delete from public.home_documents where id='83000000-0000-0000-0000-000000000009';
set role authenticated;
select pg_temp.works('collaboratrice ripristinata', $$select public.v20_restore_deleted(pg_temp.bin('home_workers','83000000-0000-0000-0000-000000000005'))$$);
insert into results select 'ore e contributi com''erano, ricevuta tolta vuota',
 (select count(*) from public.home_worker_entries where worker_id='83000000-0000-0000-0000-000000000005')=2
 and exists(select 1 from public.home_worker_entries where worker_id='83000000-0000-0000-0000-000000000005' and kind='inps' and amount_cents=18750 and document_id is null);

-- Pasto; una colonna che nel pacchetto non c'è prende il suo valore iniziale.
delete from public.home_meals where id='83000000-0000-0000-0000-000000000006';
reset role;
update public.home_recycle_bin set snapshot=snapshot - 'notes' where source_table='home_meals';
insert into public.home_members(home_id,user_id,email,role) values ('10000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-0000000083c1','carla83@x.it','viewer');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000083c1');
select pg_temp.refused('chi può solo leggere non ripristina', $$select public.v20_restore_deleted(pg_temp.bin('home_meals','83000000-0000-0000-0000-000000000006'))$$, '%Accesso negato%');
select pg_temp.as_user('00000000-0000-0000-0000-0000000083d1');
insert into results select 'estranea non vede il cestino', (select count(*) from public.home_recycle_bin)=0;
select pg_temp.as_user('00000000-0000-0000-0000-0000000083a1');
select pg_temp.works('pasto ripristinato', $$select public.v20_restore_deleted(pg_temp.bin('home_meals','83000000-0000-0000-0000-000000000006'))$$);
insert into results select 'pasto con gli ingredienti; note mancanti al valore iniziale',
 exists(select 1 from public.home_meals where id='83000000-0000-0000-0000-000000000006' and notes='' and ingredients='[{"name":"Pasta","qty":"500 g"}]'::jsonb);
select pg_temp.refused('non si ripristina due volte', $$select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_meals'))$$, '%non più recuperabile%');

-- Spazio personale di Dora.
select pg_temp.as_user('00000000-0000-0000-0000-0000000083d1');
insert into public.home_chores(id,title,next_on,people) values ('83000000-0000-0000-0000-000000000007','Stirare','2026-12-24','[{"name":"Dora","user_id":"00000000-0000-0000-0000-0000000083d1"}]');
delete from public.home_chores where id='83000000-0000-0000-0000-000000000007';
select pg_temp.works('faccenda personale ripristinata', $$select public.v20_restore_deleted(pg_temp.bin('home_chores','83000000-0000-0000-0000-000000000007'))$$);
insert into results select 'la faccenda personale resta di Dora con il suo account',
 exists(select 1 from public.home_chores where id='83000000-0000-0000-0000-000000000007' and home_id is null and people->0->>'user_id'='00000000-0000-0000-0000-0000000083d1');

reset role;
-- Pulizie del server: niente cestino. Tipo sconosciuto rifiutato. Casa cancellata: niente voci orfane.
select set_config('request.jwt.claims','',false);
delete from public.home_meals where id='83000000-0000-0000-0000-000000000006';
insert into results select 'eliminazione del server: niente cestino', pg_temp.bin('home_meals','83000000-0000-0000-0000-000000000006') is null;
insert into results select 'funzioni interne non eseguibili; ripristino solo per chi ha un account',
 not has_function_privilege('authenticated','private.v83_restore(public.home_recycle_bin)','execute') and not has_function_privilege('authenticated','private.v83_insert(text,jsonb)','execute')
 and not has_function_privilege('authenticated','private.v83_to_bin()','execute') and not has_function_privilege('authenticated','private.v83_clean_links(jsonb,uuid)','execute')
 and not has_function_privilege('anon','public.v20_restore_deleted(uuid)','execute') and has_function_privilege('authenticated','public.v20_restore_deleted(uuid)','execute');
select pg_temp.as_user('00000000-0000-0000-0000-0000000083a1');
select pg_temp.works('la casa si cancella con tutto dentro', $$delete from public.homes where id='10000000-0000-0000-0000-000000000083'$$);
insert into results select 'casa cancellata: niente voci nel cestino né righe rimaste',
 (select count(*) from public.home_recycle_bin where home_id='10000000-0000-0000-0000-000000000083')=0 and (select count(*) from public.home_waste_rules where home_id='10000000-0000-0000-0000-000000000083')=0;
select pg_temp.works('l''account si cancella', $$delete from auth.users where id='00000000-0000-0000-0000-0000000083d1'$$);
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
