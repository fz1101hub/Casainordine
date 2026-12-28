-- Prova locale di migrate_v121_da_fare.sql.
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
\set C '''af000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_wishes(id,home_id,title,kind,place,link) values (:C,:H,'Il film nuovo','film','Al cinema','https://example.org/film');
insert into public.home_wish_votes(wish_id,wants) values (:C,1);
insert into results select 'un''idea e il voto di Anna', (select done_on is null from public.home_wishes) and (select wants=1 and stars is null and user_id='00000000-0000-0000-0000-00000000000a' from public.home_wish_votes);
select pg_temp.refused('due voti della stessa persona', $$insert into public.home_wish_votes(wish_id,wants) values ('af000000-0000-0000-0000-000000000001',-1)$$);
select pg_temp.refused('sei stelle', $$update public.home_wish_votes set stars=6$$);
select pg_temp.refused('un voto a nome di un altro', $$insert into public.home_wish_votes(wish_id,user_id,wants) values ('af000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b',1)$$);
select pg_temp.refused('un collegamento che non è una pagina', $$insert into public.home_wishes(home_id,title,link) values ('10000000-0000-0000-0000-000000000001','X','javascript:alert(1)')$$);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_wishes(home_id,title,kind) values ('10000000-0000-0000-0000-000000000001','X','boh')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_wishes set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_wishes(id,title) values ('af000000-0000-0000-0000-000000000002','Solo mio')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quella personale di Anna', (select count(*)=1 from public.home_wishes);
select pg_temp.refused('né può votarla', $$insert into public.home_wish_votes(wish_id,wants) values ('af000000-0000-0000-0000-000000000002',1)$$);
select pg_temp.works('l''editor la segna fatta', $$update public.home_wishes set done_on='2026-12-27'$$);
with x as (update public.home_wish_votes set stars=1 returning 1) insert into results select 'ma non cambia il voto di Anna', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('anche chi legge soltanto vota', $$insert into public.home_wish_votes(wish_id,stars,comment) values ('af000000-0000-0000-0000-000000000001',4,'Bello')$$);
select pg_temp.works('e corregge il suo voto', $$update public.home_wish_votes set stars=5 where user_id='00000000-0000-0000-0000-00000000000c'$$);
insert into results select 'e vede quelli di tutti', (select count(*)=2 from public.home_wish_votes);
with x as (update public.home_wishes set title='x' returning 1) insert into results select 'ma non cambia l''idea', count(*)=0 from x;
with x as (delete from public.home_wishes returning 1) insert into results select 'né la elimina', count(*)=0 from x;
select pg_temp.refused('né ne aggiunge', $$insert into public.home_wishes(home_id,title) values ('10000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_wishes)+(select count(*) from public.home_wish_votes)=0;
select pg_temp.refused('né un voto', $$insert into public.home_wish_votes(wish_id,wants) values ('af000000-0000-0000-0000-000000000001',1)$$);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_wishes$$);
select pg_temp.refused('né i voti', $$select count(*) from public.home_wish_votes$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_wishes where id=:C;
insert into results select 'eliminata l''idea, anche i voti', (select count(*)=0 from public.home_wish_votes);
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_wishes','af000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i voti di tutti', (select done_on='2026-12-27' from public.home_wishes where id=:C) and (select count(*)=2 and max(stars)=5 from public.home_wish_votes);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_custody') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_wishes(user_id,home_id,title) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,499) g; end $$;
select pg_temp.refused('al massimo 500', $$insert into public.home_wishes(user_id,home_id,title) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_wishes where home_id is not null) and (select count(*)=0 from public.home_wish_votes);
select test, case when ok then 'ok' else 'NO' end from results;
