-- Prova locale di migrate_v104_consumi_apparecchi.sql.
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
\set C '''9a000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_appliances(id,home_id,name,kind,mode,watts,hours_per_day,days_per_week,standby_watts) values (:C,:H,'TV del salotto','tv','hours',100,4,7,0.5);
insert into results select 'un apparecchio a ore', (select count(*)=1 from public.home_appliances where quantity=1 and months_per_year=12);
select pg_temp.works('uno a cicli', $$insert into public.home_appliances(home_id,name,kind,mode,kwh_per_cycle,cycles_per_week) values ('10000000-0000-0000-0000-000000000001','Lavatrice','washer','cycles',0.8,4)$$);
select pg_temp.works('uno con il consumo dell''etichetta', $$insert into public.home_appliances(home_id,name,kind,mode,kwh_year) values ('10000000-0000-0000-0000-000000000001','Frigorifero','fridge','label',250)$$);
select pg_temp.refused('a ore senza le ore no', $$insert into public.home_appliances(home_id,name,mode,watts) values ('10000000-0000-0000-0000-000000000001','X','hours',100)$$);
select pg_temp.refused('a cicli senza i cicli no', $$insert into public.home_appliances(home_id,name,mode,kwh_per_cycle) values ('10000000-0000-0000-0000-000000000001','X','cycles',1)$$);
select pg_temp.refused('etichetta senza il consumo no', $$insert into public.home_appliances(home_id,name,mode) values ('10000000-0000-0000-0000-000000000001','X','label')$$);
select pg_temp.refused('più di 24 ore al giorno no', $$insert into public.home_appliances(home_id,name,mode,watts,hours_per_day,days_per_week) values ('10000000-0000-0000-0000-000000000001','X','hours',100,25,7)$$);
select pg_temp.refused('senza nome no', $$insert into public.home_appliances(home_id,name,mode,kwh_year) values ('10000000-0000-0000-0000-000000000001',' ','label',10)$$);
select pg_temp.refused('cambiando modo servono i dati di quel modo', $$update public.home_appliances set mode='cycles' where kind='tv'$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_appliances set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_appliances(name,mode,kwh_year) values ('Mio PC','label',90)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor corregge', $$update public.home_appliances set hours_per_day=3 where kind='tv'$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=3 from public.home_appliances);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge li vede', (select count(*)=3 from public.home_appliances);
with x as (update public.home_appliances set name='Y' returning 1) insert into results select 'ma non li cambia', count(*)=0 from x;
with x as (delete from public.home_appliances returning 1) insert into results select 'né li elimina', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_appliances);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_appliances$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_appliances where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_appliances','9a000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select watts=100 and hours_per_day=3 and standby_watts=0.5 from public.home_appliances where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_procedures') ? 'children' and private.v88_bin_config('home_fuel_logs') is not null;
do $$ begin insert into public.home_appliances(user_id,home_id,name,mode,kwh_year) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'label',1 from generate_series(1,197) g; end $$;
select pg_temp.refused('al massimo 200', $$insert into public.home_appliances(user_id,home_id,name,mode,kwh_year) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','label',1)$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_appliances where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
