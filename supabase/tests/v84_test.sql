-- Prova locale di migrate_v84_scadenze_alimenti.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it'),('00000000-0000-0000-0000-00000000000d','d@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','viewer')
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

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('una scorta come prima, senza scadenze', $$insert into public.home_stock_items(id,home_id,name,quantity) values ('b1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Detersivo',2)$$);
insert into results select 'senza date: nessuna scadenza, avviso di 3 giorni', (select next_expiry is null and expiries='[]' and place is null and expiry_remind_days=3 from public.home_stock_items where name='Detersivo');
select pg_temp.works('yogurt con due date, non in ordine e una ripetuta', $$insert into public.home_stock_items(id,home_id,name,quantity,place,expiries) values
 ('b1000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','Yogurt',8,'fridge','[{"on":"2027-01-05","qty":3},{"on":"2026-12-28","qty":2},{"on":"2026-12-28","qty":1}]')$$);
insert into results select 'date in ordine e unite; la più vicina', (select expiries='[{"on":"2026-12-28","qty":3},{"on":"2027-01-05","qty":3}]'::jsonb and next_expiry='2026-12-28' from public.home_stock_items where name='Yogurt');

-- «−»: prima quello che scade prima, poi le altre date, poi i pezzi senza data.
select public.v46_adjust_stock('b1000000-0000-0000-0000-000000000002', -1);
insert into results select '«−1»: ne restano 2 al 28 dicembre', (select quantity=7 and expiries->0='{"on":"2026-12-28","qty":2}'::jsonb from public.home_stock_items where name='Yogurt');
select public.v46_adjust_stock('b1000000-0000-0000-0000-000000000002', -3);
insert into results select '«−3»: finito il gruppo del 28, uno in meno del 5 gennaio', (select quantity=4 and expiries='[{"on":"2027-01-05","qty":2}]'::jsonb and next_expiry='2027-01-05' from public.home_stock_items where name='Yogurt');
select public.v46_adjust_stock('b1000000-0000-0000-0000-000000000002', 2);
insert into results select '«+2»: i pezzi nuovi non hanno data', (select quantity=6 and expiries='[{"on":"2027-01-05","qty":2}]'::jsonb from public.home_stock_items where name='Yogurt');
select public.v46_adjust_stock('b1000000-0000-0000-0000-000000000002', -100);
insert into results select 'finito: niente date', (select quantity=0 and expiries='[]' and next_expiry is null from public.home_stock_items where name='Yogurt');

-- A mano: la quantità e le date insieme.
select pg_temp.works('correzione: 5 pezzi, 4 con la data', $$update public.home_stock_items set quantity=5, expiries='[{"on":"2027-02-01","qty":4}]' where name='Yogurt'$$);
select pg_temp.works('solo la quantità, più bassa: le date restano se ci stanno', $$update public.home_stock_items set quantity=4 where name='Yogurt'$$);
insert into results select '4 pezzi, tutti con la data', (select expiries='[{"on":"2027-02-01","qty":4}]'::jsonb from public.home_stock_items where name='Yogurt');
select pg_temp.works('solo la quantità, sotto la somma', $$update public.home_stock_items set quantity=1.5 where name='Yogurt'$$);
insert into results select 'le date scendono con la quantità', (select expiries='[{"on":"2027-02-01","qty":1.5}]'::jsonb from public.home_stock_items where name='Yogurt');
select pg_temp.refused('più pezzi con la data di quelli in casa', $$update public.home_stock_items set expiries='[{"on":"2027-02-01","qty":9}]' where name='Yogurt'$$);
select pg_temp.refused('data impossibile', $$update public.home_stock_items set expiries='[{"on":"2027-02-30","qty":1}]' where name='Yogurt'$$);
select pg_temp.refused('scadenza senza quantità', $$update public.home_stock_items set expiries='[{"on":"2027-02-01"}]' where name='Yogurt'$$);
select pg_temp.refused('quantità zero', $$update public.home_stock_items set expiries='[{"on":"2027-02-01","qty":0}]' where name='Yogurt'$$);
select pg_temp.refused('campo in più', $$update public.home_stock_items set expiries='[{"on":"2027-02-01","qty":1,"lot":"x"}]' where name='Yogurt'$$);
select pg_temp.refused('non un elenco', $$update public.home_stock_items set expiries='{"on":"2027-02-01","qty":1}' where name='Yogurt'$$);
select pg_temp.refused('13 date', $$update public.home_stock_items set quantity=100, expiries=(select jsonb_agg(jsonb_build_object('on', (date '2027-01-01' + g)::text, 'qty', 1)) from generate_series(1,13) g) where name='Yogurt'$$);
select pg_temp.refused('posto sconosciuto', $$update public.home_stock_items set place='garage' where name='Yogurt'$$);
select pg_temp.refused('avviso oltre 90 giorni', $$update public.home_stock_items set expiry_remind_days=91 where name='Yogurt'$$);
select pg_temp.refused('la data più vicina la scrive solo il database', $$update public.home_stock_items set next_expiry='2030-01-01' where name='Yogurt'$$);
select pg_temp.works('nessun avviso per questa voce', $$update public.home_stock_items set expiry_remind_days=null, place='freezer' where name='Yogurt'$$);

-- Chi legge soltanto e chi è fuori dalla casa.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'il lettore vede le scadenze', (select next_expiry='2027-02-01' from public.home_stock_items where name='Yogurt');
select pg_temp.refused('il lettore non usa «−»', $$select public.v46_adjust_stock('b1000000-0000-0000-0000-000000000002', -1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'chi è fuori non vede niente', (select count(*)=0 from public.home_stock_items);
select pg_temp.works('preferenza «alimenti» spenta', $$insert into public.user_alert_preferences(user_id,push_food) values ('00000000-0000-0000-0000-00000000000d',false) on conflict (user_id) do update set push_food=false$$);

reset role;
select pg_temp.works('avviso di tipo food accettato', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','food','10000000-0000-0000-0000-000000000001','2026-12-25','Da usare presto','Yogurt')$$);
select pg_temp.refused('tipo di avviso sconosciuto ancora rifiutato', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','cibo','10000000-0000-0000-0000-000000000001','2026-12-25','x','y')$$);
insert into results select 'trigger e funzione non chiamabili dal browser', not has_function_privilege('authenticated','private.v84_stock_expiries()','execute') and not has_function_privilege('anon','public.v46_adjust_stock(uuid,numeric)','execute');

select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
