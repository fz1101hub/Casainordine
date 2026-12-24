-- Prova locale di migrate_v90_prestiti_chiavi.sql.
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
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
-- «Annulla»: la voce del cestino di questa riga, ripristinata.
create or replace function pg_temp.undo(tab text, rid uuid) returns uuid language sql as $$
 select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null))$$;


set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('un prestito, una cosa presa in prestito e due copie delle chiavi', $$insert into public.home_loans(id,home_id,kind,title,person,copies,since_on,due_on) values
 ('a1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','lent','Trapano','Marco',1,'2026-12-01','2026-12-24'),
 ('a1000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','borrowed','Teglia','Zia Pina',1,null,null),
 ('a1000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','key','Portone e casa','Idraulico',2,'2026-12-10',null)$$);
select pg_temp.works('una voce personale', $$insert into public.home_loans(id,kind,title,person) values ('a1000000-0000-0000-0000-000000000009','lent','Libro','Sara')$$);
select pg_temp.refused('due copie di un trapano', $$insert into public.home_loans(home_id,kind,title,person,copies) values ('10000000-0000-0000-0000-000000000001','lent','Trapano','Marco',2)$$);
select pg_temp.refused('deve tornare prima di partire', $$insert into public.home_loans(home_id,title,person,since_on,due_on) values ('10000000-0000-0000-0000-000000000001','Scala','Marco','2026-12-10','2026-12-01')$$);
select pg_temp.refused('tornato prima di partire', $$update public.home_loans set returned_on='2026-11-01' where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('senza la persona', $$insert into public.home_loans(home_id,title,person) values ('10000000-0000-0000-0000-000000000001','Scala',' ')$$);
select pg_temp.refused('tipo inventato', $$insert into public.home_loans(home_id,kind,title,person) values ('10000000-0000-0000-0000-000000000001','gift','Scala','Marco')$$);
select pg_temp.refused('spostarlo in un altro spazio', $$update public.home_loans set home_id=null where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('restituito', $$update public.home_loans set returned_on='2026-12-23' where id='a1000000-0000-0000-0000-000000000001'$$);

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('B (editor) aggiunge', $$insert into public.home_loans(home_id,title,person) values ('10000000-0000-0000-0000-000000000001','Scala','Marco')$$);
insert into results select 'B non vede la voce personale di A', (select count(*) from public.home_loans)=4;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'C (sola lettura) vede', (select count(*) from public.home_loans)=4;
select pg_temp.refused('ma non aggiunge', $$insert into public.home_loans(home_id,title,person) values ('10000000-0000-0000-0000-000000000001','Scala','Marco')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_loans set title='Altro' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_loans returning 1) insert into touched select count(*) from x;
insert into results select 'né cambia o cancella', (select sum(n) from touched)=0;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'D (fuori) non vede niente', (select count(*) from public.home_loans)=0;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_loans where id='a1000000-0000-0000-0000-000000000003';
select pg_temp.works('annulla: tornano le chiavi', $$select pg_temp.undo('home_loans','a1000000-0000-0000-0000-000000000003')$$);
insert into results select 'con chi le ha e quante sono', (select person='Idraulico' and copies=2 and since_on='2026-12-10' from public.home_loans where id='a1000000-0000-0000-0000-000000000003');
insert into results select 'nel registro con il nome', exists(select 1 from public.home_audit_log where source_table='home_loans' and action='RESTORE' and summary='Portone e casa');
insert into results select 'preferenza accesa', (select column_default from information_schema.columns where table_name='user_alert_preferences' and column_name='push_loans')='true';
reset role;
select pg_temp.works('avviso del prestito', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','loan','a1000000-0000-0000-0000-000000000001','2026-12-24','Trapano','Marco')$$);
insert into public.home_loans(user_id,home_id,title,person) select '00000000-0000-0000-0000-00000000000a',null,'Voce '||n,'Marco' from generate_series(1,299) n;
select pg_temp.refused('oltre 300 per spazio', $$insert into public.home_loans(user_id,home_id,title,person) values ('00000000-0000-0000-0000-00000000000a',null,'Troppo','Marco')$$);
select test, case when ok then 'ok' else 'NO' end from results;
