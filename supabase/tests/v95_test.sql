-- Prova locale di migrate_v95_tessere_buoni.sql.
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
\set G '''91000000-0000-0000-0000-000000000001'''
\set L '''91000000-0000-0000-0000-000000000002'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.home_cards(id,home_id,kind,title,code,code_format,amount_cents,expires_on) values (:G,:H,'gift','Libreria','2000000000008','ean13',5000,'2027-03-01');
insert into public.home_cards(id,home_id,kind,title,code,code_format,holder) values (:L,:H,'loyalty','Supermercato','A123','code128','Anna');
insert into results select 'una tessera e una carta regalo', (select count(*)=2 from public.home_cards);
select pg_temp.works('un buono senza codice', $$insert into public.home_cards(home_id,kind,title,expires_on) values ('10000000-0000-0000-0000-000000000001','voucher','Sconto 10%','2027-01-31')$$);
select pg_temp.refused('carta regalo senza valore', $$insert into public.home_cards(home_id,kind,title) values ('10000000-0000-0000-0000-000000000001','gift','X1')$$);
select pg_temp.refused('tessera con un valore', $$insert into public.home_cards(home_id,kind,title,amount_cents) values ('10000000-0000-0000-0000-000000000001','loyalty','X1',100)$$);
select pg_temp.refused('codice senza tipo', $$insert into public.home_cards(home_id,kind,title,code) values ('10000000-0000-0000-0000-000000000001','loyalty','X1','123')$$);
select pg_temp.refused('tipo senza codice', $$insert into public.home_cards(home_id,kind,title,code_format) values ('10000000-0000-0000-0000-000000000001','loyalty','X1','qr')$$);
insert into public.home_card_uses(id,card_id,amount_cents,on_date,note) values ('92000000-0000-0000-0000-000000000001',:G,3000,'2026-12-20','Due libri');
select pg_temp.refused('non si spende più del saldo', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000001',2001,'2026-12-21')$$);
select pg_temp.works('fino all''ultimo centesimo sì', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000001',2000,'2026-12-21')$$);
select pg_temp.refused('una tessera non ha un saldo', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000002',100,'2026-12-21')$$);
select pg_temp.refused('il valore non scende sotto lo speso', $$update public.home_cards set amount_cents=4999 where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('né diventa una tessera', $$update public.home_cards set kind='loyalty', amount_cents=null where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('ma si ricarica', $$update public.home_cards set amount_cents=8000 where id='91000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('un uso non si corregge', $$update public.home_card_uses set amount_cents=1$$);

-- ===== Accessi =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('l''editor usa la carta', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000001',500,'2026-12-22')$$);
select pg_temp.refused('ma non firma per un altro', $$insert into public.home_card_uses(card_id,created_by,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a',500,'2026-12-22')$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge vede codici e saldo', (select count(*)=3 from public.home_cards) and (select count(*)=3 from public.home_card_uses);
select pg_temp.refused('ma non la usa', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('91000000-0000-0000-0000-000000000001',1,'2026-12-22')$$);
with x as (delete from public.home_cards returning 1) insert into results select 'né la elimina', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'fuori dalla casa niente', (select count(*) from public.home_cards)+(select count(*) from public.home_card_uses)=0;
select pg_temp.works('ognuno ha le sue tessere personali', $$insert into public.home_cards(kind,title) values ('loyalty','Palestra')$$);
reset role; set role anon;
select pg_temp.refused('senza accesso niente', $$select count(*) from public.home_cards$$);
reset role; set role authenticated;

-- ===== «Annulla» =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_card_uses where id='92000000-0000-0000-0000-000000000001';
select pg_temp.works('«Annulla» su un uso', $$select pg_temp.undo('home_card_uses','92000000-0000-0000-0000-000000000001')$$);
delete from public.home_cards where id=:G;
insert into results select 'eliminata la carta, anche i suoi usi', (select count(*)=0 from public.home_card_uses);
select pg_temp.works('«Annulla» sulla carta', $$select pg_temp.undo('home_cards','91000000-0000-0000-0000-000000000001')$$);
insert into results select 'torna con il saldo di prima', (select c.amount_cents-(select sum(u.amount_cents) from public.home_card_uses u where u.card_id=c.id)=2500 from public.home_cards c where c.id=:G);
insert into results select 'le regole di prima ci sono ancora', (select count(*)=1 from public.home_recycle_bin where source_table='home_cards');
reset role;
insert into results select 'e valgono per eventi e bacheca', private.v88_bin_config('home_notes') is not null and private.v88_bin_config('home_events') is not null and private.v88_bin_config('home_guides') is not null;
select pg_temp.works('avviso di un buono', $$insert into public.user_alerts(user_id,kind,reference_id,event_date,title,body) values ('00000000-0000-0000-0000-00000000000a','voucher',gen_random_uuid(),'2026-12-25','x','x')$$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*) from public.home_cards where home_id is not null)+(select count(*) from public.home_card_uses)=0;
select test, case when ok then 'ok' else 'NO' end from results;
