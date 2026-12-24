-- Prova locale di migrate_v82_menu_settimana.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it'),
 ('00000000-0000-0000-0000-00000000000c','c@x.it'),('00000000-0000-0000-0000-00000000000d','d@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','viewer'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','c@x.it','editor')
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

-- ===== A (proprietaria) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('cena con gli ingredienti', $$insert into public.home_meals(id,home_id,on_date,slot,title,ingredients) values
 ('a1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','2026-12-28','dinner','Pasta al pomodoro',
  '[{"name":"Pasta","qty":"500 g"},{"name":"Passata di pomodoro"},{"name":"Basilico","qty":"1 mazzo"}]')$$);
select pg_temp.works('due piatti a pranzo lo stesso giorno', $$insert into public.home_meals(home_id,on_date,slot,title) values
 ('10000000-0000-0000-0000-000000000001','2026-12-28','lunch','Minestrone'),('10000000-0000-0000-0000-000000000001','2026-12-28','lunch','Frittata')$$);
select pg_temp.refused('momento sconosciuto rifiutato', $$insert into public.home_meals(home_id,on_date,slot,title) values ('10000000-0000-0000-0000-000000000001','2026-12-28','brunch','Uova')$$);
select pg_temp.refused('piatto senza nome rifiutato', $$insert into public.home_meals(home_id,on_date,title) values ('10000000-0000-0000-0000-000000000001','2026-12-28',' ')$$);
select pg_temp.refused('ingrediente senza nome rifiutato', $$insert into public.home_meals(home_id,on_date,title,ingredients) values ('10000000-0000-0000-0000-000000000001','2026-12-29','Riso','[{"name":""}]')$$);
select pg_temp.refused('ingrediente con un campo in più rifiutato', $$insert into public.home_meals(home_id,on_date,title,ingredients) values ('10000000-0000-0000-0000-000000000001','2026-12-29','Riso','[{"name":"Riso","price":3}]')$$);
select pg_temp.refused('quantità non testo rifiutata', $$insert into public.home_meals(home_id,on_date,title,ingredients) values ('10000000-0000-0000-0000-000000000001','2026-12-29','Riso','[{"name":"Riso","qty":500}]')$$);
select pg_temp.refused('ingredienti non in un elenco rifiutati', $$insert into public.home_meals(home_id,on_date,title,ingredients) values ('10000000-0000-0000-0000-000000000001','2026-12-29','Riso','{"name":"Riso"}')$$);
select pg_temp.refused('41 ingredienti rifiutati', $$insert into public.home_meals(home_id,on_date,title,ingredients) select '10000000-0000-0000-0000-000000000001','2026-12-29','Troppi',
 jsonb_agg(jsonb_build_object('name','I' || g)) from generate_series(1,41) g$$);
select pg_temp.refused('cambiare un ingrediente in uno non valido rifiutato', $$update public.home_meals set ingredients='[{"name":"x","qty":"1234567890123456789012345678901"}]' where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('spostare il pasto nello spazio personale rifiutato', $$update public.home_meals set home_id=null where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('spostare la cena a martedì', $$update public.home_meals set on_date='2026-12-29' where id='a1000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('pasto personale', $$insert into public.home_meals(on_date,slot,title) values ('2026-12-28','breakfast','Yogurt e frutta')$$);

-- ===== B (sola lettura) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'lettore vede i pasti della casa, non quelli personali di A',
 (select count(*) from public.home_meals where home_id='10000000-0000-0000-0000-000000000001')=3 and (select count(*) from public.home_meals where home_id is null)=0;
select pg_temp.refused('lettore non aggiunge pasti', $$insert into public.home_meals(home_id,on_date,title) values ('10000000-0000-0000-0000-000000000001','2026-12-30','Pizza')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_meals set title='Altro' where home_id='10000000-0000-0000-0000-000000000001' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_meals returning 1) insert into touched select count(*) from x;
insert into results select 'lettore non cambia né cancella', (select sum(n) from touched)=0;

-- ===== C (editor) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('editor aggiunge la pizza del sabato', $$insert into public.home_meals(home_id,on_date,slot,title,ingredients) values ('10000000-0000-0000-0000-000000000001','2027-01-02','dinner','Pizza','[{"name":"Mozzarella","qty":"2"}]')$$);

-- ===== D (estranea) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'estranea non vede niente', (select count(*) from public.home_meals)=0;
select pg_temp.refused('estranea non scrive nella casa', $$insert into public.home_meals(home_id,on_date,title) values ('10000000-0000-0000-0000-000000000001','2026-12-30','Intrusa')$$);

-- Limite: 3000 pasti personali di D.
select pg_temp.works('3000 pasti personali', $$insert into public.home_meals(on_date,title) select date '2020-01-01' + g,'Piatto ' || g from generate_series(1,3000) g$$);
select pg_temp.refused('il 3001° pasto rifiutato', $$insert into public.home_meals(on_date,title) values ('2027-01-01','Troppi')$$);

reset role;
insert into results select 'anonimi senza permessi; funzioni interne non eseguibili',
 not has_table_privilege('anon','public.home_meals','select')
 and not has_function_privilege('authenticated','private.v82_meal_guard()','execute');
delete from public.homes where id='10000000-0000-0000-0000-000000000001';
insert into results select 'casa cancellata: pasti via', (select count(*) from public.home_meals where home_id is not null)=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
