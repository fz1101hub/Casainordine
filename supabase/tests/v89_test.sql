-- Prova locale di migrate_v89_paghetta.sql.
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


-- ===== Giorni di paghetta (gli stessi casi di tests/paghetta.test.mjs) =====
insert into results select 'giorno della settimana: sempre dopo la data', private.v89_next_day('week',6,'2026-12-24')='2026-12-26' and private.v89_next_day('week',4,'2026-12-24')='2026-12-31' and private.v89_next_day('week',7,'2026-12-24')='2026-12-27' and private.v89_next_day('week',1,'2026-12-27')='2026-12-28';
insert into results select 'giorno del mese: il 31 diventa l''ultimo', private.v89_next_day('month',31,'2027-01-31')='2027-02-28' and private.v89_next_day('month',31,'2027-02-28')='2027-03-31' and private.v89_next_day('month',30,'2028-01-31')='2028-02-29' and private.v89_next_day('month',1,'2026-12-24')='2027-01-01' and private.v89_next_day('month',24,'2026-12-24')='2027-01-24' and private.v89_next_day('month',25,'2026-12-24')='2026-12-25';

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t(oggi date); grant all on t to authenticated; insert into t select (now() at time zone 'Europe/Rome')::date;

-- ===== Figli =====
select pg_temp.works('due figli senza account e uno con l''account', $$insert into public.home_allowances(id,home_id,name,child_user,amount_cents,every,day,next_on) select x.id::uuid,'10000000-0000-0000-0000-000000000001',x.name,x.u::uuid,x.cents,'week',6,case when x.cents>0 then t.oggi - 15 end from t,
 (values ('a1000000-0000-0000-0000-000000000001','Luca',null,500),('a1000000-0000-0000-0000-000000000002','Sara',null,0),('a1000000-0000-0000-0000-000000000003','Bruno','00000000-0000-0000-0000-00000000000b',300)) x(id,name,u,cents)$$);
