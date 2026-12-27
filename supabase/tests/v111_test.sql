-- Prova locale di migrate_v111_entrate.sql.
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
\set C '''a5000000-0000-0000-0000-000000000001'''
\set E '''a5100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_incomes(id,home_id,name,who,amount_cents,starts_on) values (:C,:H,'Stipendio','Anna',165000,'2026-01-27');
insert into public.home_income_entries(id,income_id,month,amount_cents) values (:E,:C,'2026-06-01',172000);
insert into results select 'uno stipendio e un mese diverso', (select kind='salary' and every_months=1 from public.home_incomes) and (select amount_cents=172000 from public.home_income_entries);
select pg_temp.refused('lo stesso mese due volte no', $$insert into public.home_income_entries(income_id,month,amount_cents) values ('a5000000-0000-0000-0000-000000000001','2026-06-01',1)$$);
select pg_temp.refused('il mese comincia dal primo', $$insert into public.home_income_entries(income_id,month,amount_cents) values ('a5000000-0000-0000-0000-000000000001','2026-07-02',1)$$);
select pg_temp.works('un mese senza stipendio', $$insert into public.home_income_entries(income_id,month,amount_cents) values ('a5000000-0000-0000-0000-000000000001','2026-08-01',0)$$);
select pg_temp.refused('importo zero no', $$insert into public.home_incomes(home_id,name,amount_cents,starts_on) values ('10000000-0000-0000-0000-000000000001','X',0,'2026-01-01')$$);
select pg_temp.refused('non finisce prima di cominciare', $$insert into public.home_incomes(home_id,name,amount_cents,starts_on,ends_on) values ('10000000-0000-0000-0000-000000000001','X',1,'2026-02-01','2026-01-01')$$);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_incomes(home_id,name,kind,amount_cents,starts_on) values ('10000000-0000-0000-0000-000000000001','X','lotteria',1,'2026-02-01')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_incomes set home_id=null$$);
select pg_temp.refused('né un mese in un''altra entrata', $$update public.home_income_entries set income_id=gen_random_uuid()$$);
select pg_temp.works('personale, una volta sola', $$insert into public.home_incomes(name,kind,amount_cents,every_months,starts_on) values ('Regalo','gift',5000,0,'2026-12-25')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor segna un mese', $$insert into public.home_income_entries(income_id,month,amount_cents) values ('a5000000-0000-0000-0000-000000000001','2026-09-01',160000)$$);
insert into results select 'e non vede le entrate personali di Anna', (select count(*)=1 from public.home_incomes);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=1 from public.home_incomes) and (select count(*)=3 from public.home_income_entries);
with x as (update public.home_income_entries set amount_cents=1 returning 1) insert into results select 'ma non cambia i mesi', count(*)=0 from x;
with x as (delete from public.home_incomes returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_income_entries(income_id,month,amount_cents) values ('a5000000-0000-0000-0000-000000000001','2026-10-01',1)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_incomes)+(select count(*) from public.home_income_entries)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_incomes$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_income_entries where id=:E;
select pg_temp.works('«Annulla» su un mese', $$select pg_temp.undo('home_income_entries','a5100000-0000-0000-0000-000000000001')$$);
delete from public.home_incomes where id=:C;
insert into results select 'eliminata l''entrata, anche i mesi', (select count(*)=0 from public.home_income_entries);
select pg_temp.works('«Annulla» sull''entrata', $$select pg_temp.undo('home_incomes','a5000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con i suoi mesi', (select amount_cents=165000 and who='Anna' from public.home_incomes where id=:C) and (select count(*)=3 from public.home_income_entries where income_id=:C) and (select amount_cents=172000 from public.home_income_entries where id=:E);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_mortgages') ? 'children' and private.v88_bin_config('home_heating_stocks') ? 'children';
do $$ begin insert into public.home_incomes(user_id,home_id,name,amount_cents,starts_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,1,'2026-01-01' from generate_series(1,49) g; end $$;
select pg_temp.refused('al massimo 50', $$insert into public.home_incomes(user_id,home_id,name,amount_cents,starts_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più',1,'2026-01-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_incomes where home_id is not null) and (select count(*)=0 from public.home_income_entries);
select test, case when ok then 'ok' else 'NO' end from results;
