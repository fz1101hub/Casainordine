-- Prova locale di migrate_v113_turni.sql.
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
\set C '''a7000000-0000-0000-0000-000000000001'''
\set E '''a7100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_shifts(id,home_id,who,starts_on,slots) values (:C,:H,'Anna','2027-06-14',array['08:00-16:00','08:00-16:00','','22:00-06:00','','','']);
insert into public.home_shift_days(id,shift_id,on_date,slot,note) values (:E,:C,'2027-06-15','','Ferie');
insert into results select 'una settimana e un giorno di ferie', (select cardinality(slots)=7 and slots[3]='' and margin_minutes=30 from public.home_shifts) and (select slot='' from public.home_shift_days);
select pg_temp.works('una casella sola, libera', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','Nonna','2027-01-01',array[''])$$);
select pg_temp.refused('senza caselle no', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','X','2027-01-01','{}')$$);
select pg_temp.refused('orario sbagliato no', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','X','2027-01-01',array['25:00-06:00'])$$);
select pg_temp.refused('testo qualsiasi no', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','X','2027-01-01',array['08:00-16:00','boh'])$$);
select pg_temp.refused('una casella che manca no', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','X','2027-01-01',array['08:00-16:00',null])$$);
select pg_temp.refused('troppe caselle no', $$insert into public.home_shifts(home_id,who,starts_on,slots) values ('10000000-0000-0000-0000-000000000001','X','2027-01-01',array_fill(''::text,array[57]))$$);
select pg_temp.refused('lo stesso giorno due volte no', $$insert into public.home_shift_days(shift_id,on_date) values ('a7000000-0000-0000-0000-000000000001','2027-06-15')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_shifts set home_id=null$$);
select pg_temp.refused('né un giorno in altri turni', $$update public.home_shift_days set shift_id=gen_random_uuid()$$);
select pg_temp.works('personale', $$insert into public.home_shifts(who,starts_on,slots) values ('Io','2027-01-01',array['09:00-13:00'])$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor cambia un giorno', $$insert into public.home_shift_days(shift_id,on_date,slot) values ('a7000000-0000-0000-0000-000000000001','2027-06-16','14:00-22:00')$$);
insert into results select 'e non vede quelli personali di Anna', (select count(*)=2 from public.home_shifts);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=2 from public.home_shifts) and (select count(*)=2 from public.home_shift_days);
with x as (update public.home_shift_days set note='x' returning 1) insert into results select 'ma non cambia i giorni', count(*)=0 from x;
with x as (delete from public.home_shifts returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_shift_days(shift_id,on_date) values ('a7000000-0000-0000-0000-000000000001','2027-06-20')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_shifts)+(select count(*) from public.home_shift_days)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_shifts$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_shift_days where id=:E;
select pg_temp.works('«Annulla» su un giorno', $$select pg_temp.undo('home_shift_days','a7100000-0000-0000-0000-000000000001')$$);
delete from public.home_shifts where id=:C;
insert into results select 'eliminati i turni, anche i giorni', (select count(*)=0 from public.home_shift_days);
select pg_temp.works('«Annulla» sui turni', $$select pg_temp.undo('home_shifts','a7000000-0000-0000-0000-000000000001')$$);
insert into results select 'tornano con i loro giorni', (select slots=array['08:00-16:00','08:00-16:00','','22:00-06:00','','',''] from public.home_shifts where id=:C) and (select count(*)=2 from public.home_shift_days where shift_id=:C) and (select note='Ferie' from public.home_shift_days where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_incomes') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_shifts(user_id,home_id,who,starts_on,slots) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'2027-01-01',array[''] from generate_series(1,18) g; end $$;
select pg_temp.refused('al massimo 20', $$insert into public.home_shifts(user_id,home_id,who,starts_on,slots) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','2027-01-01',array[''])$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_shifts where home_id is not null) and (select count(*)=0 from public.home_shift_days);
select test, case when ok then 'ok' else 'NO' end from results;
