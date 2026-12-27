-- Prova locale di migrate_v109_fotovoltaico.sql.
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
\set C '''a3000000-0000-0000-0000-000000000001'''
\set E '''a3100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_solar_systems(id,home_id,name,power_kwp,installed_on,cost_cents,support_cents) values (:C,:H,'Tetto',4.5,'2024-05-01',900000,450000);
insert into public.home_solar_readings(id,system_id,month,produced_kwh,exported_kwh,earned_cents) values (:E,:C,'2026-06-01',620.5,380,3800);
insert into results select 'un impianto e un mese', (select not battery from public.home_solar_systems) and (select exported_kwh=380 from public.home_solar_readings);
select pg_temp.refused('lo stesso mese due volte no', $$insert into public.home_solar_readings(system_id,month,produced_kwh) values ('a3000000-0000-0000-0000-000000000001','2026-06-01',1)$$);
select pg_temp.refused('solo il primo del mese', $$insert into public.home_solar_readings(system_id,month,produced_kwh) values ('a3000000-0000-0000-0000-000000000001','2026-07-15',1)$$);
select pg_temp.refused('in rete più di quanto prodotto no', $$insert into public.home_solar_readings(system_id,month,produced_kwh,exported_kwh) values ('a3000000-0000-0000-0000-000000000001','2026-07-01',10,11)$$);
select pg_temp.refused('contributi più alti del costo no', $$update public.home_solar_systems set support_cents=900001$$);
select pg_temp.refused('potenza zero no', $$insert into public.home_solar_systems(home_id,name,power_kwp,installed_on) values ('10000000-0000-0000-0000-000000000001','X',0,'2024-05-01')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_solar_systems set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_solar_systems(name,power_kwp,installed_on) values ('Balcone',0.8,'2026-05-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiunge un mese', $$insert into public.home_solar_readings(system_id,month,produced_kwh,exported_kwh) values ('a3000000-0000-0000-0000-000000000001','2026-07-01',650,400)$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=1 from public.home_solar_systems);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=1 from public.home_solar_systems) and (select count(*)=2 from public.home_solar_readings);
with x as (update public.home_solar_readings set produced_kwh=1000 returning 1) insert into results select 'ma non cambia i mesi', count(*)=0 from x;
with x as (delete from public.home_solar_systems returning 1) insert into results select 'né elimina l''impianto', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_solar_readings(system_id,month,produced_kwh) values ('a3000000-0000-0000-0000-000000000001','2026-08-01',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_solar_systems)+(select count(*) from public.home_solar_readings)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_solar_systems$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_solar_readings where id=:E;
select pg_temp.works('«Annulla» su un mese', $$select pg_temp.undo('home_solar_readings','a3100000-0000-0000-0000-000000000001')$$);
delete from public.home_solar_systems where id=:C;
insert into results select 'eliminato l''impianto, anche i mesi', (select count(*)=0 from public.home_solar_readings);
select pg_temp.works('«Annulla» sull''impianto', $$select pg_temp.undo('home_solar_systems','a3000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i suoi mesi', (select power_kwp=4.5 and support_cents=450000 from public.home_solar_systems where id=:C) and (select count(*)=2 from public.home_solar_readings where system_id=:C) and (select produced_kwh=620.5 and earned_cents=3800 from public.home_solar_readings where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_mortgages') ? 'children' and private.v88_bin_config('home_subscriptions') is not null;
do $$ begin insert into public.home_solar_systems(user_id,home_id,name,power_kwp,installed_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,1,'2027-02-01' from generate_series(1,4) g; end $$;
select pg_temp.refused('al massimo 5', $$insert into public.home_solar_systems(user_id,home_id,name,power_kwp,installed_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più',1,'2027-02-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_solar_systems where home_id is not null) and (select count(*)=0 from public.home_solar_readings);
select test, case when ok then 'ok' else 'NO' end from results;
