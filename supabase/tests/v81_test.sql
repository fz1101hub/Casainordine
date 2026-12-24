-- Prova locale di migrate_v81_colf_badanti.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it'),
 ('00000000-0000-0000-0000-00000000000c','c@x.it'),('00000000-0000-0000-0000-00000000000d','d@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','viewer'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','c@x.it','editor')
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
insert into public.home_documents(id,user_id,home_id,name,mime_type,storage_path,file_size) values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Ricevuta INPS.pdf','application/pdf','00000000-0000-0000-0000-00000000000a/inps.pdf',100),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a',null,'Mia.pdf','application/pdf','00000000-0000-0000-0000-00000000000a/mia.pdf',100);
select pg_temp.works('colf a ore nella casa', $$insert into public.home_workers(id,home_id,name,role,pay_type,pay_cents,weekly_hours,started_on,inps_code) values
 ('91000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Maria','cleaner','hourly',950,12,'2025-03-01','1234567890')$$);
select pg_temp.refused('ruolo sconosciuto rifiutato', $$update public.home_workers set role='maggiordomo' where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('81 ore a settimana rifiutate', $$update public.home_workers set weekly_hours=81 where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('fine prima dell''inizio rifiutata', $$update public.home_workers set ended_on='2025-01-01' where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('paga zero rifiutata', $$update public.home_workers set pay_cents=0 where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('spostare il collaboratore nello spazio personale rifiutato', $$update public.home_workers set home_id=null where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('4 ore lunedì', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-21',4)$$);
select pg_temp.refused('25 ore in un giorno rifiutate', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-22',25)$$);
select pg_temp.refused('ore con un importo rifiutate', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours,amount_cents) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-22',3,100)$$);
select pg_temp.works('stipendio di dicembre', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period) values ('91000000-0000-0000-0000-000000000001','pay','2026-12-31',45600,'2026-12')$$);
select pg_temp.works('tredicesima (mese 13)', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period) values ('91000000-0000-0000-0000-000000000001','pay','2026-12-20',41000,'2026-13')$$);
select pg_temp.refused('stipendio senza mese rifiutato', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents) values ('91000000-0000-0000-0000-000000000001','pay','2026-12-31',45600)$$);
select pg_temp.refused('mese 14 rifiutato', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period) values ('91000000-0000-0000-0000-000000000001','pay','2026-12-31',100,'2026-14')$$);
select pg_temp.works('contributi del 3° trimestre con la ricevuta della casa', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period,document_id) values
 ('91000000-0000-0000-0000-000000000001','inps','2026-10-09',18750,'2026-Q3','30000000-0000-0000-0000-000000000001')$$);
select pg_temp.refused('contributi con un mese al posto del trimestre rifiutati', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period) values ('91000000-0000-0000-0000-000000000001','inps','2026-10-09',100,'2026-09')$$);
select pg_temp.refused('ricevuta personale su un collaboratore della casa rifiutata', $$insert into public.home_worker_entries(worker_id,kind,on_date,amount_cents,period,document_id) values
 ('91000000-0000-0000-0000-000000000001','inps','2026-07-09',18000,'2026-Q2','30000000-0000-0000-0000-000000000002')$$);
select pg_temp.works('babysitter personale a mese', $$insert into public.home_workers(id,name,role,pay_type,pay_cents) values ('91000000-0000-0000-0000-000000000002','Giulia','babysitter','monthly',80000)$$);
-- Limite: 20 collaboratori personali (uno c'è già).
select pg_temp.works('altri 19 collaboratori personali', $$insert into public.home_workers(name) select 'Persona ' || g from generate_series(1,19) g$$);
select pg_temp.refused('il 21° collaboratore rifiutato', $$insert into public.home_workers(name) values ('Troppi')$$);

-- ===== B (sola lettura) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'lettore vede la colf e le sue voci, non i collaboratori personali di A',
 (select count(*) from public.home_workers where home_id='10000000-0000-0000-0000-000000000001')=1
 and (select count(*) from public.home_worker_entries)=4 and (select count(*) from public.home_workers where home_id is null)=0;
select pg_temp.refused('lettore non segna ore', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-23',2)$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_workers set notes='x' where id='91000000-0000-0000-0000-000000000001' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_worker_entries returning 1) insert into touched select count(*) from x;
insert into results select 'lettore non cambia né cancella', (select sum(n) from touched)=0;

-- ===== C (editor) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('editor segna 3 ore', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-23',3)$$);
select pg_temp.works('editor segna la fine del rapporto', $$update public.home_workers set ended_on='2026-12-31' where id='91000000-0000-0000-0000-000000000001'$$);

-- ===== D (estranea) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'estranea non vede niente',
 (select count(*) from public.home_workers)=0 and (select count(*) from public.home_worker_entries)=0;
select pg_temp.refused('estranea non scrive nella casa', $$insert into public.home_workers(home_id,name) values ('10000000-0000-0000-0000-000000000001','Intrusa')$$);
select pg_temp.refused('estranea non aggiunge voci', $$insert into public.home_worker_entries(worker_id,kind,on_date,hours) values ('91000000-0000-0000-0000-000000000001','hours','2026-12-23',1)$$);

reset role;
insert into results select 'avvisi di tipo «staff» accettati; notifiche accese di solito',
 exists(select 1 from pg_constraint where conname='user_alerts_kind_check' and pg_get_constraintdef(oid) like '%staff%')
 and (select column_default from information_schema.columns where table_name='user_alert_preferences' and column_name='push_staff')='true';
insert into results select 'anonimi senza permessi; funzioni interne non eseguibili',
 not has_table_privilege('anon','public.home_workers','select') and not has_table_privilege('anon','public.home_worker_entries','select')
 and not has_function_privilege('authenticated','private.v81_limit()','execute')
 and not has_function_privilege('authenticated','private.v81_document_guard()','execute')
 and not has_function_privilege('anon','private.v81_worker_access(uuid,boolean)','execute');
delete from public.home_documents where id='30000000-0000-0000-0000-000000000001';
insert into results select 'ricevuta cancellata: collegamento tolto, voce rimasta',
 (select count(*) from public.home_worker_entries where kind='inps' and document_id is null)=1;
delete from public.home_workers where id='91000000-0000-0000-0000-000000000001';
insert into results select 'collaboratore cancellato con le sue voci', (select count(*) from public.home_worker_entries)=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