select pg_temp.refused('stesso nome due volte nella casa', $$insert into public.home_allowances(home_id,name) values ('10000000-0000-0000-0000-000000000001',' luca ')$$);
select pg_temp.works('stesso nome nello spazio personale', $$insert into public.home_allowances(id,name,amount_cents,every,day,next_on) select 'a1000000-0000-0000-0000-000000000009','Luca',1000,'month',31,oggi + 5 from t$$);
select pg_temp.refused('account di chi non è nella casa', $$insert into public.home_allowances(home_id,name,child_user) values ('10000000-0000-0000-0000-000000000001','Dario','00000000-0000-0000-0000-00000000000d')$$);
select pg_temp.refused('importo senza la prossima data', $$insert into public.home_allowances(home_id,name,amount_cents) values ('10000000-0000-0000-0000-000000000001','Dario',500)$$);
select pg_temp.refused('in pausa con una prossima data', $$update public.home_allowances set paused=true where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('ottavo giorno della settimana', $$update public.home_allowances set day=8 where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('trentunesimo giorno del mese', $$update public.home_allowances set every='month', day=31 where id='a1000000-0000-0000-0000-000000000001'; update public.home_allowances set every='week', day=6 where id='a1000000-0000-0000-0000-000000000001'$$);

-- ===== Paghetta nel suo giorno =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'C (sola lettura) vede i figli e non segna le paghette', (select count(*) from public.home_allowances)=3 and public.v89_allowance_credit('10000000-0000-0000-0000-000000000001')=0;
select pg_temp.refused('C non aggiunge movimenti', $$insert into public.home_allowance_entries(allowance_id,kind,amount_cents,on_date) values ('a1000000-0000-0000-0000-000000000001','extra',100,'2026-12-01')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'D (fuori) non vede niente', (select count(*) from public.home_allowances)+(select count(*) from public.home_allowance_entries)=0 and public.v89_allowance_credit('10000000-0000-0000-0000-000000000001')=0;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table made(n int); grant all on made to authenticated, service_role;
insert into made select public.v89_allowance_credit('10000000-0000-0000-0000-000000000001');
insert into results select 'le paghette saltate arrivano tutte (due o tre settimane per due figli)', (select n from made)=(select count(*) from public.home_allowance_entries) and (select count(*) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000001') between 3 and 4;
insert into results select 'nei sabati, e la prossima è dopo oggi', (select bool_and(extract(isodow from on_date)=6 or on_date=(select oggi - 15 from t)) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000001') and (select next_on > oggi and next_on <= oggi + 7 and extract(isodow from next_on)=6 from public.home_allowances, t where id='a1000000-0000-0000-0000-000000000001');
insert into results select 'chiederlo di nuovo non aggiunge niente', public.v89_allowance_credit('10000000-0000-0000-0000-000000000001')=0;
insert into results select 'lo spazio personale non c''entra', (select count(*) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000009')=0;
select pg_temp.refused('due paghette lo stesso giorno', $$insert into public.home_allowance_entries(allowance_id,kind,amount_cents,on_date) select allowance_id,'allowance',500,on_date from public.home_allowance_entries where kind='allowance' limit 1$$);
insert into results select 'una data nel futuro si ferma a oggi', public.v89_allowance_credit('10000000-0000-0000-0000-000000000001', (select oggi + 60 from t))=0;

-- ===== Movimenti e obiettivi =====
select pg_temp.works('un regalo, una spesa e un obiettivo', $$
 insert into public.home_allowance_entries(allowance_id,kind,amount_cents,on_date,note) values ('a1000000-0000-0000-0000-000000000002','extra',2000,'2026-12-01','Nonna'),('a1000000-0000-0000-0000-000000000002','spend',-350,'2026-12-02','Figurine');
 insert into public.home_allowance_goals(id,allowance_id,title,target_cents) values ('a2000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000002','Bicicletta',15000);
 insert into public.home_allowance_entries(allowance_id,goal_id,kind,amount_cents,on_date) values ('a1000000-0000-0000-0000-000000000002','a2000000-0000-0000-0000-000000000001','goal',-1000,'2026-12-03')$$);
insert into results select 'saldo di Sara: 6,50', (select sum(amount_cents) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000002')=650;
select pg_temp.refused('una spesa con il segno più', $$insert into public.home_allowance_entries(allowance_id,kind,amount_cents,on_date) values ('a1000000-0000-0000-0000-000000000002','spend',100,'2026-12-01')$$);
select pg_temp.refused('soldi per l''obiettivo di un altro figlio', $$insert into public.home_allowance_entries(allowance_id,goal_id,kind,amount_cents,on_date) values ('a1000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001','goal',-100,'2026-12-01')$$);
select pg_temp.refused('un movimento non si corregge', $$update public.home_allowance_entries set amount_cents=1 where note='Nonna'$$);
delete from public.home_allowance_goals where id='a2000000-0000-0000-0000-000000000001';
insert into results select 'obiettivo tolto: i soldi tornano nel saldo', (select sum(amount_cents) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000002')=1650;
select pg_temp.works('annulla: torna l''obiettivo', $$select pg_temp.undo('home_allowance_goals','a2000000-0000-0000-0000-000000000001')$$);
insert into results select 'con i soldi messi da parte', (select sum(amount_cents) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000002')=650;
delete from public.home_allowances where id='a1000000-0000-0000-0000-000000000002';
select pg_temp.works('annulla: torna la paghetta di Sara', $$select pg_temp.undo('home_allowances','a1000000-0000-0000-0000-000000000002')$$);
insert into results select 'con obiettivo, movimenti e saldo', (select count(*) from public.home_allowance_goals)=1 and (select sum(amount_cents) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000002')=650 and (select count(*) from public.home_allowance_entries where allowance_id='a1000000-0000-0000-0000-000000000002')=3;
insert into results select 'il nome nel registro', exists(select 1 from public.home_audit_log where source_table='home_allowances' and action='DELETE' and summary='Sara');

-- ===== Faccende che valgono =====
select pg_temp.works('faccenda da 50 centesimi: Sara, Anna, Bruno', $$insert into public.home_chores(id,home_id,title,every_days,next_on,people,reward_cents) select 'c1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Apparecchiare',1,oggi,'[{"name":"sara"},{"name":"Anna","user_id":"00000000-0000-0000-0000-00000000000a"},{"name":"B.","user_id":"00000000-0000-0000-0000-00000000000b"}]',50 from t$$);
select pg_temp.refused('compenso di zero', $$update public.home_chores set reward_cents=0 where id='c1000000-0000-0000-0000-000000000001'$$);
create temp table done(n int, r jsonb); grant all on done to authenticated;
insert into done select 1, public.v80_chore_done('c1000000-0000-0000-0000-000000000001', oggi) from t;
insert into results select 'fatta da Sara: 50 centesimi nel suo salvadanaio', (select r->'reward' from done where n=1)='{"name":"Sara","cents":50}' and (select amount_cents from public.home_allowance_entries where kind='chore' and note='Apparecchiare')=50;
insert into done select 2, public.v80_chore_done('c1000000-0000-0000-0000-000000000001', oggi) from t;
insert into results select 'fatta da Anna, che non ha paghetta: niente', (select r->'reward' from done where n=2)='null' and (select count(*) from public.home_allowance_entries where kind='chore')=1;
insert into done select 3, public.v80_chore_done('c1000000-0000-0000-0000-000000000001', oggi) from t;
insert into results select 'Bruno si riconosce dall''account', (select r->'reward'->>'name' from done where n=3)='Bruno';
delete from public.home_chore_log where id=(select (r->>'log_id')::uuid from done where n=3);
insert into results select '«Annulla» su «Fatto» toglie il compenso', (select count(*) from public.home_allowance_entries where kind='chore')=1;
delete from public.home_chores where id='c1000000-0000-0000-0000-000000000001';
insert into results select 'eliminare la faccenda non toglie il guadagno', (select count(*) from public.home_allowance_entries where kind='chore' and chore_log_id is null)=1;
select pg_temp.works('annulla: torna la faccenda', $$select pg_temp.undo('home_chores','c1000000-0000-0000-0000-000000000001')$$);
insert into results select 'con il suo compenso, senza pagarlo due volte', (select reward_cents from public.home_chores)=50 and (select count(*) from public.home_allowance_entries where kind='chore')=1;

-- ===== Server: tutte le paghette =====
reset role; select set_config('request.jwt.claims','',false);
update public.home_allowances set next_on=(select oggi from t) where next_on is not null;
delete from public.home_allowance_entries where on_date=(select oggi from t) and kind='allowance';
set role service_role;
insert into made select public.v89_allowance_credit(null, null, true);
reset role;
insert into results select 'il server segna quelle di tutti gli spazi', (select count(*) from public.home_allowance_entries where kind='allowance' and on_date=(select oggi from t))=3 and (select max(n) from made)>=3;
insert into results select 'avviso e preferenza', (select push_allowance from (select true push_allowance) x) and exists(select 1 from information_schema.columns where table_name='user_alert_preferences' and column_name='push_allowance' and column_default='true');
select pg_temp.works('avviso di paghetta', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','allowance','a1000000-0000-0000-0000-000000000001','2026-12-26','Paghetta','Luca')$$);
-- L'account del figlio se ne va: la paghetta resta, con il nome.
delete from auth.users where id='00000000-0000-0000-0000-00000000000b';
insert into results select 'account del figlio cancellato: resta il salvadanaio', (select child_user is null from public.home_allowances where name='Bruno');
select test, case when ok then 'ok' else 'NO' end from results;
