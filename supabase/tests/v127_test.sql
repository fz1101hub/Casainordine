-- Prova locale di migrate_v127_busta_paga.sql.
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
\set C '''b3000000-0000-0000-0000-000000000001'''
\set D '''b3100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_shifts(id,home_id,who,starts_on,slots,roster) values (:C,:H,'Anna','2027-06-01',array[''],true);
insert into public.home_payslips(id,shift_id,month,night_qty,night_cents,overtime_hours) values (:D,:C,'2027-06-01',20,4300,2.5);
insert into results select 'la busta paga di giugno', (select night_unit='hours' and holiday_qty is null and overtime_hours=2.5 and settled_on is null from public.home_payslips);
select pg_temp.refused('lo stesso mese due volte', $$insert into public.home_payslips(shift_id,month) values ('b3000000-0000-0000-0000-000000000001','2027-06-01')$$);
select pg_temp.refused('un mese che comincia a metà', $$insert into public.home_payslips(shift_id,month) values ('b3000000-0000-0000-0000-000000000001','2027-07-15')$$);
select pg_temp.refused('più ore di quante ce ne sono in un mese', $$update public.home_payslips set worked_hours=745$$);
select pg_temp.refused('un''unità che non c''è', $$update public.home_payslips set night_unit='giorni'$$);
select pg_temp.refused('importo negativo', $$update public.home_payslips set night_cents=-1$$);
select pg_temp.refused('non passa ad altri turni', $$update public.home_payslips set shift_id=gen_random_uuid()$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor segna che ha chiesto', $$update public.home_payslips set asked_on='2027-07-28', night_unit='shifts', night_qty=3$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select asked_on='2027-07-28' from public.home_payslips);
with x as (update public.home_payslips set note='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_payslips returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_payslips(shift_id,month) values ('b3000000-0000-0000-0000-000000000001','2027-08-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_payslips);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_payslips$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_payslips where id=:D;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_payslips','b3100000-0000-0000-0000-000000000001')$$);
delete from public.home_shifts where id=:C;
insert into results select 'eliminati i turni, via anche la busta paga', (select count(*)=0 from public.home_payslips);
select pg_temp.works('«Annulla» sui turni', $$select pg_temp.undo('home_shifts','b3000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna anche la busta paga', (select night_qty=3 and night_unit='shifts' and shift_id=:C from public.home_payslips where id=:D);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_shifts') #>> '{children,3,as}' = 'swaps' and private.v88_bin_config('home_covers') is not null and private.v88_bin_config('home_workers') ? 'links';
do $$ begin insert into public.home_payslips(shift_id,month) select 'b3000000-0000-0000-0000-000000000001', (date '2030-01-01' + make_interval(months => g))::date from generate_series(1,599) g; end $$;
select pg_temp.refused('al massimo 600', $$insert into public.home_payslips(shift_id,month) values ('b3000000-0000-0000-0000-000000000001','2027-07-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_payslips);
select test, case when ok then 'ok' else 'NO' end from results;
