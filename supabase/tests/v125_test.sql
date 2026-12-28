-- Prova locale di migrate_v125_altro_genitore.sql.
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
create temp table codes(name text, code text, id uuid);
grant all on codes to authenticated, service_role;
grant all on results to service_role;
create or replace function pg_temp.h(n text) returns text language sql as $$ select encode(extensions.digest(code,'sha256'),'hex') from codes where name=n $$;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_custody(id,home_id,children,home_a,home_b,starts_on,nights,here,notes) values (:C,:H,'Luca','Mamma','Papà','2026-12-28',array['a','b'],'a','nota nostra');
insert into public.home_custody_requests(id,custody_id,asked_by,from_on,to_on,place,back_from,back_to,message) values ('b5100000-0000-0000-0000-000000000001',:C,'a',current_date+10,current_date+11,'b',current_date+20,current_date+20,'di turno');
insert into public.home_custody_log(custody_id,author,on_date,kind,body,shared) values (:C,'a',current_date,'health','Febbre',true),(:C,'a',current_date,'other','segreta',false);
insert into public.home_custody_costs(id,custody_id,title,amount_cents,on_date,paid_by,planned,agreed,asked_on) values ('b5200000-0000-0000-0000-000000000001',:C,'Nuoto',30000,current_date,'a',true,'asked',current_date);
insert into codes select 'tutto', x->>'token', (x->>'id')::uuid from (select public.v125_custody_link(:C,'Papà',true,true,true,365) x) q;
insert into codes select 'guarda', x->>'token', (x->>'id')::uuid from (select public.v125_custody_link(:C,'Nonna',false,false,false,30) x) q;
insert into results select 'due link, il codice non resta', (select count(*)=2 from public.home_custody_links) and (select length(code)=64 from codes where name='tutto');
select pg_temp.refused('l''impronta non si legge', $$select token_hash from public.home_custody_links$$);
select pg_temp.refused('un link non si scrive a mano', $$insert into public.home_custody_links(custody_id,created_by,token_hash,expires_at) values ('ad000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a',repeat('a',64),now())$$);
select pg_temp.refused('né si allunga', $$update public.home_custody_links set expires_at=now()+interval '9 years'$$);
select pg_temp.refused('più di 400 giorni no', $$select public.v125_custody_link('ad000000-0000-0000-0000-000000000001','x',true,true,true,401)$$);
select pg_temp.refused('dall''app non si apre', $$select public.v125_custody_open(repeat('a',64))$$);
select pg_temp.refused('né si scrive con il link', $$select public.v125_custody_write(repeat('a',64),'log','{}')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge non vede i link', (select count(*)=0 from public.home_custody_links);
select pg_temp.refused('né ne crea', $$select public.v125_custody_link('ad000000-0000-0000-0000-000000000001')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.refused('fuori dalla casa nemmeno', $$select public.v125_custody_link('ad000000-0000-0000-0000-000000000001')$$);
reset role; set role service_role;
insert into results select 'chi apre vede il calendario dalla sua parte', (select o->'plan'->>'here'='b' and o->'plan'->>'children'='Luca' and jsonb_array_length(o->'log')=1 and jsonb_array_length(o->'costs')=1 and jsonb_array_length(o->'requests')=1 from (select public.v125_custody_open(pg_temp.h('tutto')) o) q);
insert into results select 'le cose nostre non escono', (select o::text not like '%segreta%' and o::text not like '%nota nostra%' and o::text not like '%created_by%' and o::text not like '%user_id%' from (select public.v125_custody_open(pg_temp.h('tutto')) o) q);
insert into results select 'chi guarda soltanto: niente soldi né quaderno', (select jsonb_array_length(o->'log')=0 and jsonb_array_length(o->'costs')=0 and o->>'can_write'='false' from (select public.v125_custody_open(pg_temp.h('guarda')) o) q);
insert into results select 'un codice sbagliato: niente', public.v125_custody_open(repeat('0',64)) is null;
insert into results select 'risponde sì: le notti cambiano, solo quelle della proposta', public.v125_custody_write(pg_temp.h('tutto'),'answer',jsonb_build_object('id','b5100000-0000-0000-0000-000000000001','yes',true,'text','ok','nights',jsonb_build_array(jsonb_build_object('on_date',current_date+10,'place','b'),jsonb_build_object('on_date',current_date+20,'place','a'),jsonb_build_object('on_date',current_date+30,'place','b'),jsonb_build_object('on_date',current_date+11,'place','a')))) is not null;
insert into results select 'due notti, con la nota', (select count(*)=2 and bool_and(note='di turno') from public.home_custody_days) and (select state='yes' and answer='ok' and by_link and answered_on is not null from public.home_custody_requests);
select pg_temp.refused('due volte no', $$select public.v125_custody_write(pg_temp.h('tutto'),'answer','{"id":"b5100000-0000-0000-0000-000000000001","yes":true}')$$);
insert into results select 'risponde su una spesa', public.v125_custody_write(pg_temp.h('tutto'),'answer_cost','{"id":"b5200000-0000-0000-0000-000000000001","yes":false,"text":"troppo"}') is not null;
insert into results select 'il no resta scritto', (select agreed='no' and answer='troppo' and by_link and answered_on is not null from public.home_custody_costs);
insert into results select 'propone un cambio, segna una spesa, scrive una nota', public.v125_custody_write(pg_temp.h('tutto'),'ask',jsonb_build_object('from_on',current_date+40,'to_on',current_date+40,'place','a','message','gita')) is not null
 and public.v125_custody_write(pg_temp.h('tutto'),'cost',jsonb_build_object('title','Scarpe','kind','clothes','amount_cents',4500,'on_date',current_date,'planned',false)) is not null and public.v125_custody_write(pg_temp.h('tutto'),'log',jsonb_build_object('on_date',current_date,'kind','school','body','Compiti fatti')) is not null;
insert into results select 'dalla sua parte', (select asked_by='b' and state='open' and created_by is null from public.home_custody_requests where message='gita') and (select paid_by='b' and sent_on is not null and not planned from public.home_custody_costs where title='Scarpe') and (select author='b' and shared from public.home_custody_log where kind='school');
insert into results select 'ritira la sua', public.v125_custody_write(pg_temp.h('tutto'),'withdraw',(select jsonb_build_object('id',id) from public.home_custody_requests where message='gita')) is not null;
insert into results select 'ritirata', (select state='gone' from public.home_custody_requests where message='gita');
select pg_temp.refused('una cosa che non c''è', $$select public.v125_custody_write(pg_temp.h('tutto'),'delete','{}')$$);
select pg_temp.refused('chi guarda soltanto non scrive', $$select public.v125_custody_write(pg_temp.h('guarda'),'log','{"body":"x"}')$$);
update public.home_custody_links set writes=60, writes_on=(now() at time zone 'Europe/Rome')::date where id=(select id from codes where name='tutto');
select pg_temp.refused('al massimo 60 scritture al giorno', $$select public.v125_custody_write(pg_temp.h('tutto'),'log',jsonb_build_object('on_date',current_date,'kind','school','body','x'))$$);
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.v125_custody_link_revoke((select id from codes where name='guarda'));
insert into results select 'l''editor revoca', (select revoked_at is not null from public.home_custody_links where id=(select id from codes where name='guarda'));
select pg_temp.refused('una volta sola', $$select public.v125_custody_link_revoke((select id from codes where name='guarda'))$$);
reset role;
insert into results select 'revocato non si apre', public.v125_custody_open(pg_temp.h('guarda')) is null;
update public.home_members set role='viewer' where home_id=:H and user_id='00000000-0000-0000-0000-00000000000a';
insert into results select 'chi l''ha creato non può più scrivere: il link si ferma', public.v125_custody_open(pg_temp.h('tutto')) is null;
update public.home_members set role='owner' where home_id=:H and user_id='00000000-0000-0000-0000-00000000000a';
update public.home_custody_links set expires_at=now()-interval '1 minute' where id=(select id from codes where name='tutto');
insert into results select 'scaduto non si apre', public.v125_custody_open(pg_temp.h('tutto')) is null;
delete from public.home_custody where id=:C;
insert into results select 'eliminato il calendario, anche i link', (select count(*)=0 from public.home_custody_links);
select test, case when ok then 'ok' else 'NO' end from results;
