-- Prova locale di migrate_v119_due_case.sql.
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
\set D '''ad100000-0000-0000-0000-000000000001'''
\set E '''ad200000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_custody(id,home_id,children,home_a,home_b,starts_on,nights) values (:C,:H,'Luca e Sara','Mamma','Papà','2026-12-28',array['a','a','a','a','a','a','a','b','b','b','b','b','b','b']);
insert into public.home_custody_days(id,custody_id,on_date,place,note) values (:D,:C,'2026-12-31','b','Capodanno');
insert into public.home_custody_costs(id,custody_id,title,kind,amount_cents,on_date,paid_by) values (:E,:C,'Occhiali','health',18000,'2026-12-20','a');
insert into results select 'un calendario, una notte diversa, una spesa', (select share_a=50 and cardinality(nights)=14 from public.home_custody) and (select place='b' from public.home_custody_days) and (select share_a is null and settled_on is null from public.home_custody_costs);
select pg_temp.refused('una casa che non c''è', $$insert into public.home_custody(home_id,children,home_a,home_b,starts_on,nights) values ('10000000-0000-0000-0000-000000000001','X','A','B','2026-12-28',array['c'])$$);
select pg_temp.refused('nessuna notte', $$insert into public.home_custody(home_id,children,home_a,home_b,starts_on,nights) values ('10000000-0000-0000-0000-000000000001','X','A','B','2026-12-28',array[]::text[])$$);
select pg_temp.refused('la stessa notte due volte', $$insert into public.home_custody_days(custody_id,on_date,place) values ('ad000000-0000-0000-0000-000000000001','2026-12-31','a')$$);
select pg_temp.refused('oltre il cento per cento', $$update public.home_custody set share_a=101$$);
select pg_temp.refused('spesa zero', $$insert into public.home_custody_costs(custody_id,title,amount_cents,on_date,paid_by) values ('ad000000-0000-0000-0000-000000000001','X',0,'2026-12-20','a')$$);
select pg_temp.refused('pagata da nessuno dei due', $$insert into public.home_custody_costs(custody_id,title,amount_cents,on_date,paid_by) values ('ad000000-0000-0000-0000-000000000001','X',10,'2026-12-20','c')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_custody set home_id=null$$);
select pg_temp.refused('né una spesa in un altro calendario', $$update public.home_custody_costs set custody_id=gen_random_uuid()$$);
select pg_temp.works('personale', $$insert into public.home_custody(children,home_a,home_b,starts_on,nights) values ('Luca','Io','Marco','2026-12-28',array['a','b'])$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quello personale di Anna', (select count(*)=1 from public.home_custody);
select pg_temp.works('l''editor segna saldata la spesa', $$update public.home_custody_costs set settled_on='2026-12-28'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select settled_on='2026-12-28' from public.home_custody_costs) and (select note='Capodanno' from public.home_custody_days);
with x as (update public.home_custody_days set place='a' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_custody returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_custody_days(custody_id,on_date,place) values ('ad000000-0000-0000-0000-000000000001','2027-01-01','a')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_custody)+(select count(*) from public.home_custody_days)+(select count(*) from public.home_custody_costs)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_custody$$);
select pg_temp.refused('né le spese', $$select count(*) from public.home_custody_costs$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_custody_costs where id=:E;
select pg_temp.works('«Annulla» su una spesa', $$select pg_temp.undo('home_custody_costs','ad200000-0000-0000-0000-000000000001')$$);
delete from public.home_custody_days where id=:D;
select pg_temp.works('«Annulla» su una notte', $$select pg_temp.undo('home_custody_days','ad100000-0000-0000-0000-000000000001')$$);
delete from public.home_custody where id=:C;
insert into results select 'eliminato il calendario, via tutto', (select count(*)=0 from public.home_custody_days) and (select count(*)=0 from public.home_custody_costs);
select pg_temp.works('«Annulla» sul calendario', $$select pg_temp.undo('home_custody','ad000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select home_b='Papà' and cardinality(nights)=14 and nights[8]='b' from public.home_custody where id=:C) and (select count(*)=1 from public.home_custody_days where id=:D) and (select amount_cents=18000 from public.home_custody_costs where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_care_people') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_custody(user_id,home_id,children,home_a,home_b,starts_on,nights) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'A','B','2026-12-28',array['a'] from generate_series(1,5) g; end $$;
select pg_temp.refused('al massimo 6', $$insert into public.home_custody(user_id,home_id,children,home_a,home_b,starts_on,nights) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','A','B','2026-12-28',array['a'])$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_custody where home_id is not null) and (select count(*)=0 from public.home_custody_costs);
select test, case when ok then 'ok' else 'NO' end from results;
