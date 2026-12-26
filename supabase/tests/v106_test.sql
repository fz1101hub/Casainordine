-- Prova locale di migrate_v106_uso_auto.sql.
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
reset role; insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000002','Altra casa','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','a@x.it','owner') on conflict do nothing;
\set H '''10000000-0000-0000-0000-000000000001'''
\set V '''98000000-0000-0000-0000-000000000001'''
\set F '''9a100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_vehicles(id,home_id,name,plate) values (:V,:H,'Panda','AB123CD');
insert into public.home_vehicles(id,home_id,name) values ('98000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','Altra');
insert into public.home_fuel_logs(home_id,vehicle_id,on_date,km,quantity,total_cents) values (:H,:V,'2027-01-02',10000,35.5,6390);
insert into public.home_vehicle_bookings(id,home_id,vehicle_id,who,purpose,starts_at,ends_at) values (:F,:H,:V,'Anna','Dentista','2027-02-01 09:00','2027-02-01 11:30');
insert into results select 'una prenotazione, con l''ora dell''orologio', (select starts_at::text='2027-02-01 09:00:00' and purpose='Dentista' from public.home_vehicle_bookings);
select pg_temp.works('due insieme si possono', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001','Bruno','2027-02-01 10:00','2027-02-01 12:00')$$);
select pg_temp.refused('non finisce prima di cominciare', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001','Anna','2027-02-01 10:00','2027-02-01 10:00')$$);
select pg_temp.refused('più di 60 giorni no', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001','Anna','2027-02-01 10:00','2027-05-01 10:00')$$);
select pg_temp.refused('senza nome no', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001',' ','2027-02-01 10:00','2027-02-01 11:00')$$);
select pg_temp.refused('veicolo di un''altra casa', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000002','Anna','2027-02-01 10:00','2027-02-01 11:00')$$);
select pg_temp.refused('nemmeno spostandola', $$update public.home_vehicle_bookings set vehicle_id='98000000-0000-0000-0000-000000000002'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiunge la sua', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001','Bruno','2027-02-02 10:00','2027-02-04 12:00')$$);
select pg_temp.works('e corregge quella di Anna', $$update public.home_vehicle_bookings set ends_at='2027-02-01 12:30' where who='Anna'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*)=3 from public.home_vehicle_bookings);
with x as (update public.home_vehicle_bookings set who='X' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_vehicle_bookings(home_id,vehicle_id,who,starts_at,ends_at) values ('10000000-0000-0000-0000-000000000001','98000000-0000-0000-0000-000000000001','C','2027-02-05 10:00','2027-02-05 12:00')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_vehicle_bookings);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_vehicle_bookings$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_vehicle_bookings where id=:F;
select pg_temp.works('«Annulla» su una prenotazione', $$select pg_temp.undo('home_vehicle_bookings','9a100000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select ends_at='2027-02-01 12:30' and who='Anna' from public.home_vehicle_bookings where id=:F);
delete from public.home_vehicles where id=:V;
insert into results select 'eliminato il veicolo, anche rifornimenti e prenotazioni', (select count(*) from public.home_fuel_logs)+(select count(*) from public.home_vehicle_bookings)=0;
insert into results select 'nel cestino c''è il veicolo, non ogni riga', (select count(*)=1 from public.home_recycle_bin where restored_at is null);
select pg_temp.works('«Annulla» sul veicolo', $$select pg_temp.undo('home_vehicles','98000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i rifornimenti', (select count(*)=1 from public.home_fuel_logs where vehicle_id=:V);
insert into results select 'e con le prenotazioni di chi le ha scritte', (select count(*)=3 and count(*) filter (where user_id='00000000-0000-0000-0000-00000000000b')=1 and bool_or(who='Anna' and ends_at='2027-02-01 12:30') from public.home_vehicle_bookings where vehicle_id=:V);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_trips') ? 'children' and private.v88_bin_config('home_price_points') is not null and private.v88_bin_config('home_fuel_logs') ? 'parent' and private.v88_bin_config('bills') ? 'children';
-- Chi ha scritto una prenotazione e poi elimina l'account: resta alla casa.
delete from auth.users where id='00000000-0000-0000-0000-00000000000b';
insert into results select 'eliminato un account, le prenotazioni restano alla casa', (select count(*)=3 and count(*) filter (where user_id='00000000-0000-0000-0000-00000000000a')=3 from public.home_vehicle_bookings);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_vehicle_bookings);
select test, case when ok then 'ok' else 'NO' end from results;
