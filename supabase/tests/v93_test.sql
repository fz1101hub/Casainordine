-- Prova locale di migrate_v93_guida_ospiti.sql.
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
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
-- «Annulla»: la voce del cestino di questa riga, ripristinata.
create or replace function pg_temp.undo(tab text, rid uuid) returns uuid language sql as $$
 select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null))$$;


create temp table made(j jsonb, who text); grant all on made to authenticated, service_role;
create or replace function pg_temp.opened(w text) returns jsonb language sql as $$ select public.v93_guide_open(encode(extensions.digest((select j->>'token' from made where who=w),'sha256'),'hex')) $$;
\set G '''71000000-0000-0000-0000-000000000001'''
\set H '''10000000-0000-0000-0000-000000000001'''

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_guides(id,home_id,name,welcome,wifi_name,wifi_password) values (:G,:H,'Casa al mare','Benvenuti!','CasaRossi','estate2026!');
insert into public.home_guide_items(id,guide_id,kind,title,body,phone,sitter_only,position) values
 ('72000000-0000-0000-0000-000000000001',:G,'info','Riscaldamento','Il termostato è in corridoio.','',false,2),
 ('72000000-0000-0000-0000-000000000002',:G,'info','Allarme','Si spegne dal pannello.','',true,1),
 ('72000000-0000-0000-0000-000000000003',:G,'phone','Idraulico','','011 123456',false,3);
insert into results select 'guida con istruzioni e numeri', (select count(*)=3 from public.home_guide_items);
select pg_temp.refused('rete aperta con una password', $$insert into public.home_guides(home_id,name,wifi_security,wifi_password) values ('10000000-0000-0000-0000-000000000001','X','nopass','ciao')$$);
select pg_temp.refused('nome della rete più lungo di 32 byte', $$insert into public.home_guides(home_id,name,wifi_name) values ('10000000-0000-0000-0000-000000000001','X',repeat('è',17))$$);
select pg_temp.refused('un numero senza telefono', $$insert into public.home_guide_items(guide_id,kind,title) values ('71000000-0000-0000-0000-000000000001','phone','Idraulico')$$);
select pg_temp.refused('un''istruzione vuota', $$insert into public.home_guide_items(guide_id,kind,title) values ('71000000-0000-0000-0000-000000000001','info','Gas')$$);

-- ===== Link =====
insert into made select public.v93_guide_link(:G,' Zia Pina ',false,7),'ospite';
insert into made select public.v93_guide_link(:G,'Vicina',true,30),'vicina';
insert into results select 'il codice esce una volta sola, 64 caratteri', (select j->>'token' ~ '^[0-9a-f]{64}$' and j->>'label'='Zia Pina' from made where who='ospite') and (select count(*)=2 from (select id,guide_id,created_by,label,sitter,expires_at,revoked_at,created_at from public.home_guide_links) x);
select pg_temp.refused('l''impronta del codice non si legge', $$select token_hash from public.home_guide_links$$);
select pg_temp.refused('nemmeno chiedendo tutto', $$select * from public.home_guide_links$$);
select pg_temp.refused('un link non si scrive a mano', $$insert into public.home_guide_links(guide_id,created_by,token_hash,expires_at) values ('71000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a',repeat('a',64),'2099-01-01')$$);
select pg_temp.refused('né si allunga', $$update public.home_guide_links set expires_at='2099-01-01'$$);
select pg_temp.refused('un link di un anno', $$select public.v93_guide_link('71000000-0000-0000-0000-000000000001','',false,365)$$);
select pg_temp.refused('dal browser il link non si apre', $$select public.v93_guide_open(repeat('a',64))$$);
reset role; set role anon;
select pg_temp.refused('senza accesso nemmeno', $$select public.v93_guide_open(repeat('a',64))$$);
select pg_temp.refused('né si legge la guida', $$select count(*) from public.home_guides$$);
reset role; set role service_role;
insert into results select 'l''ospite vede Wi-Fi e istruzioni, non quelle per chi bada alla casa', (select o->>'wifi_password'='estate2026!' and jsonb_array_length(o->'items')=2 and o->'items'->0->>'title'='Riscaldamento' and not (o::text like '%Allarme%') from pg_temp.opened('ospite') o);
insert into results select 'chi bada alla casa vede tutto, in ordine', (select jsonb_array_length(o->'items')=3 and o->'items'->0->>'title'='Allarme' and (o->>'sitter')::boolean from pg_temp.opened('vicina') o);
insert into results select 'niente altro: né case né persone', (select array_agg(k order by k)=array['address','expires_at','items','name','sitter','welcome','wifi_hidden','wifi_name','wifi_password','wifi_security'] from pg_temp.opened('ospite') o, jsonb_object_keys(o) k);
insert into results select 'un codice qualsiasi non apre niente', public.v93_guide_open(repeat('a',64)) is null and public.v93_guide_open(null) is null;

