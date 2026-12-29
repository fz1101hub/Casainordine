-- Prova locale di migrate_v128_bonus.sql.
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
\set C '''b4000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_benefits(id,home_id,kind,title,next_on) values (:C,:H,'child','Assegno unico','2027-02-28');
insert into results select 'un bonus da chiedere', (select status='todo' and every_months=1 and amount_cents is null and remind and not in_income from public.home_benefits);
select pg_temp.works('arriva ogni mese', $$update public.home_benefits set status='active', amount_cents=19940, asked_on='2027-01-10', in_income=true$$);
select pg_temp.refused('un bonus che non c''è', $$update public.home_benefits set kind='boh'$$);
select pg_temp.refused('ogni quattro mesi no', $$update public.home_benefits set every_months=4$$);
select pg_temp.refused('importo zero', $$update public.home_benefits set amount_cents=0$$);
select pg_temp.refused('un indirizzo non sicuro', $$update public.home_benefits set url='javascript:alert(1)'$$);
select pg_temp.refused('senza nome', $$insert into public.home_benefits(home_id,title) values ('10000000-0000-0000-0000-000000000001',' ')$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_benefits set home_id=null$$);
select pg_temp.works('personale', $$insert into public.home_benefits(title) values ('Bonus trasporti')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'l''editor non vede quello personale di Anna', (select count(*)=1 from public.home_benefits);
select pg_temp.works('l''editor sposta il rinnovo', $$update public.home_benefits set next_on='2028-02-29'$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede', (select next_on='2028-02-29' from public.home_benefits);
with x as (update public.home_benefits set title='x' returning 1) insert into results select 'ma non cambia', count(*)=0 from x;
with x as (delete from public.home_benefits returning 1) insert into results select 'né elimina', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_benefits(home_id,title) values ('10000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*)=0 from public.home_benefits);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_benefits$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_benefits where id=:C;
select pg_temp.works('«Annulla»', $$select pg_temp.undo('home_benefits','b4000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna com''era', (select status='active' and amount_cents=19940 and in_income from public.home_benefits where id=:C);
reset role;
select pg_temp.works('l''avviso nuovo', $$insert into public.user_alerts(user_id,kind,title,body,reference_id,event_date) values ('00000000-0000-0000-0000-00000000000a','benefit','Rinnovo','x','b4000000-0000-0000-0000-000000000001','2027-02-14')$$);
insert into results select 'la preferenza è accesa', (select column_default='true' from information_schema.columns where table_schema='public' and table_name='user_alert_preferences' and column_name='push_benefits');
insert into results select 'le regole e gli avvisi di prima ci sono ancora', private.v88_bin_config('home_shifts') #>> '{children,4,as}' = 'payslips' and private.v88_bin_config('home_covers') is not null and (select pg_get_constraintdef(oid) ~ '''custody''' from pg_constraint where conname='user_alerts_kind_check');
do $$ begin insert into public.home_benefits(user_id,home_id,title) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g from generate_series(1,199) g; end $$;
select pg_temp.refused('al massimo 200', $$insert into public.home_benefits(user_id,home_id,title) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_benefits where home_id is not null);
select test, case when ok then 'ok' else 'NO' end from results;
