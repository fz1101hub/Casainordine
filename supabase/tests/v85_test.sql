-- Prova locale di migrate_v85_compleanni.sql.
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
set role authenticated;


-- ===== A (proprietaria): il compleanno di B, membro della casa =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('compleanno di B', $$insert into public.home_occasions(id,home_id,kind,name,month,day,since_year,about_user) values
 ('c1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','birthday','Bruno',3,14,1990,'00000000-0000-0000-0000-00000000000b')$$);
select pg_temp.works('idea, regalo comprato e budget', $$insert into public.home_gifts(id,occasion_id,title,price_cents,link,for_year) values
 ('c2000000-0000-0000-0000-000000000001','c1000000-0000-0000-0000-000000000001','Zaino',4500,'https://negozio.example/zaino',null),
 ('c2000000-0000-0000-0000-000000000002','c1000000-0000-0000-0000-000000000001','Libro',1800,'',2026)$$);
select pg_temp.works('budget di 60 euro', $$insert into public.home_gift_budgets(occasion_id,budget_cents) values ('c1000000-0000-0000-0000-000000000001',6000)$$);
select pg_temp.works('compleanno del 29 febbraio, senza anno', $$insert into public.home_occasions(home_id,name,month,day) values ('10000000-0000-0000-0000-000000000001','Zia Ada',2,29)$$);
select pg_temp.works('ricorrenza personale', $$insert into public.home_occasions(id,kind,name,month,day) values ('c1000000-0000-0000-0000-000000000009','anniversary','Personale',6,1)$$);
select pg_temp.refused('31 aprile rifiutato', $$insert into public.home_occasions(home_id,name,month,day) values ('10000000-0000-0000-0000-000000000001','X',4,31)$$);
select pg_temp.refused('30 febbraio rifiutato', $$insert into public.home_occasions(home_id,name,month,day) values ('10000000-0000-0000-0000-000000000001','X',2,30)$$);
select pg_temp.refused('nome vuoto rifiutato', $$insert into public.home_occasions(home_id,name,month,day) values ('10000000-0000-0000-0000-000000000001','  ',4,3)$$);
select pg_temp.refused('festeggiato fuori dalla casa rifiutato', $$insert into public.home_occasions(home_id,name,month,day,about_user) values ('10000000-0000-0000-0000-000000000001','X',4,3,'00000000-0000-0000-0000-00000000000d')$$);
select pg_temp.refused('festeggiato nello spazio personale rifiutato', $$insert into public.home_occasions(name,month,day,about_user) values ('X',4,3,'00000000-0000-0000-0000-00000000000a')$$);
select pg_temp.refused('collegamento non web rifiutato', $$insert into public.home_gifts(occasion_id,title,link) values ('c1000000-0000-0000-0000-000000000001','X','javascript:alert(1)')$$);
select pg_temp.refused('prezzo negativo rifiutato', $$insert into public.home_gifts(occasion_id,title,price_cents) values ('c1000000-0000-0000-0000-000000000001','X',-1)$$);
select pg_temp.refused('due budget per la stessa ricorrenza rifiutati', $$insert into public.home_gift_budgets(occasion_id,budget_cents) values ('c1000000-0000-0000-0000-000000000001',100)$$);
select pg_temp.refused('spostare la ricorrenza in un altro spazio rifiutato', $$update public.home_occasions set home_id=null where name='Zia Ada'$$);

