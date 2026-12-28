-- Prova locale di migrate_v122_turni_mese.sql.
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
\set C '''b2000000-0000-0000-0000-000000000001'''
\set D '''b2100000-0000-0000-0000-000000000001'''
\set E '''b2200000-0000-0000-0000-000000000001'''
\set F '''b2300000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_shifts(id,home_id,who,starts_on,slots,roster,sleep_until,week_minutes,night_cents,in_calendar) values (:C,:H,'Anna','2027-06-01',array[''],true,'14:00',2160,215,true);
insert into public.home_shift_types(id,shift_id,code,name,slot,kind,tone) values (:D,:C,'N','Notte','22:00-06:00','work',3);
insert into public.home_shift_types(shift_id,code,name,slot,kind,tone) values (:C,'F','Ferie','','leave',5);
insert into public.home_shift_leaves(id,shift_id,year,kind,unit,amount) values (:E,:C,2027,'leave','days',26.5);
insert into public.home_shift_swaps(id,shift_id,colleague,given_on,note) values (:F,:C,'Marta','2027-06-10','compleanno');
insert into public.home_shift_days(shift_id,on_date,slot,code,kind,extra_minutes) values (:C,'2027-06-01','22:00-06:00','N','work',45),(:C,'2027-06-02','','F','leave',0);
insert into results select 'turni scritti giorno per giorno, sigle, ferie, cambi', (select roster and in_calendar and night_from='22:00' and night_cents=215 from public.home_shifts) and (select count(*)=2 from public.home_shift_types) and (select amount=26.5 from public.home_shift_leaves) and (select taken_on is null and closed_on is null from public.home_shift_swaps) and (select sum(extra_minutes)=45 from public.home_shift_days);
select pg_temp.refused('la stessa sigla due volte', $$insert into public.home_shift_types(shift_id,code,slot) values ('b2000000-0000-0000-0000-000000000001','N','20:00-06:00')$$);
select pg_temp.refused('una sigla con lo spazio', $$insert into public.home_shift_types(shift_id,code,slot) values ('b2000000-0000-0000-0000-000000000001','N 1','20:00-06:00')$$);
select pg_temp.refused('un turno senza orario', $$insert into public.home_shift_types(shift_id,code,kind) values ('b2000000-0000-0000-0000-000000000001','M','work')$$);
select pg_temp.refused('ferie con un orario', $$insert into public.home_shift_types(shift_id,code,slot,kind) values ('b2000000-0000-0000-0000-000000000001','X','20:00-06:00','leave')$$);
select pg_temp.refused('un tipo di giorno che non c''è', $$update public.home_shift_days set kind='boh'$$);
select pg_temp.refused('troppe ore in più', $$update public.home_shift_days set extra_minutes=961$$);
select pg_temp.refused('le ferie dell''anno due volte', $$insert into public.home_shift_leaves(shift_id,year,kind,amount) values ('b2000000-0000-0000-0000-000000000001',2027,'leave',10)$$);
select pg_temp.refused('un cambio senza giorni', $$insert into public.home_shift_swaps(shift_id,colleague) values ('b2000000-0000-0000-0000-000000000001','Marta')$$);
select pg_temp.refused('una sigla non passa ad altri turni', $$update public.home_shift_types set shift_id=gen_random_uuid()$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor chiude il cambio', $$update public.home_shift_swaps set taken_on='2027-06-20', closed_on='2027-06-20'$$);
select pg_temp.works('e cambia l''ora fino a cui dorme', $$update public.home_shifts set sleep_until='13:00', week_minutes=null, in_calendar=false$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*)=2 from public.home_shift_types) and (select count(*)=1 from public.home_shift_leaves) and (select closed_on is not null from public.home_shift_swaps);
with x as (update public.home_shift_types set name='x' returning 1) insert into results select 'ma non cambia le sigle', count(*)=0 from x;
with x as (delete from public.home_shift_swaps returning 1) insert into results select 'né elimina i cambi', count(*)=0 from x;
select pg_temp.refused('né aggiunge ferie', $$insert into public.home_shift_leaves(shift_id,year,kind,amount) values ('b2000000-0000-0000-0000-000000000001',2028,'leave',10)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_shift_types)+(select count(*) from public.home_shift_leaves)+(select count(*) from public.home_shift_swaps)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_shift_types$$);
select pg_temp.refused('né i cambi', $$select count(*) from public.home_shift_swaps$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_shift_types where id=:D;
select pg_temp.works('«Annulla» su una sigla', $$select pg_temp.undo('home_shift_types','b2100000-0000-0000-0000-000000000001')$$);
delete from public.home_shifts where id=:C;
insert into results select 'eliminati i turni, non resta niente', (select count(*) from public.home_shift_types)+(select count(*) from public.home_shift_leaves)+(select count(*) from public.home_shift_swaps)+(select count(*) from public.home_shift_days)=0;
select pg_temp.works('«Annulla» sui turni', $$select pg_temp.undo('home_shifts','b2000000-0000-0000-0000-000000000001')$$);
insert into results select 'tornano con sigle, ferie, cambi e giorni', (select roster and sleep_until='13:00' from public.home_shifts where id=:C) and (select count(*)=2 from public.home_shift_types where shift_id=:C) and (select amount=26.5 from public.home_shift_leaves where id=:E) and (select colleague='Marta' from public.home_shift_swaps where id=:F) and (select count(*)=2 and max(extra_minutes)=45 from public.home_shift_days where shift_id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_wishes') ? 'children' and private.v88_bin_config('home_custody') ? 'children' and private.v88_bin_config('home_shift_days') ? 'parent';
do $$ begin insert into public.home_shift_types(shift_id,code,slot) select 'b2000000-0000-0000-0000-000000000001','t'||g,'08:00-12:00' from generate_series(1,22) g; end $$;
select pg_temp.refused('al massimo 24 sigle', $$insert into public.home_shift_types(shift_id,code,slot) values ('b2000000-0000-0000-0000-000000000001','di+','08:00-12:00')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_shift_types) and (select count(*)=0 from public.home_shift_leaves) and (select count(*)=0 from public.home_shift_swaps);
select test, case when ok then 'ok' else 'NO' end from results;
