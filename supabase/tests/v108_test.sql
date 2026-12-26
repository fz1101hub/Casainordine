-- Prova locale di migrate_v108_mutuo.sql.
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
\set C '''a2000000-0000-0000-0000-000000000001'''
\set E '''a2100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_mortgages(id,home_id,name,principal_cents,annual_rate,months,first_on) values (:C,:H,'Mutuo casa',12000000,3.25,240,'2020-01-31');
insert into results select 'un mutuo a tasso fisso', (select kind='mortgage' and rate_type='fixed' from public.home_mortgages);
insert into public.home_mortgage_extras(id,mortgage_id,kind,on_date,amount_cents,effect) values (:E,:C,'extra','2024-05-10',500000,'shorter');
select pg_temp.works('un cambio di tasso', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,rate) values ('a2000000-0000-0000-0000-000000000001','rate','2023-05-10',4.1)$$);
select pg_temp.works('il debito scritto dalla banca', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,amount_cents) values ('a2000000-0000-0000-0000-000000000001','balance','2025-01-01',8000000)$$);
select pg_temp.refused('un versamento senza dire a che serve no', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,amount_cents) values ('a2000000-0000-0000-0000-000000000001','extra','2025-01-01',100)$$);
select pg_temp.refused('un versamento di zero no', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,amount_cents,effect) values ('a2000000-0000-0000-0000-000000000001','extra','2025-01-01',0,'lower')$$);
select pg_temp.refused('un cambio di tasso senza tasso no', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date) values ('a2000000-0000-0000-0000-000000000001','rate','2025-01-01')$$);
select pg_temp.refused('più di 600 rate no', $$insert into public.home_mortgages(home_id,name,principal_cents,annual_rate,months,first_on) values ('10000000-0000-0000-0000-000000000001','X',100000,3,601,'2020-01-01')$$);
select pg_temp.refused('tasso negativo no', $$insert into public.home_mortgages(home_id,name,principal_cents,annual_rate,months,first_on) values ('10000000-0000-0000-0000-000000000001','X',100000,-1,60,'2020-01-01')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_mortgages set home_id=null$$);
select pg_temp.refused('né un versamento su un altro mutuo', $$update public.home_mortgage_extras set mortgage_id=gen_random_uuid()$$);
select pg_temp.works('personale', $$insert into public.home_mortgages(name,kind,principal_cents,annual_rate,months,first_on) values ('Prestito auto','loan',1000000,6.9,48,'2026-01-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiunge un versamento', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,amount_cents,effect) values ('a2000000-0000-0000-0000-000000000001','extra','2026-05-10',200000,'lower')$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=1 from public.home_mortgages);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=1 from public.home_mortgages) and (select count(*)=4 from public.home_mortgage_extras);
with x as (update public.home_mortgages set annual_rate=1 returning 1) insert into results select 'ma non cambia il mutuo', count(*)=0 from x;
with x as (delete from public.home_mortgage_extras returning 1) insert into results select 'né i versamenti', count(*)=0 from x;
select pg_temp.refused('né ne aggiunge', $$insert into public.home_mortgage_extras(mortgage_id,kind,on_date,rate) values ('a2000000-0000-0000-0000-000000000001','rate','2025-01-01',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_mortgages)+(select count(*) from public.home_mortgage_extras)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_mortgages$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_mortgage_extras where id=:E;
select pg_temp.works('«Annulla» su un versamento', $$select pg_temp.undo('home_mortgage_extras','a2100000-0000-0000-0000-000000000001')$$);
delete from public.home_mortgages where id=:C;
insert into results select 'eliminato il mutuo, anche i versamenti', (select count(*)=0 from public.home_mortgage_extras);
select pg_temp.works('«Annulla» sul mutuo', $$select pg_temp.undo('home_mortgages','a2000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i suoi versamenti', (select annual_rate=3.25 and months=240 from public.home_mortgages where id=:C) and (select count(*)=4 from public.home_mortgage_extras where mortgage_id=:C) and (select amount_cents=500000 and effect='shorter' from public.home_mortgage_extras where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_vehicle_bookings') ? 'parent' and private.v88_bin_config('home_subscriptions') is not null;
do $$ begin insert into public.home_mortgages(user_id,home_id,name,principal_cents,annual_rate,months,first_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,1000,1,1,'2027-02-01' from generate_series(1,19) g; end $$;
select pg_temp.refused('al massimo 20', $$insert into public.home_mortgages(user_id,home_id,name,principal_cents,annual_rate,months,first_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più',1000,1,1,'2027-02-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_mortgages where home_id is not null) and (select count(*)=0 from public.home_mortgage_extras);
select test, case when ok then 'ok' else 'NO' end from results;
