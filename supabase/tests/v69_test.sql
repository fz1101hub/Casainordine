-- Prova locale di migrate_v69_audit_sicurezza.sql (audit del 1° dicembre 2026).
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-00000000000a','locatore@x.it',now()),('00000000-0000-0000-0000-00000000000b','inquilina@x.it',now()),
 ('00000000-0000-0000-0000-00000000000c','estraneo@x.it',now());
create or replace function pg_temp.as_user(u text, mail text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated','email',mail)::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
-- Rifiuto atteso: solo errori di permesso o dei controlli (non colonne o funzioni sbagliate).
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — ' || sqlerrm else '' end,
 sqlstate = '42501' or sqlstate not like '42%'); end $$;
grant execute on function pg_temp.refused(text,text) to authenticated;
insert into storage.buckets(id,name) values ('lease-files','lease-files'),('house-documents','house-documents') on conflict do nothing;
set role authenticated;

-- ===== 1. Verbali: foto dopo la firma =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into public.home_leases(id,property_label,tenant_email,start_on) values
 ('90000000-0000-0000-0000-000000000001','Bilocale','inquilina@x.it','2027-01-01');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b','inquilina@x.it');
select public.v49_accept_lease('90000000-0000-0000-0000-000000000001');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into public.home_lease_reports(id,lease_id,kind,rooms,readings) values
 ('a0000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001','check_in','[]','[]');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('lease-files','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg','00000000-0000-0000-0000-00000000000a','{"size":1000}');
insert into public.home_lease_photos(id,report_id,storage_path) values
 ('b0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg');
select public.v49_sign_report('a0000000-0000-0000-0000-000000000001');
insert into results select 'locatore ha firmato', (select landlord_signed_at is not null from public.home_lease_reports);
-- L'inquilina toglie la foto del locatore: la firma del locatore si azzera.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b','inquilina@x.it');
delete from storage.objects where bucket_id='lease-files' and name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg';
insert into results select 'file citato da una foto: resta', (select count(*) from storage.objects where name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg')=1;
delete from public.home_lease_photos where id='b0000000-0000-0000-0000-000000000001';
insert into results select 'foto tolta: firme azzerate', (select landlord_signed_at is null and tenant_signed_at is null from public.home_lease_reports);
-- Poi il file si può cancellare (la riga non c'è più), come fa l'app.
delete from storage.objects where bucket_id='lease-files' and name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg';
insert into results select 'file senza foto: si cancella', (select count(*) from storage.objects where name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000001.jpg')=0;
-- Firma dell'inquilina, poi il locatore aggiunge una foto: firma azzerata.
select public.v49_sign_report('a0000000-0000-0000-0000-000000000001');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('lease-files','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.jpg','00000000-0000-0000-0000-00000000000a','{"size":1000}');
insert into public.home_lease_photos(report_id,storage_path) values
 ('a0000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.jpg');
insert into results select 'foto aggiunta: firme azzerate', (select landlord_signed_at is null and tenant_signed_at is null from public.home_lease_reports);
-- Firmano tutti e due: niente più cambi, né sulle foto né sui file.
select public.v49_sign_report('a0000000-0000-0000-0000-000000000001');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b','inquilina@x.it');
select public.v49_sign_report('a0000000-0000-0000-0000-000000000001');
insert into results select 'firmato da entrambi', (select landlord_signed_at is not null and tenant_signed_at is not null from public.home_lease_reports);
delete from storage.objects where bucket_id='lease-files' and name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.jpg';
insert into results select 'file di un verbale firmato: resta', (select count(*) from storage.objects where name='90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000002.jpg')=1;
-- Un percorso citato da una foto non si può riempire dopo (riga scritta prima del file), in un
-- verbale nuovo non ancora firmato.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into public.home_lease_reports(id,lease_id,kind,rooms,readings) values
 ('a0000000-0000-0000-0000-000000000002','90000000-0000-0000-0000-000000000001','check_out','[]','[]');
insert into public.home_lease_photos(report_id,storage_path) values
 ('a0000000-0000-0000-0000-000000000002','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000003.jpg');
select pg_temp.refused('percorso già citato: non si carica un file nuovo',
 $s$insert into storage.objects(bucket_id,name,owner_id) values ('lease-files','90000000-0000-0000-0000-000000000001/d0000000-0000-0000-0000-000000000003.jpg','00000000-0000-0000-0000-00000000000a')$s$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c','estraneo@x.it');
select pg_temp.refused('estraneo non carica nella cartella del contratto',
 $s$insert into storage.objects(bucket_id,name,owner_id) values ('lease-files','90000000-0000-0000-0000-000000000001/x.jpg','00000000-0000-0000-0000-00000000000c')$s$);

-- ===== 2. Spazio: le foto dei verbali contano =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c','estraneo@x.it');
insert into public.home_leases(id,property_label,tenant_email,start_on) values
 ('90000000-0000-0000-0000-000000000002','Mio','nessuno@x.it','2027-01-01');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('lease-files','90000000-0000-0000-0000-000000000002/grande.jpg','00000000-0000-0000-0000-00000000000c','{"size":209715200}');
insert into results select 'foto dei verbali nello spazio usato', public.v36_my_storage_used() = 209715200;
select pg_temp.refused('oltre i 200 MB: niente altre foto',
 $s$insert into storage.objects(bucket_id,name,owner_id,metadata) values ('lease-files','90000000-0000-0000-0000-000000000002/altra.jpg','00000000-0000-0000-0000-00000000000c','{"size":10}')$s$);
select pg_temp.refused('oltre i 200 MB: niente documenti',
 $s$insert into storage.objects(bucket_id,name,owner_id,metadata) values ('house-documents','00000000-0000-0000-0000-00000000000c/doc.pdf','00000000-0000-0000-0000-00000000000c','{"size":10}')$s$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into results select 'lo spazio di un altro non conta', public.v36_my_storage_used() = 1000;

-- ===== 3. Spese detraibili: voce citata dello stesso spazio =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
select public.create_home('Casa A');
insert into public.bills(id,title,amount,due_date,paid_at,home_id) select 'c0000000-0000-0000-0000-000000000001','Luce',50,'2026-03-01',now(),id from public.homes limit 1;
insert into public.bills(id,title,amount,due_date,paid_at) values ('c0000000-0000-0000-0000-000000000002','Gas personale',40,'2026-03-01',now());
-- Il locatore aggiunge la bolletta di casa alle spese della casa: va.
insert into public.home_tax_items(home_id,tax_year,category,description,amount_cents,source,source_id)
 select id,2026,'other','Luce',5000,'bill','c0000000-0000-0000-0000-000000000001' from public.homes limit 1;
insert into results select 'bolletta di casa nelle spese della casa', (select count(*) from public.home_tax_items)=1;
select pg_temp.refused('bolletta di casa nelle spese personali: no',
 $s$insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'other','Luce',5000,'bill','c0000000-0000-0000-0000-000000000001')$s$);
insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'other','Gas',4000,'bill','c0000000-0000-0000-0000-000000000002');
insert into results select 'bolletta personale nelle spese personali', (select count(*) from public.home_tax_items where source_id='c0000000-0000-0000-0000-000000000002')=1;
-- Un estraneo non occupa la chiave di una bolletta altrui e non scopre se esiste.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c','estraneo@x.it');
create temp table codes(k text, code text);
grant all on codes to authenticated;
do $$ begin
 begin insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'other','Voce',1,'bill','c0000000-0000-0000-0000-000000000002');
 exception when others then insert into codes values ('esiste', sqlstate); end;
 begin insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'other','Voce',1,'bill','c0000000-0000-0000-0000-0000000000ff');
 exception when others then insert into codes values ('non esiste', sqlstate); end;
end $$;
insert into results select 'estraneo: stessa risposta per bollette esistenti e non', (select count(distinct code)=1 and count(*)=2 and min(code)='23514' from codes);
select pg_temp.refused('estraneo: spesa di un animale altrui no',
 $s$insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'veterinary','Voce',1,'pet_log','c0000000-0000-0000-0000-000000000002')$s$);
