-- Prova locale di migrate_v124_accordi.sql.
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
\set C '''ad000000-0000-0000-0000-000000000001'''
\set R '''b4100000-0000-0000-0000-000000000001'''
\set L '''b4200000-0000-0000-0000-000000000001'''
\set S '''b4300000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_custody(id,home_id,children,home_a,home_b,starts_on,nights) values (:C,:H,'Luca e Sara','Mamma','Papà','2026-12-28',array['a','b']);
insert into public.home_custody_requests(id,custody_id,asked_by,from_on,to_on,place,back_from,back_to,message) values (:R,:C,'a','2027-02-01','2027-02-02','b','2027-02-09','2027-02-10','sono di turno');
insert into public.home_custody_log(id,custody_id,author,on_date,kind,body,shared) values (:L,:C,'a','2027-02-01','health','Un po'' di febbre',false);
insert into public.home_custody_support(id,custody_id,payer,amount_cents,due_day,starts_on) values (:S,:C,'b',35000,5,'2027-01-01');
insert into public.home_custody_payments(custody_id,month,paid_on,amount_cents) values (:C,'2027-01-01','2027-01-04',20000),(:C,'2027-01-01','2027-01-20',15000);
insert into public.home_custody_costs(custody_id,title,amount_cents,on_date,paid_by,planned,agreed,asked_on) values (:C,'Corso di nuoto',30000,'2027-02-01','a',true,'asked','2027-02-01');
insert into results select 'proposta, nota, assegno, versamenti, spesa da concordare', (select state='open' and answered_on is null from public.home_custody_requests) and (select not shared from public.home_custody_log) and (select payer='b' from public.home_custody_support) and (select sum(amount_cents)=35000 from public.home_custody_payments) and (select planned and agreed='asked' and sent_on is null from public.home_custody_costs) and (select reply_days=10 and refund_days=15 from public.home_custody);
select pg_temp.refused('una proposta al contrario', $$insert into public.home_custody_requests(custody_id,asked_by,from_on,to_on,place) values ('ad000000-0000-0000-0000-000000000001','a','2027-02-02','2027-02-01','b')$$);
select pg_temp.refused('un cambio in cambio a metà', $$insert into public.home_custody_requests(custody_id,asked_by,from_on,to_on,place,back_from) values ('ad000000-0000-0000-0000-000000000001','a','2027-02-01','2027-02-01','b','2027-02-03')$$);
select pg_temp.refused('una nota vuota', $$insert into public.home_custody_log(custody_id,author,on_date,body) values ('ad000000-0000-0000-0000-000000000001','a','2027-02-01','  ')$$);
select pg_temp.refused('un versamento a metà mese', $$insert into public.home_custody_payments(custody_id,month,paid_on,amount_cents) values ('ad000000-0000-0000-0000-000000000001','2027-01-15','2027-01-20',100)$$);
select pg_temp.refused('due importi dallo stesso giorno', $$insert into public.home_custody_support(custody_id,payer,amount_cents,starts_on) values ('ad000000-0000-0000-0000-000000000001','b',100,'2027-01-01')$$);
select pg_temp.refused('una risposta che non c''è', $$update public.home_custody_requests set state='forse'$$);
select pg_temp.refused('chi ha scritto una nota non si cambia', $$update public.home_custody_log set author='b'$$);
select pg_temp.refused('una proposta non passa a un altro calendario', $$update public.home_custody_requests set custody_id=gen_random_uuid()$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor risponde', $$update public.home_custody_requests set state='yes', answered_on='2027-01-30'$$);
select pg_temp.works('segna la risposta su una spesa e il conto mandato', $$update public.home_custody_costs set agreed='yes', planned=false, sent_on='2027-02-10'$$);
select pg_temp.works('e i giorni per rispondere', $$update public.home_custody set reply_days=7, refund_days=30$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select state='yes' from public.home_custody_requests) and (select count(*)=2 from public.home_custody_payments) and (select count(*)=1 from public.home_custody_log);
with x as (update public.home_custody_requests set state='no' returning 1) insert into results select 'ma non risponde', count(*)=0 from x;
with x as (delete from public.home_custody_payments returning 1) insert into results select 'né elimina i versamenti', count(*)=0 from x;
select pg_temp.refused('né scrive nel quaderno', $$insert into public.home_custody_log(custody_id,author,on_date,body) values ('ad000000-0000-0000-0000-000000000001','a','2027-02-01','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_custody_requests)+(select count(*) from public.home_custody_log)+(select count(*) from public.home_custody_support)+(select count(*) from public.home_custody_payments)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_custody_log$$);
select pg_temp.refused('né l''assegno', $$select count(*) from public.home_custody_support$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_custody_log where id=:L;
select pg_temp.works('«Annulla» su una nota', $$select pg_temp.undo('home_custody_log','b4200000-0000-0000-0000-000000000001')$$);
delete from public.home_custody where id=:C;
insert into results select 'eliminato il calendario, non resta niente', (select count(*) from public.home_custody_requests)+(select count(*) from public.home_custody_log)+(select count(*) from public.home_custody_support)+(select count(*) from public.home_custody_payments)=0;
select pg_temp.works('«Annulla» sul calendario', $$select pg_temp.undo('home_custody','ad000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna tutto', (select state='yes' from public.home_custody_requests where id=:R) and (select not shared from public.home_custody_log where id=:L) and (select amount_cents=35000 from public.home_custody_support where id=:S) and (select count(*)=2 from public.home_custody_payments) and (select agreed='yes' from public.home_custody_costs);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_custody_periods') ? 'parent';
insert into results select 'la preferenza e il tipo di avviso', (select column_default='true' from information_schema.columns where table_name='user_alert_preferences' and column_name='push_custody') and (select pg_get_constraintdef(oid) like '%''custody''%' from pg_constraint where conname='user_alerts_kind_check');
do $$ begin insert into public.home_custody_support(custody_id,payer,amount_cents,starts_on) select 'ad000000-0000-0000-0000-000000000001','b',100,date '2027-02-01'+g from generate_series(1,59) g; end $$;
select pg_temp.refused('al massimo 60 importi', $$insert into public.home_custody_support(custody_id,payer,amount_cents,starts_on) values ('ad000000-0000-0000-0000-000000000001','b',100,'2030-01-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_custody_requests) and (select count(*)=0 from public.home_custody_support);
select test, case when ok then 'ok' else 'NO' end from results;
