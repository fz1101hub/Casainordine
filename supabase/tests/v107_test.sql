-- Prova locale di migrate_v107_abbonamenti.sql.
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
\set C '''a0000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_subscriptions(id,home_id,name,category,price_cents,renews_on,remind_days,link) values (:C,:H,'Cinema a casa','video',1299,'2027-02-10',3,'https://esempio.it/disdici');
insert into results select 'un abbonamento mensile', (select every_months=1 and notice_days=1 and usage='often' and old_price_cents is null from public.home_subscriptions);
select pg_temp.works('uno annuale con la prova gratuita', $$insert into public.home_subscriptions(home_id,name,category,price_cents,every_months,renews_on,trial_until) values ('10000000-0000-0000-0000-000000000001','Foto','cloud',2999,12,'2027-02-20','2027-02-20')$$);
select pg_temp.refused('categoria sconosciuta', $$insert into public.home_subscriptions(home_id,name,category,price_cents,renews_on) values ('10000000-0000-0000-0000-000000000001','X','boh',1,'2027-02-20')$$);
select pg_temp.refused('prezzo negativo no', $$insert into public.home_subscriptions(home_id,name,price_cents,renews_on) values ('10000000-0000-0000-0000-000000000001','X',-1,'2027-02-20')$$);
select pg_temp.refused('collegamento non sicuro no', $$insert into public.home_subscriptions(home_id,name,price_cents,renews_on,link) values ('10000000-0000-0000-0000-000000000001','X',1,'2027-02-20','javascript:alert(1)')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_subscriptions set home_id=null$$);
select pg_temp.refused('il prezzo di prima non si scrive a mano', $$update public.home_subscriptions set old_price_cents=1$$);
update public.home_subscriptions set price_cents=1499 where id=:C;
insert into results select 'aumenta: resta scritto quanto costava', (select old_price_cents=1299 and price_changed_on=(now() at time zone 'Europe/Rome')::date from public.home_subscriptions where id=:C);
update public.home_subscriptions set notes='x' where id=:C;
insert into results select 'un''altra modifica non lo tocca', (select old_price_cents=1299 from public.home_subscriptions where id=:C);
update public.home_subscriptions set price_cents=14900, every_months=12 where id=:C;
insert into results select 'passato da mensile ad annuale: non è un aumento', (select old_price_cents is null and price_changed_on is null from public.home_subscriptions where id=:C);
update public.home_subscriptions set price_cents=15900 where id=:C;
select pg_temp.works('personale', $$insert into public.home_subscriptions(name,price_cents,renews_on) values ('Mia palestra',3500,'2027-02-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor lo segna disdetto', $$update public.home_subscriptions set cancelled_on='2027-02-01' where name='Foto'$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=2 from public.home_subscriptions);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge li vede', (select count(*)=2 from public.home_subscriptions);
with x as (update public.home_subscriptions set price_cents=1 returning 1) insert into results select 'ma non li cambia', count(*)=0 from x;
with x as (delete from public.home_subscriptions returning 1) insert into results select 'né li elimina', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_subscriptions);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_subscriptions$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_subscriptions where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_subscriptions','a0000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era, con il prezzo di prima', (select price_cents=15900 and old_price_cents=14900 and price_changed_on is not null from public.home_subscriptions where id=:C);
reset role;
insert into results select 'avviso e preferenza', (select count(*)=1 from information_schema.columns where table_name='user_alert_preferences' and column_name='push_subscriptions') and (select pg_get_constraintdef(oid) like '%subscription%' and pg_get_constraintdef(oid) like '%procedure%' from pg_constraint where conname='user_alerts_kind_check');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_vehicle_bookings') ? 'parent' and private.v88_bin_config('home_price_points') is not null;
do $$ begin insert into public.home_subscriptions(user_id,home_id,name,price_cents,renews_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,1,'2027-02-01' from generate_series(1,198) g; end $$;
select pg_temp.refused('al massimo 200', $$insert into public.home_subscriptions(user_id,home_id,name,price_cents,renews_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più',1,'2027-02-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_subscriptions where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