-- ===== Accessi =====
reset role; set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede la guida ma non i link', (select count(*)=1 from public.home_guides) and (select count(*)=3 from public.home_guide_items) and (select count(id)=0 from public.home_guide_links);
select pg_temp.refused('chi legge non crea link', $$select public.v93_guide_link('71000000-0000-0000-0000-000000000001')$$);
select pg_temp.refused('né li revoca', $$select public.v93_guide_link_revoke((select (j->>'id')::uuid from made where who='ospite'))$$);
with x as (update public.home_guides set wifi_password='altra1234' returning 1) insert into results select 'né cambia il Wi-Fi', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_guides)+(select count(*) from public.home_guide_items)+(select count(id) from public.home_guide_links)=0;
select pg_temp.refused('né link', $$select public.v93_guide_link('71000000-0000-0000-0000-000000000001')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into made select public.v93_guide_link(:G,'Di Bruno',false,1),'bruno';
select pg_temp.works('l''editor revoca', $$select public.v93_guide_link_revoke((select (j->>'id')::uuid from made where who='ospite'))$$);
select pg_temp.refused('una volta sola', $$select public.v93_guide_link_revoke((select (j->>'id')::uuid from made where who='ospite'))$$);
reset role; set role service_role;
insert into results select 'revocato: non si apre più; quello di Bruno sì', pg_temp.opened('ospite') is null and pg_temp.opened('bruno') is not null;
reset role;
update public.home_members set role='viewer' where user_id='00000000-0000-0000-0000-00000000000b';
insert into results select 'Bruno non può più scrivere: il suo link si ferma', pg_temp.opened('bruno') is null;
update public.home_guide_links set expires_at=now()-interval '1 second' where label='Vicina';
insert into results select 'scaduto: non si apre più', pg_temp.opened('vicina') is null;
update public.home_guide_links set expires_at=now()-interval '31 days', created_at=now()-interval '60 days' where label='Vicina';
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into made select public.v93_guide_link(:G,'Nuovo',true,3),'nuovo';
insert into results select 'i link scaduti da più di un mese si tolgono da soli', (select count(id)=0 from public.home_guide_links where label='Vicina');

-- ===== «Annulla» =====
delete from public.home_guide_items where id='72000000-0000-0000-0000-000000000003';
select pg_temp.works('«Annulla» su un numero', $$select pg_temp.undo('home_guide_items','72000000-0000-0000-0000-000000000003')$$);
delete from public.home_guides where id=:G;
select pg_temp.works('«Annulla» sulla guida', $$select pg_temp.undo('home_guides','71000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con Wi-Fi e voci, non con i link', (select wifi_password='estate2026!' from public.home_guides where id=:G) and (select count(*)=3 from public.home_guide_items) and (select count(id)=0 from public.home_guide_links);
reset role;
insert into results select 'il link di prima non apre la guida ripristinata', pg_temp.opened('nuovo') is null;

-- ===== Limiti e cancellazioni =====
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.works('dieci guide personali', $$insert into public.home_guides(name) select 'Guida '||n from generate_series(1,10) n$$);
select pg_temp.refused('l''undicesima no', $$insert into public.home_guides(name) values ('Undici')$$);
insert into made select public.v93_guide_link((select id from public.home_guides limit 1),'',false,1),'personale';
reset role;
insert into results select 'il link di una guida personale si apre', pg_temp.opened('personale') is not null;
select pg_temp.works('si elimina l''account', $$delete from auth.users where id='00000000-0000-0000-0000-00000000000d'$$);
insert into results select 'con lui guide e link', pg_temp.opened('personale') is null and (select count(*)=1 from public.home_guides);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*) from public.home_guides)+(select count(*) from public.home_guide_items)+(select count(*) from public.home_guide_links)=0;
select test, case when ok then 'ok' else 'NO' end from results;
