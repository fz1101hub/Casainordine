-- Prova locale di migrate_v110_scorte_riscaldamento.sql.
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
\set C '''a4000000-0000-0000-0000-000000000001'''
\set E '''a4100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_heating_stocks(id,home_id,name,fuel,unit,low_level) values (:C,:H,'Pellet','pellet','bag',10);
insert into public.home_heating_moves(id,stock_id,kind,on_date,quantity,total_cents) values (:E,:C,'delivery','2026-10-01',70,37800);
insert into results select 'una scorta e una consegna', (select remind from public.home_heating_stocks) and (select quantity=70 and total_cents=37800 from public.home_heating_moves);
select pg_temp.works('quanto ne resta, anche zero', $$insert into public.home_heating_moves(stock_id,kind,on_date,quantity) values ('a4000000-0000-0000-0000-000000000001','level','2026-12-01',0)$$);
select pg_temp.refused('una consegna di zero no', $$insert into public.home_heating_moves(stock_id,kind,on_date,quantity) values ('a4000000-0000-0000-0000-000000000001','delivery','2026-12-01',0)$$);
select pg_temp.refused('il prezzo solo sulle consegne', $$insert into public.home_heating_moves(stock_id,kind,on_date,quantity,total_cents) values ('a4000000-0000-0000-0000-000000000001','level','2026-12-01',5,100)$$);
select pg_temp.refused('unità sconosciuta', $$insert into public.home_heating_stocks(home_id,name,unit) values ('10000000-0000-0000-0000-000000000001','X','tonnellate')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_heating_stocks set home_id=null$$);
select pg_temp.refused('né una riga in un''altra scorta', $$update public.home_heating_moves set stock_id=gen_random_uuid()$$);
select pg_temp.works('personale', $$insert into public.home_heating_stocks(name,fuel,unit) values ('Baita','wood','quintal')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor conta i sacchi', $$insert into public.home_heating_moves(stock_id,kind,on_date,quantity) values ('a4000000-0000-0000-0000-000000000001','level','2026-12-20',22)$$);
insert into results select 'e non vede quelle personali di Anna', (select count(*)=1 from public.home_heating_stocks);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=1 from public.home_heating_stocks) and (select count(*)=3 from public.home_heating_moves);
with x as (update public.home_heating_moves set quantity=1 returning 1) insert into results select 'ma non cambia le righe', count(*)=0 from x;
with x as (delete from public.home_heating_stocks returning 1) insert into results select 'né elimina la scorta', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_heating_moves(stock_id,kind,on_date,quantity) values ('a4000000-0000-0000-0000-000000000001','level','2026-12-21',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_heating_stocks)+(select count(*) from public.home_heating_moves)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_heating_stocks$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_heating_moves where id=:E;
select pg_temp.works('«Annulla» su una riga', $$select pg_temp.undo('home_heating_moves','a4100000-0000-0000-0000-000000000001')$$);
delete from public.home_heating_stocks where id=:C;
insert into results select 'eliminata la scorta, anche le righe', (select count(*)=0 from public.home_heating_moves);
select pg_temp.works('«Annulla» sulla scorta', $$select pg_temp.undo('home_heating_stocks','a4000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con le sue righe', (select low_level=10 and unit='bag' from public.home_heating_stocks where id=:C) and (select count(*)=3 from public.home_heating_moves where stock_id=:C) and (select total_cents=37800 from public.home_heating_moves where id=:E);
reset role;
insert into results select 'avviso e preferenza', (select count(*)=1 from information_schema.columns where table_name='user_alert_preferences' and column_name='push_heating') and (select pg_get_constraintdef(oid) like '%heating%' and pg_get_constraintdef(oid) like '%subscription%' from pg_constraint where conname='user_alerts_kind_check');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_mortgages') ? 'children' and private.v88_bin_config('home_solar_systems') ? 'children';
do $$ begin insert into public.home_heating_stocks(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,9) g; end $$;
select pg_temp.refused('al massimo 10', $$insert into public.home_heating_stocks(user_id,home_id,name) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_heating_stocks where home_id is not null) and (select count(*)=0 from public.home_heating_moves);
select test, case when ok then 'ok' else 'NO' end from results;
