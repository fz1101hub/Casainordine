-- Prova locale di migrate_v117_patrimonio.sql.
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
\set C '''ab000000-0000-0000-0000-000000000001'''
\set E '''ab100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_accounts(id,home_id,name,kind,who) values (:C,:H,'Conto Alfa','bank','Anna');
insert into public.home_account_values(id,account_id,on_date,value_cents) values (:E,:C,'2026-11-30',350000);
insert into results select 'un conto e quanto c''era', (select kind='bank' and closed_on is null from public.home_accounts) and (select value_cents=350000 from public.home_account_values);
select pg_temp.works('in rosso si può', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000001','2026-12-01',-5000)$$);
select pg_temp.refused('due valori lo stesso giorno no', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000001','2026-12-01',1)$$);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_accounts(home_id,name,kind) values ('10000000-0000-0000-0000-000000000001','X','boh')$$);
select pg_temp.refused('nome vuoto', $$insert into public.home_accounts(home_id,name) values ('10000000-0000-0000-0000-000000000001',' ')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_accounts set home_id=null$$);
select pg_temp.refused('né un valore in un altro conto', $$update public.home_account_values set account_id=gen_random_uuid()$$);
select pg_temp.works('uno personale', $$insert into public.home_accounts(id,name,kind) values ('ab000000-0000-0000-0000-000000000002','Solo mio','savings')$$);
select pg_temp.works('con il suo valore', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000002','2026-12-01',900)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quello personale di Anna, né il suo valore', (select count(*)=1 from public.home_accounts) and (select count(*)=2 from public.home_account_values);
select pg_temp.works('l''editor aggiorna', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000001','2026-12-28',420000)$$);
select pg_temp.refused('ma non in quello personale', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000002','2026-12-28',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select count(*)=3 from public.home_account_values);
with x as (update public.home_account_values set value_cents=1 returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_accounts returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_account_values(account_id,on_date,value_cents) values ('ab000000-0000-0000-0000-000000000001','2026-12-27',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_accounts)+(select count(*) from public.home_account_values)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_accounts$$);
select pg_temp.refused('né i valori', $$select count(*) from public.home_account_values$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_account_values where id=:E;
select pg_temp.works('«Annulla» su un valore', $$select pg_temp.undo('home_account_values','ab100000-0000-0000-0000-000000000001')$$);
delete from public.home_accounts where id=:C;
insert into results select 'eliminato il conto, anche i valori', (select count(*)=1 from public.home_account_values);
select pg_temp.works('«Annulla» sul conto', $$select pg_temp.undo('home_accounts','ab000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i suoi valori', (select who='Anna' from public.home_accounts where id=:C) and (select count(*)=3 from public.home_account_values where account_id=:C) and (select value_cents=350000 from public.home_account_values where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_shifts') ? 'children' and private.v88_bin_config('home_policies') ? 'children';
do $$ begin insert into public.home_accounts(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,59) g; end $$;
select pg_temp.refused('al massimo 60', $$insert into public.home_accounts(user_id,home_id,name) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_accounts where home_id is not null) and (select count(*)=1 from public.home_account_values);
select test, case when ok then 'ok' else 'NO' end from results;
