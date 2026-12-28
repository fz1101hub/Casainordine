-- Prova locale di migrate_v129_piano_emergenze.sql.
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
\set C '''b5000000-0000-0000-0000-000000000001'''
\set D '''b5100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_safety_plans(id,home_id,meet_near,gas_off,people) values (:C,:H,'Davanti all''edicola','Sotto il lavello',4);
insert into public.home_safety_items(id,home_id,kind,name,qty,expires_on) values (:D,:H,'water','Acqua','36 litri','2027-06-01');
insert into results select 'il piano e il kit', (select people=4 and checked_on is null and remind from public.home_safety_plans) and (select ready and remind from public.home_safety_items);
select pg_temp.refused('un secondo piano per la stessa casa', $$insert into public.home_safety_plans(home_id) values ('10000000-0000-0000-0000-000000000001')$$);
select pg_temp.works('uno personale sì', $$insert into public.home_safety_plans(meet_near) values ('Al parco')$$);
select pg_temp.refused('ma non due', $$insert into public.home_safety_plans(meet_near) values ('Al bar')$$);
select pg_temp.refused('zero persone', $$update public.home_safety_plans set people=0$$);
select pg_temp.refused('una voce che non c''è', $$update public.home_safety_items set kind='boh'$$);
select pg_temp.refused('senza nome', $$update public.home_safety_items set name=' '$$);
select pg_temp.refused('non passa a un''altra casa', $$update public.home_safety_items set home_id=null$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor vede solo quello della casa', (select count(*)=1 from public.home_safety_plans);
select pg_temp.works('l''editor segna il controllo e la scadenza', $$with x as (update public.home_safety_plans set checked_on='2027-01-10' returning 1) update public.home_safety_items set expires_on='2028-06-01'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select checked_on='2027-01-10' from public.home_safety_plans) and (select expires_on='2028-06-01' from public.home_safety_items);
with x as (update public.home_safety_plans set notes='x' returning 1) insert into results select 'ma non cambia il piano', count(*)=0 from x;
with x as (delete from public.home_safety_items returning 1) insert into results select 'né svuota il kit', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_safety_items(home_id,name) values ('10000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_safety_plans) and (select count(*)=0 from public.home_safety_items);
reset role; set role anon;
select pg_temp.refused('senza accesso niente piano', $$select count(*) from public.home_safety_plans$$);
select pg_temp.refused('né kit', $$select count(*) from public.home_safety_items$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_safety_items where id=:D; delete from public.home_safety_plans where id=:C;
select pg_temp.works('«Annulla» per una cosa del kit', $$select pg_temp.undo('home_safety_items','b5100000-0000-0000-0000-000000000001')$$);
select pg_temp.works('«Annulla» per il piano', $$select pg_temp.undo('home_safety_plans','b5000000-0000-0000-0000-000000000001')$$);
insert into results select 'tornano com''erano', (select meet_near='Davanti all''edicola' and people=4 from public.home_safety_plans where id=:C) and (select qty='36 litri' from public.home_safety_items where id=:D);
reset role;
select pg_temp.works('l''avviso nuovo', $$insert into public.user_alerts(user_id,kind,title,body,reference_id,event_date) values ('00000000-0000-0000-0000-00000000000a','kit','Kit','x','b5100000-0000-0000-0000-000000000001','2028-05-18')$$);
insert into results select 'la preferenza è accesa', (select column_default='true' from information_schema.columns where table_schema='public' and table_name='user_alert_preferences' and column_name='push_kit');
insert into results select 'le regole e gli avvisi di prima ci sono ancora', private.v88_bin_config('home_benefits') is not null and private.v88_bin_config('home_covers') is not null and (select pg_get_constraintdef(oid) ~ '''benefit''' from pg_constraint where conname='user_alerts_kind_check');
do $$ begin insert into public.home_safety_items(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,199) g; end $$;
select pg_temp.refused('al massimo 200', $$insert into public.home_safety_items(user_id,home_id,name) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_safety_items) and (select count(*)=1 from public.home_safety_plans);
select test, case when ok then 'ok' else 'NO' end from results;
