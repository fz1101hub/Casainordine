-- Prova locale di migrate_v101_rubrica.sql.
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
\set C '''97000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_contacts(id,home_id,name,role,category,phone,favorite) values (:C,:H,'Dott.ssa Verdi','Pediatra','health','+39 02 1234567',true);
insert into results select 'un contatto per la casa', (select count(*)=1 from public.home_contacts);
select pg_temp.refused('senza numero, email o indirizzo no', $$insert into public.home_contacts(home_id,name) values ('10000000-0000-0000-0000-000000000001','Nonna')$$);
select pg_temp.works('solo l''indirizzo va bene', $$insert into public.home_contacts(home_id,name,address) values ('10000000-0000-0000-0000-000000000001','Nonna','Via Po 3')$$);
select pg_temp.refused('senza nome no', $$insert into public.home_contacts(home_id,name,phone) values ('10000000-0000-0000-0000-000000000001','  ','1')$$);
select pg_temp.refused('categoria sconosciuta', $$insert into public.home_contacts(home_id,name,phone,category) values ('10000000-0000-0000-0000-000000000001','X','1','boh')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_contacts set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_contacts(name,phone) values ('Mia amica','333')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor corregge', $$update public.home_contacts set hours='Lun-ven 9-12' where role='Pediatra'$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=2 from public.home_contacts);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede i numeri', (select count(*)=2 from public.home_contacts);
with x as (update public.home_contacts set phone='1' returning 1) insert into results select 'ma non li cambia', count(*)=0 from x;
with x as (delete from public.home_contacts returning 1) insert into results select 'né li elimina', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_contacts);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_contacts$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_contacts where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_contacts','97000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select phone='+39 02 1234567' and hours='Lun-ven 9-12' and favorite from public.home_contacts where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_trips') ? 'children' and private.v88_bin_config('home_guides') is not null;
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_contacts where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
