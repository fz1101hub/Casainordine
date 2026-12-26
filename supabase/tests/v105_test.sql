-- Prova locale di migrate_v105_prezzi_spesa.sql.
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
\set C '''9b000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_price_points(id,home_id,product,shop,price_cents,amount,unit,seen_on) values (:C,:H,'Latte intero','Coop',159,1,'l','2027-02-01');
insert into results select 'un prezzo per la casa', (select count(*)=1 from public.home_price_points where not promo);
select pg_temp.works('la stessa cosa in un altro negozio, in offerta', $$insert into public.home_price_points(home_id,product,shop,price_cents,amount,unit,promo) values ('10000000-0000-0000-0000-000000000001','Latte intero','Lidl',99,1,'l',true)$$);
select pg_temp.works('e di nuovo nello stesso: i prezzi vecchi restano', $$insert into public.home_price_points(home_id,product,shop,price_cents,amount,unit,seen_on) values ('10000000-0000-0000-0000-000000000001','Latte intero','Coop',165,1,'l','2027-03-01')$$);
select pg_temp.refused('gratis no', $$insert into public.home_price_points(home_id,product,shop,price_cents) values ('10000000-0000-0000-0000-000000000001','X','Coop',0)$$);
select pg_temp.refused('senza quantità no', $$insert into public.home_price_points(home_id,product,shop,price_cents,amount) values ('10000000-0000-0000-0000-000000000001','X','Coop',100,0)$$);
select pg_temp.refused('senza negozio no', $$insert into public.home_price_points(home_id,product,shop,price_cents) values ('10000000-0000-0000-0000-000000000001','X',' ',100)$$);
select pg_temp.refused('unità sconosciuta', $$insert into public.home_price_points(home_id,product,shop,price_cents,unit) values ('10000000-0000-0000-0000-000000000001','X','Coop',100,'g')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_price_points set home_id=null$$);
select pg_temp.refused('non si firma con il nome di un altro', $$insert into public.home_price_points(user_id,home_id,product,shop,price_cents) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','X','Coop',100)$$);
select pg_temp.works('personale', $$insert into public.home_price_points(product,shop,price_cents) values ('Mio caffè','Bar',120)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor corregge', $$update public.home_price_points set price_cents=149 where shop='Coop' and seen_on='2027-02-01'$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=3 from public.home_price_points);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge li vede', (select count(*)=3 from public.home_price_points);
with x as (update public.home_price_points set price_cents=1 returning 1) insert into results select 'ma non li cambia', count(*)=0 from x;
with x as (delete from public.home_price_points returning 1) insert into results select 'né li elimina', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_price_points);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_price_points$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_price_points where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_price_points','9b000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select price_cents=149 and shop='Coop' and seen_on='2027-02-01' from public.home_price_points where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_procedures') ? 'children' and private.v88_bin_config('home_appliances') is not null;
do $$ begin insert into public.home_price_points(user_id,home_id,product,shop,price_cents) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'Coop',1 from generate_series(1,4997) g; end $$;
select pg_temp.refused('al massimo 5000', $$insert into public.home_price_points(user_id,home_id,product,shop,price_cents) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','Coop',1)$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_price_points where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
