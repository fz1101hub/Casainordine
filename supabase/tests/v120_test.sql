-- Prova locale di migrate_v120_ricambi.sql.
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
\set C '''ae000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_materials(id,home_id,place,kind,name,brand,code,change_months,changed_on) values (:C,:H,'Cucina','filter','Filtro della cappa','Alfa','FC-60',6,'2026-07-01');
insert into results select 'un filtro da cambiare ogni sei mesi', (select remind and change_months=6 from public.home_materials);
select pg_temp.works('una piastrella, che non si cambia', $$insert into public.home_materials(home_id,place,kind,name,leftover) values ('10000000-0000-0000-0000-000000000001','Bagno','tile','Piastrelle grigie','2 scatole in cantina')$$);
select pg_temp.refused('ogni quanto senza l''ultima volta', $$insert into public.home_materials(home_id,place,name,change_months) values ('10000000-0000-0000-0000-000000000001','Bagno','X',6)$$);
select pg_temp.refused('zero mesi', $$update public.home_materials set change_months=0$$);
select pg_temp.refused('senza stanza', $$insert into public.home_materials(home_id,place,name) values ('10000000-0000-0000-0000-000000000001',' ','X')$$);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_materials(home_id,place,name,kind) values ('10000000-0000-0000-0000-000000000001','Bagno','X','boh')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_materials set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_materials(place,name) values ('Studio','Toner')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quello personale di Anna', (select count(*)=2 from public.home_materials);
select pg_temp.works('l''editor lo segna cambiato', $$update public.home_materials set changed_on='2026-12-28' where kind='filter'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select changed_on='2026-12-28' from public.home_materials where kind='filter');
with x as (update public.home_materials set notes='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_materials returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_materials(home_id,place,name) values ('10000000-0000-0000-0000-000000000001','Bagno','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_materials);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_materials$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_materials where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_materials','ae000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select code='FC-60' and changed_on='2026-12-28' from public.home_materials where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_custody') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_materials(user_id,home_id,place,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Casa','n'||g from generate_series(1,398) g; end $$;
select pg_temp.refused('al massimo 400', $$insert into public.home_materials(user_id,home_id,place,name) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Casa','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_materials where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
