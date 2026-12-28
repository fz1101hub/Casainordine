-- Prova locale di migrate_v116_multe.sql.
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
\set C '''aa000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_fines(id,home_id,authority,kind,number,vehicle,happened_on,received_on,full_cents,reduced_cents,reduced_by,pay_by,judge_by,prefect_by,driver_by,points) values (:C,:H,'Comune di Milano','speed','V/123','Panda','2026-11-20','2026-12-10',17300,12110,'2026-12-15','2027-02-08','2027-01-09','2027-02-08','2027-02-08',3);
insert into results select 'una multa', (select remind and appeal='' and paid_on is null and points=3 from public.home_fines);
select pg_temp.works('senza sconto', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08')$$);
select pg_temp.refused('sconto senza la sua data', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,reduced_cents) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08',7000)$$);
select pg_temp.refused('sconto più alto dell''intero', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,reduced_cents,reduced_by) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08',12000,'2026-12-15')$$);
select pg_temp.refused('sconto dopo la scadenza', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,reduced_cents,reduced_by) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08',7000,'2027-03-15')$$);
select pg_temp.refused('arrivata prima del fatto', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by) values ('10000000-0000-0000-0000-000000000001','X','2026-12-11','2026-12-10',10000,'2027-02-08')$$);
select pg_temp.refused('ricorso senza giorno', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,appeal) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08','judge')$$);
select pg_temp.refused('esito senza ricorso', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,appeal_result) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08','won')$$);
select pg_temp.refused('pagata senza importo', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by,paid_on) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08','2026-12-12')$$);
select pg_temp.refused('importo zero', $$update public.home_fines set full_cents=0$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_fines set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_fines(authority,happened_on,received_on,full_cents,pay_by) values ('Prefettura','2026-12-01','2026-12-10',4200,'2027-02-08')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quella personale di Anna', (select count(*)=2 from public.home_fines);
select pg_temp.works('l''editor la segna pagata', $$update public.home_fines set paid_on='2026-12-14', paid_cents=12110 where authority='Comune di Milano'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select paid_cents=12110 and updated_at>=created_at from public.home_fines where authority='Comune di Milano');
with x as (update public.home_fines set notes='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_fines returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_fines(home_id,authority,happened_on,received_on,full_cents,pay_by) values ('10000000-0000-0000-0000-000000000001','X','2026-12-01','2026-12-10',10000,'2027-02-08')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_fines)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_fines$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_fines where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_fines','aa000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select paid_cents=12110 and reduced_by='2026-12-15' and driver_by='2027-02-08' from public.home_fines where id=:C);
reset role;
insert into results select 'avviso e preferenza', (select count(*)=1 from information_schema.columns where table_name='user_alert_preferences' and column_name='push_fines') and (select pg_get_constraintdef(oid) like '%fine%' and pg_get_constraintdef(oid) like '%policy%' from pg_constraint where conname='user_alerts_kind_check');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_fines(user_id,home_id,authority,happened_on,received_on,full_cents,pay_by) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'2026-12-01','2026-12-10',100,'2027-02-08' from generate_series(1,298) g; end $$;
select pg_temp.refused('al massimo 300', $$insert into public.home_fines(user_id,home_id,authority,happened_on,received_on,full_cents,pay_by) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','2026-12-01','2026-12-10',100,'2027-02-08')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_fines where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
