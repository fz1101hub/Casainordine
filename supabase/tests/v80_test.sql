-- Prova locale di migrate_v80_turni_faccende.sql.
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
select pg_temp.works('lavastoviglie a turno: Anna, Carlo e Luca (senza account)', $$insert into public.home_chores(id,home_id,title,every_days,next_on,people) values
 ('81000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Svuotare la lavastoviglie',1,'2026-12-24',
  '[{"name":"Anna","user_id":"00000000-0000-0000-0000-00000000000a"},{"name":"Carlo","user_id":"00000000-0000-0000-0000-00000000000c"},{"name":"Luca"}]')$$);
select pg_temp.refused('estranea nel turno della casa rifiutata', $$insert into public.home_chores(home_id,title,next_on,people) values
 ('10000000-0000-0000-0000-000000000001','Bagno','2026-12-24','[{"name":"Dora","user_id":"00000000-0000-0000-0000-00000000000d"}]')$$);
select pg_temp.refused('due persone con lo stesso nome rifiutate', $$insert into public.home_chores(home_id,title,next_on,people) values
 ('10000000-0000-0000-0000-000000000001','Bagno','2026-12-24','[{"name":"Luca"},{"name":"luca"}]')$$);
select pg_temp.refused('persona senza nome rifiutata', $$insert into public.home_chores(home_id,title,next_on,people) values
 ('10000000-0000-0000-0000-000000000001','Bagno','2026-12-24','[{"name":"  "}]')$$);
select pg_temp.refused('campo in più nella persona rifiutato', $$insert into public.home_chores(home_id,title,next_on,people) values
 ('10000000-0000-0000-0000-000000000001','Bagno','2026-12-24','[{"name":"Luca","email":"luca@x.it"}]')$$);
select pg_temp.refused('nessuna persona rifiutata', $$insert into public.home_chores(home_id,title,next_on,people) values ('10000000-0000-0000-0000-000000000001','Bagno','2026-12-24','[]')$$);
select pg_temp.refused('13 persone rifiutate', $$insert into public.home_chores(home_id,title,next_on,people) select '10000000-0000-0000-0000-000000000001','Bagno','2026-12-24',
 jsonb_agg(jsonb_build_object('name','P' || g)) from generate_series(1,13) g$$);
