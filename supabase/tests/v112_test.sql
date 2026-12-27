-- Prova locale di migrate_v112_assicurazioni.sql.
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
\set C '''a6000000-0000-0000-0000-000000000001'''
\set E '''a6100000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_policies(id,home_id,name,kind,company,premium_cents,expires_on,limit_cents,deductible_cents) values (:C,:H,'Auto','car','Alfa',52000,'2027-03-10',645000000000/10,25000);
insert into public.home_claims(id,policy_id,what,happened_on) values (:E,:C,'Tamponamento','2027-01-05');
insert into results select 'una polizza e un sinistro', (select remind_days=30 and not auto_renew and pay_months=12 and limit_cents=64500000000 from public.home_policies) and (select status='todo' from public.home_claims);
select pg_temp.refused('tipo sconosciuto', $$insert into public.home_policies(home_id,name,kind,expires_on) values ('10000000-0000-0000-0000-000000000001','X','boh','2027-01-01')$$);
select pg_temp.refused('cadenza sconosciuta', $$insert into public.home_policies(home_id,name,pay_months,expires_on) values ('10000000-0000-0000-0000-000000000001','X',5,'2027-01-01')$$);
select pg_temp.refused('denunciato prima che succedesse no', $$insert into public.home_claims(policy_id,what,happened_on,reported_on) values ('a6000000-0000-0000-0000-000000000001','X','2027-01-05','2027-01-04')$$);
select pg_temp.refused('stato sconosciuto', $$update public.home_claims set status='boh'$$);
select pg_temp.refused('non si sposta in un''altra casa', $$update public.home_policies set home_id=null$$);
select pg_temp.refused('né un sinistro in un''altra polizza', $$update public.home_claims set policy_id=gen_random_uuid()$$);
select pg_temp.refused('il premio di prima non si scrive a mano', $$update public.home_policies set old_premium_cents=1$$);
update public.home_policies set premium_cents=56000, expires_on='2028-03-10' where id=:C;
insert into results select 'rinnovata: resta scritto quanto costava', (select old_premium_cents=52000 and premium_changed_on=(now() at time zone 'Europe/Rome')::date from public.home_policies where id=:C);
select pg_temp.works('personale', $$insert into public.home_policies(name,kind,expires_on) values ('Vita','life','2027-06-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor denuncia', $$update public.home_claims set status='reported', reported_on='2027-01-06', number='AB12'$$);
insert into results select 'e non vede le polizze personali di Anna', (select count(*)=1 from public.home_policies);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede tutto', (select count(*)=1 from public.home_policies) and (select number='AB12' from public.home_claims);
with x as (update public.home_claims set what='x' returning 1) insert into results select 'ma non cambia i sinistri', count(*)=0 from x;
with x as (delete from public.home_policies returning 1) insert into results select 'né elimina la polizza', count(*)=0 from x;
select pg_temp.refused('né aggiunge', $$insert into public.home_claims(policy_id,what,happened_on) values ('a6000000-0000-0000-0000-000000000001','X','2027-01-05')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_policies)+(select count(*) from public.home_claims)=0;
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_policies$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_claims where id=:E;
select pg_temp.works('«Annulla» su un sinistro', $$select pg_temp.undo('home_claims','a6100000-0000-0000-0000-000000000001')$$);
delete from public.home_policies where id=:C;
insert into results select 'eliminata la polizza, anche il sinistro', (select count(*)=0 from public.home_claims);
select pg_temp.works('«Annulla» sulla polizza', $$select pg_temp.undo('home_policies','a6000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con il suo sinistro', (select premium_cents=56000 and old_premium_cents=52000 from public.home_policies where id=:C) and (select number='AB12' from public.home_claims where id=:E);
reset role;
insert into results select 'avviso e preferenza', (select count(*)=1 from information_schema.columns where table_name='user_alert_preferences' and column_name='push_policies') and (select pg_get_constraintdef(oid) like '%policy%' and pg_get_constraintdef(oid) like '%heating%' from pg_constraint where conname='user_alerts_kind_check');
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('bills') ? 'children' and private.v88_bin_config('home_incomes') ? 'children' and private.v88_bin_config('home_heating_stocks') ? 'children';
do $$ begin insert into public.home_policies(user_id,home_id,name,expires_on) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','n'||g,'2027-01-01' from generate_series(1,59) g; end $$;
select pg_temp.refused('al massimo 60', $$insert into public.home_policies(user_id,home_id,name,expires_on) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','di più','2027-01-01')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_policies where home_id is not null) and (select count(*)=0 from public.home_claims);
select test, case when ok then 'ok' else 'NO' end from results;
