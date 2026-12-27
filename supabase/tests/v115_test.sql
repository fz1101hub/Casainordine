-- Prova locale di migrate_v115_se_non_ci_sono.sql.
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
\set C '''a9000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_handover_notes(id,home_id,topic,title,body) values (:C,:H,'documents','Documenti','Nel cassetto grigio dello studio');
insert into results select 'una nota', (select topic='documents' from public.home_handover_notes);
select pg_temp.refused('argomento sconosciuto', $$insert into public.home_handover_notes(home_id,topic,title,body) values ('10000000-0000-0000-0000-000000000001','boh','X','y')$$);
select pg_temp.refused('senza testo no', $$insert into public.home_handover_notes(home_id,title,body) values ('10000000-0000-0000-0000-000000000001','X',' ')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_handover_notes set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_handover_notes(topic,title,body) values ('bank','Banca','Filiale di via Roma')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor aggiorna', $$update public.home_handover_notes set body='Nel cassetto blu'$$);
insert into results select 'e non vede quelle personali di Anna', (select count(*)=1 from public.home_handover_notes);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select body='Nel cassetto blu' from public.home_handover_notes);
with x as (update public.home_handover_notes set title='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_handover_notes returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_handover_notes(home_id,title,body) values ('10000000-0000-0000-0000-000000000001','X','y')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_handover_notes)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_handover_notes$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_handover_notes where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_handover_notes','a9000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select body='Nel cassetto blu' and topic='documents' from public.home_handover_notes where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_handover_notes(user_id,home_id,title,body) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'x' from generate_series(1,59) g; end $$;
select pg_temp.refused('al massimo 60', $$insert into public.home_handover_notes(user_id,home_id,title,body) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','x')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_handover_notes where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
