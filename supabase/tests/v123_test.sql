-- Prova locale di migrate_v123_feste_valigia.sql.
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
\set C '''ad000000-0000-0000-0000-000000000001'''
\set P '''b3100000-0000-0000-0000-000000000001'''
\set I '''b3200000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_custody(id,home_id,children,home_a,home_b,starts_on,nights,here,parent_a,parent_b,swap_school,rides) values (:C,:H,'Luca e Sara','Mamma','Papà','2026-12-28',array['a','b'],'a','Anna','Marco',true,true);
insert into public.home_custody_periods(id,custody_id,name,rule,from_on,to_on,even_place,odd_place) values (:P,:C,'Natale','yearly','2026-12-24','2026-12-30','a','b');
insert into public.home_custody_periods(custody_id,name,rule,from_offset,to_offset,even_place,odd_place) values (:C,'Pasqua','easter',-3,2,'b','a');
insert into public.home_custody_items(id,custody_id,title,follows,place) values (:I,:C,'Apparecchio',true,'b');
insert into results select 'genitori, feste e cose', (select here='a' and parent_b='Marco' and swap_school and rides from public.home_custody) and (select count(*)=2 from public.home_custody_periods) and (select follows and place='b' from public.home_custody_items);
select pg_temp.refused('una festa senza giorni', $$insert into public.home_custody_periods(custody_id,name,rule,even_place,odd_place) values ('ad000000-0000-0000-0000-000000000001','X','yearly','a','b')$$);
select pg_temp.refused('Pasqua con le date', $$insert into public.home_custody_periods(custody_id,name,rule,from_on,to_on,from_offset,to_offset,even_place,odd_place) values ('ad000000-0000-0000-0000-000000000001','X','easter','2027-01-01','2027-01-02',0,1,'a','b')$$);
select pg_temp.refused('una vacanza al contrario', $$insert into public.home_custody_periods(custody_id,name,rule,from_on,to_on,even_place,odd_place) values ('ad000000-0000-0000-0000-000000000001','X','once','2027-08-10','2027-08-01','a','b')$$);
select pg_temp.refused('più di quattro mesi', $$insert into public.home_custody_periods(custody_id,name,rule,from_on,to_on,even_place,odd_place) values ('ad000000-0000-0000-0000-000000000001','X','once','2027-01-01','2027-06-01','a','b')$$);
select pg_temp.refused('una casa che non c''è', $$update public.home_custody_items set place='c'$$);
select pg_temp.refused('una festa non passa a un altro calendario', $$update public.home_custody_periods set custody_id=gen_random_uuid()$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor sposta una cosa', $$update public.home_custody_items set place='a'$$);
select pg_temp.works('e cambia i genitori', $$update public.home_custody set parent_a='Anna R.', here='b', rides=false$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select place='a' from public.home_custody_items) and (select count(*)=2 from public.home_custody_periods);
with x as (update public.home_custody_items set place='b' returning 1) insert into results select 'ma non sposta le cose', count(*)=0 from x;
with x as (delete from public.home_custody_periods returning 1) insert into results select 'né elimina le feste', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_custody_items(custody_id,title) values ('ad000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_custody_periods)+(select count(*) from public.home_custody_items)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_custody_periods$$);
select pg_temp.refused('né le cose', $$select count(*) from public.home_custody_items$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_custody_items where id=:I;
select pg_temp.works('«Annulla» su una cosa', $$select pg_temp.undo('home_custody_items','b3200000-0000-0000-0000-000000000001')$$);
delete from public.home_custody where id=:C;
insert into results select 'eliminato il calendario, non resta niente', (select count(*) from public.home_custody_periods)+(select count(*) from public.home_custody_items)=0;
select pg_temp.works('«Annulla» sul calendario', $$select pg_temp.undo('home_custody','ad000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con feste e cose', (select parent_a='Anna R.' from public.home_custody where id=:C) and (select from_on='2026-12-24' from public.home_custody_periods where id=:P) and (select from_offset=-3 from public.home_custody_periods where rule='easter') and (select place='a' from public.home_custody_items where id=:I);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_shift_types') ? 'parent' and private.v88_bin_config('home_custody_costs') ? 'parent';
do $$ begin insert into public.home_custody_periods(custody_id,name,from_on,to_on,even_place,odd_place) select 'ad000000-0000-0000-0000-000000000001','v'||g,'2027-01-01','2027-01-02','a','b' from generate_series(1,58) g; end $$;
select pg_temp.refused('al massimo 60 feste', $$insert into public.home_custody_periods(custody_id,name,from_on,to_on,even_place,odd_place) values ('ad000000-0000-0000-0000-000000000001','di più','2027-01-01','2027-01-02','a','b')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_custody_periods) and (select count(*)=0 from public.home_custody_items);
select test, case when ok then 'ok' else 'NO' end from results;
