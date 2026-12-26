-- Prova locale di migrate_v99_acquisti_resi.sql.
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
\set G '''91000000-0000-0000-0000-000000000001'''
\set L '''91000000-0000-0000-0000-000000000002'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_cards(id,home_id,kind,title,code,code_format,amount_cents,expires_on) values (:G,:H,'gift','Libreria','2000000000008','ean13',5000,'2027-03-01');
\set H '''10000000-0000-0000-0000-000000000001'''
\set P '''93000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_purchases(id,home_id,title,shop,amount_cents,bought_on,arrives_on,tracking) values (:P,:H,'Scarpe da corsa','Negozio online',8990,'2027-01-05','2027-01-09','AB123');
insert into results select 'un acquisto in arrivo, con promemoria', (select online and remind and arrived_on is null from public.home_purchases);
select pg_temp.refused('titolo troppo corto', $$insert into public.home_purchases(home_id,title,bought_on) values ('10000000-0000-0000-0000-000000000001','x','2027-01-05')$$);
select pg_temp.refused('arrivato prima di essere comprato', $$update public.home_purchases set arrived_on='2027-01-01'$$);
select pg_temp.refused('non si tiene quello che non è arrivato', $$update public.home_purchases set kept_on='2027-01-06'$$);
select pg_temp.refused('nessun rimborso senza un reso', $$update public.home_purchases set refunded_on='2027-01-20'$$);
select pg_temp.refused('né un importo da rimborsare', $$update public.home_purchases set refund_cents=100$$);
select pg_temp.works('arrivato', $$update public.home_purchases set arrived_on='2027-01-09', return_by='2027-01-23'$$);
select pg_temp.works('reso', $$update public.home_purchases set returned_on='2027-01-12', refund_cents=8990, refund_by='2027-01-26'$$);
select pg_temp.refused('reso e tenuto insieme no', $$update public.home_purchases set kept_on='2027-01-13'$$);
select pg_temp.works('rimborsato', $$update public.home_purchases set refunded_on='2027-01-20'$$);
select pg_temp.works('un ordine annullato prima della consegna', $$insert into public.home_purchases(title,bought_on,returned_on,refund_cents) values ('Lampada','2027-01-05','2027-01-06',2500)$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_purchases set home_id=null$$);

-- ===== Accessi =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiorna', $$update public.home_purchases set notes='Taglia 42' where id='93000000-0000-0000-0000-000000000001'$$);
insert into results select 'ma non vede quelli personali di Anna', (select count(*)=1 from public.home_purchases);
select pg_temp.refused('e non firma per un altro', $$insert into public.home_purchases(home_id,user_id,title,bought_on) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','Tenda','2027-01-05')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*)=1 from public.home_purchases);
with x as (update public.home_purchases set notes='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_purchases returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_purchases(home_id,title,bought_on) values ('10000000-0000-0000-0000-000000000001','Tenda','2027-01-05')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_purchases);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_purchases$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_purchases where id=:P;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_purchases','93000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select refund_cents=8990 and refunded_on='2027-01-20' and notes='Taglia 42' from public.home_purchases where id=:P);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_cards') ? 'children' and private.v88_bin_config('home_events') is not null and private.v88_bin_config('home_guides') is not null;
select pg_temp.works('avviso di un acquisto', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','purchase',gen_random_uuid(),'2027-01-20','x','x')$$);
select pg_temp.works('e quello della sera', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','evening',gen_random_uuid(),'2027-01-20','x','x')$$);
-- Al massimo mille per spazio.
insert into public.home_purchases(user_id,home_id,title,bought_on) select '00000000-0000-0000-0000-00000000000a',:H,'Acquisto '||n,'2026-01-01' from generate_series(1,999) n;
select pg_temp.refused('il millesimo e uno no', $$insert into public.home_purchases(user_id,home_id,title,bought_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Troppi','2026-01-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_purchases where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