select pg_temp.refused('estraneo: spesa di casa altrui no',
 $s$insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'other','Voce',1,'home_expense','c0000000-0000-0000-0000-000000000002')$s$);
select pg_temp.refused('estraneo: spesa di un lavoro altrui no',
 $s$insert into public.home_tax_items(tax_year,category,description,amount_cents,source,source_id) values (2026,'renovation','Voce',1,'project_expense','c0000000-0000-0000-0000-000000000002')$s$);
insert into public.home_tax_items(tax_year,category,description,amount_cents) values (2026,'medical','Visita',8000);
insert into results select 'voci manuali come prima', (select count(*) from public.home_tax_items where source='manual')=1;

-- ===== 4. Schede SOS fuori dal registro =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','locatore@x.it');
insert into public.home_emergency_cards(home_id,title,location_hint) select id,'Cassaforte dietro il quadro','camera' from public.homes limit 1;
insert into results select 'registro: niente titolo della scheda SOS',
 (select bool_and(summary='Scheda SOS') and count(*)>=1 from public.home_audit_log where source_table='home_emergency_cards');
insert into results select 'registro: le altre voci come prima',
 (select count(*)>=1 from public.home_audit_log where source_table<>'home_emergency_cards' and summary not in ('Scheda SOS','Elemento'));

-- ===== 5 e 6. Solo il server =====
insert into results select 'elenco dei file orfani: non per chi ha fatto l''accesso',
 not has_function_privilege('authenticated','public.v69_orphan_document_files(integer)','execute')
 and not has_function_privilege('anon','public.v69_orphan_document_files(integer)','execute');
reset role;
insert into storage.objects(bucket_id,name,created_at) values ('house-documents','00000000-0000-0000-0000-00000000000a/orfano.pdf',now()-interval '3 days'),
 ('house-documents','00000000-0000-0000-0000-00000000000a/appena.pdf',now());
insert into results select 'file orfani: solo quelli vecchi senza documento',
 (select array_agg(name) from public.v69_orphan_document_files(10)) = array['00000000-0000-0000-0000-00000000000a/orfano.pdf'];
insert into results select 'notifiche rinviate con la casa', exists(select 1 from information_schema.columns where table_name='push_deferred' and column_name='home_id');
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
