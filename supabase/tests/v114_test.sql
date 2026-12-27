-- Prova locale di migrate_v114_taglie_misure.sql.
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
\set C '''a8000000-0000-0000-0000-000000000001'''
\set E '''a8100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_sizes(id,home_id,who,kind,size,note,growing) values (:C,:H,'Luca','shoes','34','Marca Alfa: un numero in più',true);
insert into public.home_spaces(id,home_id,place,kind,name,width_cm,depth_cm,height_cm) values (:E,:H,'Cucina','gap','Lavatrice',60.5,58,85);
insert into results select 'una taglia e uno spazio', (select growing and measured_on=current_date from public.home_sizes) and (select width_cm=60.5 from public.home_spaces);
select pg_temp.works('un colore', $$insert into public.home_spaces(home_id,place,kind,paint_code,paint_hex) values ('10000000-0000-0000-0000-000000000001','Salotto','paint','RAL 9010','#f1ece1')$$);
select pg_temp.refused('un colore senza codice né tinta no', $$insert into public.home_spaces(home_id,place,kind) values ('10000000-0000-0000-0000-000000000001','Salotto','paint')$$);
select pg_temp.refused('uno spazio senza misure no', $$insert into public.home_spaces(home_id,place,kind) values ('10000000-0000-0000-0000-000000000001','Salotto','gap')$$);
select pg_temp.refused('né con un colore', $$insert into public.home_spaces(home_id,place,kind,width_cm,paint_code) values ('10000000-0000-0000-0000-000000000001','Salotto','gap',10,'RAL')$$);
select pg_temp.refused('tinta non valida', $$insert into public.home_spaces(home_id,place,kind,paint_hex) values ('10000000-0000-0000-0000-000000000001','Salotto','paint','rosso')$$);
select pg_temp.refused('misura zero no', $$insert into public.home_spaces(home_id,place,kind,width_cm) values ('10000000-0000-0000-0000-000000000001','Salotto','gap',0)$$);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_sizes(home_id,who,kind,size) values ('10000000-0000-0000-0000-000000000001','X','boh','1')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_sizes set home_id=null$$);
select pg_temp.refused('né una misura', $$update public.home_spaces set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_sizes(who,kind,size) values ('Io','ring','14')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiorna', $$update public.home_sizes set size='35'$$);
insert into results select 'e non vede quelle personali di Anna', (select count(*)=1 from public.home_sizes);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select size='35' from public.home_sizes) and (select count(*)=2 from public.home_spaces);
with x as (update public.home_spaces set notes='x' returning 1) insert into results select 'ma non cambia le misure', count(*)=0 from x;
with x as (delete from public.home_sizes returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_sizes(home_id,who,kind,size) values ('10000000-0000-0000-0000-000000000001','X','top','M')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_sizes)+(select count(*) from public.home_spaces)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_spaces$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_sizes where id=:C; delete from public.home_spaces where id=:E;
select pg_temp.works('«Annulla» su una taglia', $$select pg_temp.undo('home_sizes','a8000000-0000-0000-0000-000000000001')$$);
select pg_temp.works('«Annulla» su una misura', $$select pg_temp.undo('home_spaces','a8100000-0000-0000-0000-000000000001')$$);
insert into results select 'tornano com''erano', (select size='35' and growing from public.home_sizes where id=:C) and (select width_cm=60.5 and name='Lavatrice' from public.home_spaces where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_sizes(user_id,home_id,who,size) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'M' from generate_series(1,299) g; end $$;
select pg_temp.refused('al massimo 300', $$insert into public.home_sizes(user_id,home_id,who,size) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','M')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_sizes where home_id is not null) and (select count(*)=0 from public.home_spaces);
select test, case when ok then 'ok' else 'NO' end from results;