-- ===== B (editor) è il festeggiato: vede la data, non i regali =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'B vede il suo compleanno e quello della zia, non le voci personali di A', (select count(*) from public.home_occasions)=2;
insert into results select 'B non vede idee, regali e budget', (select count(*) from public.home_gifts)=0 and (select count(*) from public.home_gift_budgets)=0;
select pg_temp.refused('B non può togliere il collegamento con sé', $$update public.home_occasions set about_user=null where id='c1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('né passarlo a un altro', $$update public.home_occasions set about_user='00000000-0000-0000-0000-00000000000c' where id='c1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('B può correggere il nome', $$update public.home_occasions set name='Bruno Neri' where id='c1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('B non aggiunge idee al suo compleanno', $$insert into public.home_gifts(occasion_id,title) values ('c1000000-0000-0000-0000-000000000001','Moto')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_gifts set title='visto' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_gifts returning 1) insert into touched select count(*) from x;
with x as (update public.home_gift_budgets set budget_cents=1 returning 1) insert into touched select count(*) from x;
insert into results select 'B non cambia né cancella i regali', (select sum(n) from touched)=0;
select pg_temp.works('B aggiunge un''idea per la zia', $$insert into public.home_gifts(occasion_id,title) select id,'Foulard' from public.home_occasions where name='Zia Ada'$$);

-- ===== C (sola lettura) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'C vede le idee e i budget', (select count(*) from public.home_gifts)=3 and (select count(*) from public.home_gift_budgets)=1;
select pg_temp.refused('C non aggiunge idee', $$insert into public.home_gifts(occasion_id,title) values ('c1000000-0000-0000-0000-000000000001','X')$$);
select pg_temp.refused('C non aggiunge ricorrenze', $$insert into public.home_occasions(home_id,name,month,day) values ('10000000-0000-0000-0000-000000000001','X',1,1)$$);

-- ===== D (fuori dalla casa) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'D non vede niente', (select count(*) from public.home_occasions)=0 and (select count(*) from public.home_gifts)=0 and (select count(*) from public.home_gift_budgets)=0;

-- ===== Cestino: con i regali, nascosto al festeggiato =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('B elimina il suo compleanno', $$delete from public.home_occasions where id='c1000000-0000-0000-0000-000000000001'$$);
insert into results select 'B non trova i regali nel cestino', not exists(select 1 from public.home_recycle_bin where source_table='home_occasions');
insert into results select 'B vede nel registro solo il nome', (select summary from public.home_audit_log where source_table='home_occasions')='Bruno Neri' and not exists(select 1 from public.home_audit_log where summary in ('Zaino','Libro'));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into results select 'A la trova nel cestino con i regali', (select jsonb_array_length(snapshot->'gifts')=2 and jsonb_array_length(snapshot->'budgets')=1 from public.home_recycle_bin where source_table='home_occasions');
select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_occasions'));
insert into results select 'A la ripristina: regali, budget e festeggiato', (select about_user='00000000-0000-0000-0000-00000000000b' from public.home_occasions where id='c1000000-0000-0000-0000-000000000001')
 and (select count(*) from public.home_gifts where occasion_id='c1000000-0000-0000-0000-000000000001')=2 and (select budget_cents from public.home_gift_budgets)=6000;
select pg_temp.works('A la elimina di nuovo', $$delete from public.home_occasions where id='c1000000-0000-0000-0000-000000000001'$$);
reset role;
delete from public.home_members where user_id='00000000-0000-0000-0000-00000000000b' and home_id='10000000-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table='home_occasions' and restored_at is null));
insert into results select 'B è uscito dalla casa: torna senza il collegamento', (select about_user is null from public.home_occasions where id='c1000000-0000-0000-0000-000000000001');
insert into results select 'le altre voci del cestino si vedono come prima', (select count(*) from public.home_recycle_bin)>=1;

reset role;
-- Account cancellato: la ricorrenza resta, senza collegamento.
insert into public.home_members(home_id,user_id,email,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','editor');
update public.home_occasions set about_user='00000000-0000-0000-0000-00000000000b' where id='c1000000-0000-0000-0000-000000000001';
delete from auth.users where id='00000000-0000-0000-0000-00000000000b';
insert into results select 'account di B cancellato: il compleanno resta alla casa', (select about_user is null from public.home_occasions where id='c1000000-0000-0000-0000-000000000001') and not exists(select 1 from auth.users where id='00000000-0000-0000-0000-00000000000b');
select pg_temp.works('avviso di tipo occasion accettato', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','occasion','c1000000-0000-0000-0000-000000000001','2027-03-07','Compleanno','x')$$);
insert into results select 'funzioni interne non chiamabili, anonimi senza permessi', not has_function_privilege('authenticated','private.v85_occasion_guard()','execute')
 and not has_function_privilege('authenticated','private.v83_to_bin()','execute') and not has_table_privilege('anon','public.home_gifts','select') and not has_table_privilege('anon','public.home_occasions','select');
-- Limiti.
insert into public.home_occasions(user_id,home_id,name,month,day) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','R'||g,1,1 from generate_series(1,198) g;
select pg_temp.refused('la ricorrenza 201 rifiutata', $$insert into public.home_occasions(user_id,home_id,name,month,day) values ('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Troppe',1,1)$$);
insert into public.home_gifts(occasion_id,title) select 'c1000000-0000-0000-0000-000000000001','G'||g from generate_series(1,98) g;
select pg_temp.refused('il regalo 101 rifiutato', $$insert into public.home_gifts(occasion_id,title) values ('c1000000-0000-0000-0000-000000000001','Troppi')$$);
delete from public.homes where id='10000000-0000-0000-0000-000000000001';
insert into results select 'casa cancellata: ricorrenze e regali via, niente nel cestino', (select count(*) from public.home_occasions where home_id is not null)=0 and (select count(*) from public.home_gifts)=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
