-- Prova locale di migrate_v126_coperture.sql.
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
\set W '''ae000000-0000-0000-0000-000000000001'''
\set E '''ae100000-0000-0000-0000-000000000001'''
\set C '''ae200000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_workers(id,home_id,name,role,pay_cents) values (:W,:H,'Marta','babysitter',900);
insert into public.home_worker_entries(id,worker_id,kind,on_date,hours) values (:E,:W,'hours','2027-01-08',9);
insert into public.home_covers(id,home_id,on_date,starts_at,ends_at,who,worker_id,children) values (:C,:H,'2027-01-08','21:30','06:30','Marta',:W,'Luca e Sara');
insert into results select 'una notte con la babysitter', (select state='asked' and worker_id=:W and not logged from public.home_covers);
select pg_temp.works('ha detto di sì, e le ore segnate', $$update public.home_covers set state='yes', logged=true$$);
insert into results select 'segnate', (select logged and updated_at>=created_at from public.home_covers);
select pg_temp.refused('inizio e fine uguali', $$insert into public.home_covers(home_id,on_date,starts_at,ends_at,who) values ('10000000-0000-0000-0000-000000000001','2027-01-08','21:00','21:00','X')$$);
select pg_temp.refused('senza nome', $$insert into public.home_covers(home_id,on_date,starts_at,ends_at,who) values ('10000000-0000-0000-0000-000000000001','2027-01-08','21:00','23:00',' ')$$);
select pg_temp.refused('una risposta che non c''è', $$update public.home_covers set state='forse'$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_covers set home_id=null$$);
-- Personale, con la babysitter della casa: resta il nome, senza collegamento.
select pg_temp.works('personale', $$insert into public.home_covers(on_date,starts_at,ends_at,who,worker_id) values ('2027-01-09','20:00','23:00','Marta','ae000000-0000-0000-0000-000000000001')$$);
insert into results select 'la babysitter di un altro spazio non si collega', (select worker_id is null and who='Marta' from public.home_covers where home_id is null);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quella personale di Anna', (select count(*)=1 from public.home_covers);
select pg_temp.works('l''editor aggiunge', $$insert into public.home_covers(home_id,on_date,starts_at,ends_at,who) values ('10000000-0000-0000-0000-000000000001','2027-01-15','21:00','06:00','Nonna Pia')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*)=2 from public.home_covers);
with x as (update public.home_covers set state='no' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_covers returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_covers(home_id,on_date,starts_at,ends_at,who) values ('10000000-0000-0000-0000-000000000001','2027-01-15','21:00','06:00','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_covers);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_covers$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_covers where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_covers','ae200000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select who='Marta' and state='yes' and logged and worker_id=:W from public.home_covers where id=:C);
delete from public.home_workers where id=:W;
insert into results select 'eliminata la babysitter, resta il nome', (select who='Marta' and worker_id is null from public.home_covers where id=:C);
select pg_temp.works('«Annulla» sulla babysitter', $$select pg_temp.undo('home_workers','ae000000-0000-0000-0000-000000000001')$$);
insert into results select 'ritrova le sue sere e le sue ore', (select worker_id=:W from public.home_covers where id=:C) and (select hours=9 from public.home_worker_entries where id=:E);
delete from public.home_covers where id=:C;
delete from public.home_workers where id=:W;
select pg_temp.works('«Annulla» anche se la babysitter non c''è più', $$select pg_temp.undo('home_covers','ae200000-0000-0000-0000-000000000001')$$);
insert into results select 'resta il nome', (select who='Marta' and worker_id is null from public.home_covers where id=:C);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_custody') ? 'children' and private.v88_bin_config('home_shifts') ? 'children';
do $$ begin insert into public.home_covers(user_id,home_id,on_date,starts_at,ends_at,who) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','2027-01-01','20:00','23:00','n'||g from generate_series(1,998) g; end $$;
select pg_temp.refused('al massimo 1000', $$insert into public.home_covers(user_id,home_id,on_date,starts_at,ends_at,who) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','2027-01-01','20:00','23:00','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_covers where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