select pg_temp.refused('turno fuori dall''elenco rifiutato', $$update public.home_chores set turn=3 where id='81000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('ogni 91 giorni rifiutato', $$update public.home_chores set every_days=91 where id='81000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('spostare la faccenda nello spazio personale rifiutato', $$update public.home_chores set home_id=null where id='81000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('faccenda personale con un bambino senza account', $$insert into public.home_chores(id,title,next_on,people) values
 ('81000000-0000-0000-0000-000000000002','Riordinare la camera','2026-12-26','[{"name":"Io","user_id":"00000000-0000-0000-0000-00000000000a"},{"name":"Giulia"}]')$$);
select pg_temp.refused('nello spazio personale nessun altro account', $$update public.home_chores set people='[{"name":"Carlo","user_id":"00000000-0000-0000-0000-00000000000c"}]' where id='81000000-0000-0000-0000-000000000002'$$);
-- Fatta: registro, turno e data.
create temp table done(r jsonb); grant all on done to authenticated;
insert into done select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-24');
insert into results select 'fatta da Anna: registro con il suo nome, tocca a Carlo, domani',
 (select r->>'turn' from done)='1' and (select r->>'next_on' from done)='2026-12-25'
 and (select turn from public.home_chores where id='81000000-0000-0000-0000-000000000001')=1
 and (select next_on from public.home_chores where id='81000000-0000-0000-0000-000000000001')='2026-12-25'
 and exists(select 1 from public.home_chore_log where chore_id='81000000-0000-0000-0000-000000000001' and done_by_name='Anna' and done_by_user='00000000-0000-0000-0000-00000000000a' and done_on='2026-12-24');
insert into done select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-28');
insert into results select 'fatta in ritardo da Carlo: si riparte da oggi, tocca a Luca',
 (select turn from public.home_chores where id='81000000-0000-0000-0000-000000000001')=2
 and (select next_on from public.home_chores where id='81000000-0000-0000-0000-000000000001')='2026-12-29';
insert into done select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-28');
insert into results select 'fatta in anticipo da Luca (senza account): data dalla prevista, di nuovo Anna',
 (select turn from public.home_chores where id='81000000-0000-0000-0000-000000000001')=0
 and (select next_on from public.home_chores where id='81000000-0000-0000-0000-000000000001')='2026-12-30'
 and exists(select 1 from public.home_chore_log where done_by_name='Luca' and done_by_user is null);
select pg_temp.refused('senza giorno rifiutato', $$select public.v80_chore_done('81000000-0000-0000-0000-000000000001',null)$$);
select pg_temp.refused('registro di una faccenda di altri rifiutato', $$insert into public.home_chore_log(chore_id,done_on,done_by_name,created_by) values
 ('81000000-0000-0000-0000-000000000001','2026-12-28','Anna','00000000-0000-0000-0000-00000000000c')$$);
-- Limite: 50 faccende personali (una c'è già).
select pg_temp.works('altre 49 faccende personali', $$insert into public.home_chores(title,next_on,people) select 'Faccenda ' || g,'2026-12-24','[{"name":"Io"}]' from generate_series(1,49) g$$);
select pg_temp.refused('la 51ª faccenda rifiutata', $$insert into public.home_chores(title,next_on,people) values ('Troppe','2026-12-24','[{"name":"Io"}]')$$);

-- ===== B (sola lettura) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'lettore vede la faccenda della casa e il registro, non quelle personali di A',
 (select count(*) from public.home_chores where home_id='10000000-0000-0000-0000-000000000001')=1
 and (select count(*) from public.home_chore_log)=3 and (select count(*) from public.home_chores where home_id is null)=0;
select pg_temp.refused('lettore non segna fatta', $$select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-30')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_chores set turn=1 where id='81000000-0000-0000-0000-000000000001' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_chore_log returning 1) insert into touched select count(*) from x;
insert into results select 'lettore non cambia il turno né cancella il registro', (select sum(n) from touched)=0;

-- ===== C (editor) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('editor scambia il turno (nuovo ordine)', $$update public.home_chores set people='[{"name":"Carlo","user_id":"00000000-0000-0000-0000-00000000000c"},{"name":"Anna","user_id":"00000000-0000-0000-0000-00000000000a"},{"name":"Luca"}]' where id='81000000-0000-0000-0000-000000000001'$$);
insert into done select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-30');
insert into results select 'editor segna fatta: tocca ad Anna',
 (select turn from public.home_chores where id='81000000-0000-0000-0000-000000000001')=1
 and exists(select 1 from public.home_chore_log where done_by_name='Carlo' and created_by='00000000-0000-0000-0000-00000000000c');
select pg_temp.works('editor annulla l''ultima volta (registro cancellato)', $$delete from public.home_chore_log where id=(select (r->>'log_id')::uuid from done order by r->>'next_on' desc limit 1)$$);

-- ===== D (estranea) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'estranea non vede niente',
 (select count(*) from public.home_chores)=0 and (select count(*) from public.home_chore_log)=0;
select pg_temp.refused('estranea non segna fatta', $$select public.v80_chore_done('81000000-0000-0000-0000-000000000001','2026-12-30')$$);

reset role;
insert into results select 'avvisi di tipo «chore» accettati; notifiche accese di solito',
 exists(select 1 from pg_constraint where conname='user_alerts_kind_check' and pg_get_constraintdef(oid) like '%chore%')
 and (select column_default from information_schema.columns where table_name='user_alert_preferences' and column_name='push_chores')='true';
insert into results select 'anonimi senza permessi; funzioni interne non eseguibili',
 not has_table_privilege('anon','public.home_chores','select') and not has_table_privilege('anon','public.home_chore_log','select')
 and not has_function_privilege('anon','public.v80_chore_done(uuid,date,date)','execute')
 and not has_function_privilege('authenticated','private.v80_people_guard()','execute')
 and not has_function_privilege('authenticated','private.v80_limit()','execute');
delete from public.home_chores where id='81000000-0000-0000-0000-000000000001';
insert into results select 'faccenda cancellata con il suo registro',
 (select count(*) from public.home_chore_log where chore_id='81000000-0000-0000-0000-000000000001')=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
