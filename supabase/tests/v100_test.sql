-- Prova locale di migrate_v100_viaggi_valigie.sql.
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
\set T '''94000000-0000-0000-0000-000000000001'''
\set K '''95000000-0000-0000-0000-000000000001'''
\set I '''96000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_trips(id,home_id,title,place,starts_on,ends_on,people) values (:T,:H,'Mare','Rimini','2027-07-03','2027-07-10',array['Anna','Giulia']);
insert into public.home_trip_bookings(id,trip_id,kind,title,on_date,at_time,code) values (:K,:T,'train','Treno per Rimini','2027-07-03','08:15','X7K2PQ');
insert into public.home_trip_items(id,trip_id,who,title,qty) values (:I,:T,'Giulia','Costume',2);
insert into results select 'viaggio, prenotazione e valigia', (select count(*)=1 from public.home_trips where remind) and (select count(*)=1 from public.home_trip_bookings) and (select count(*)=1 from public.home_trip_items where not packed);
select pg_temp.refused('ritorno prima della partenza', $$insert into public.home_trips(home_id,title,starts_on,ends_on) values ('10000000-0000-0000-0000-000000000001','Monti','2027-08-02','2027-08-01')$$);
select pg_temp.refused('più di dodici persone', $$insert into public.home_trips(home_id,title,starts_on,ends_on,people) values ('10000000-0000-0000-0000-000000000001','Monti','2027-08-01','2027-08-02',array_fill('x'::text,array[13]))$$);
select pg_temp.refused('albergo che finisce prima di cominciare', $$insert into public.home_trip_bookings(trip_id,kind,title,on_date,until_on) values ('94000000-0000-0000-0000-000000000001','hotel','Albergo','2027-07-05','2027-07-04')$$);
select pg_temp.refused('zero magliette', $$insert into public.home_trip_items(trip_id,title,qty) values ('94000000-0000-0000-0000-000000000001','Magliette',0)$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_trips set home_id=null$$);
select pg_temp.refused('una cosa non cambia viaggio', $$update public.home_trip_items set trip_id=gen_random_uuid()$$);
select pg_temp.works('un giorno solo va bene', $$insert into public.home_trips(title,starts_on,ends_on) values ('Gita','2027-08-02','2027-08-02')$$);

-- ===== Accessi =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor mette in valigia', $$update public.home_trip_items set packed=true where id='96000000-0000-0000-0000-000000000001'$$);
insert into results select 'ed è segnato', (select packed from public.home_trip_items where id=:I);
insert into results select 'i viaggi personali di Anna no', (select count(*)=1 from public.home_trips);
select pg_temp.refused('non firma per un altro', $$insert into public.home_trip_items(trip_id,created_by,title) values ('94000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','Libro')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*) from public.home_trips)+(select count(*) from public.home_trip_bookings)+(select count(*) from public.home_trip_items)=3;
with x as (update public.home_trip_items set packed=false returning 1) insert into results select 'ma non tocca la valigia', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_trip_bookings(trip_id,title,on_date) values ('94000000-0000-0000-0000-000000000001','Cena','2027-07-04')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_trips)+(select count(*) from public.home_trip_bookings)+(select count(*) from public.home_trip_items)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_trips$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_trip_items where id=:I;
select pg_temp.works('«Annulla» su una cosa', $$select pg_temp.undo('home_trip_items','96000000-0000-0000-0000-000000000001')$$);
delete from public.home_trips where id=:T;
insert into results select 'eliminato il viaggio, anche il resto', (select count(*) from public.home_trip_bookings)+(select count(*) from public.home_trip_items)=0;
select pg_temp.works('«Annulla» sul viaggio', $$select pg_temp.undo('home_trips','94000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con prenotazione e valigia', (select people=array['Anna','Giulia'] from public.home_trips where id=:T) and (select code='X7K2PQ' and at_time='08:15' from public.home_trip_bookings where id=:K) and (select packed and qty=2 and who='Giulia' from public.home_trip_items where id=:I);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_purchases') is not null and private.v88_bin_config('home_card_uses') ? 'parent' and private.v88_bin_config('home_guides') is not null;
select pg_temp.works('avviso di un viaggio', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','trip',gen_random_uuid(),'2027-07-02','x','x')$$);
select pg_temp.works('quattrocento cose', $$insert into public.home_trip_items(trip_id,title) select '94000000-0000-0000-0000-000000000001','Cosa '||n from generate_series(1,399) n$$);
select pg_temp.refused('una di più no', $$insert into public.home_trip_items(trip_id,title) values ('94000000-0000-0000-0000-000000000001','Troppo')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*) from public.home_trips where home_id is not null)+(select count(*) from public.home_trip_bookings)+(select count(*) from public.home_trip_items)=0;
select test, case when ok then 'ok' else 'NO' end from results;
