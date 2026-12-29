-- Prova locale di migrate_v130_foglietti.sql.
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


\set H '''10000000-0000-0000-0000-000000000001'''
\set N '''82000000-0000-0000-0000-000000000001'''
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('foglietto su un giorno', format($$insert into public.home_notes(id,user_id,home_id,author,body,about,about_on,until_on) values (%L,'00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','Portare la torta','day','2027-01-14','2027-01-14')$$, :N, :H));
select pg_temp.works('foglietto su una bolletta', format($$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_label) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','La pago io','bill','20000000-0000-0000-0000-000000000001','Luce')$$, :H));
select pg_temp.works('foglietto sulla spesa', format($$insert into public.home_notes(user_id,home_id,author,body,about) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','Quello senza lattosio','shopping')$$, :H));
select pg_temp.works('messaggio di sempre, attaccato a niente', format($$insert into public.home_notes(user_id,home_id,author,body) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','Ciao a tutti')$$, :H));
select pg_temp.refused('un giorno senza la data', format($$insert into public.home_notes(user_id,home_id,author,body,about) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','x','day')$$, :H));
select pg_temp.refused('una bolletta senza quale', format($$insert into public.home_notes(user_id,home_id,author,body,about) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','x','bill')$$, :H));
select pg_temp.refused('attaccato a una cosa che non esiste', format($$insert into public.home_notes(user_id,home_id,author,body,about) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','x','luna')$$, :H));
select pg_temp.refused('un titolo senza la cosa', format($$insert into public.home_notes(user_id,home_id,author,body,about_label) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','x','Luce')$$, :H));
select pg_temp.refused('un titolo troppo lungo', format($$insert into public.home_notes(user_id,home_id,author,body,about,about_label) values ('00000000-0000-0000-0000-00000000000b',%L,'00000000-0000-0000-0000-00000000000b','x','shopping',repeat('a',121))$$, :H));
select pg_temp.refused('spostarlo su un altro giorno', format($$update public.home_notes set about_on='2027-01-20' where id=%L$$, :N));

-- Il cuore: ognuno il suo, anche chi legge soltanto; chi non è della casa niente.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('chi legge soltanto mette il cuore', format($$insert into public.home_note_reads(note_id,user_id,heart) values (%L,'00000000-0000-0000-0000-00000000000c',true)$$, :N));
select pg_temp.works('e lo toglie', format($$update public.home_note_reads set heart=false where note_id=%L and user_id='00000000-0000-0000-0000-00000000000c'$$, :N));
insert into results select 'resta letto, senza cuore', count(*)=1 from public.home_note_reads where note_id=:N and user_id='00000000-0000-0000-0000-00000000000c' and not heart;
select pg_temp.refused('il cuore a nome di un altro', format($$insert into public.home_note_reads(note_id,user_id,heart) values (%L,'00000000-0000-0000-0000-00000000000a',true)$$, :N));
select pg_temp.refused('cambiare chi ha letto', format($$update public.home_note_reads set user_id='00000000-0000-0000-0000-00000000000a' where note_id=%L$$, :N));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
with u as (update public.home_note_reads set heart=true where user_id='00000000-0000-0000-0000-00000000000c' returning 1) insert into results select 'il cuore di un altro non si tocca', count(*)=0 from u;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'chi non è della casa non vede i foglietti', count(*)=0 from public.home_notes;
select pg_temp.refused('chi non è della casa non mette cuori', format($$insert into public.home_note_reads(note_id,user_id,heart) values (%L,'00000000-0000-0000-0000-00000000000d',true)$$, :N));

-- Cestino e «Annulla»: torna attaccato dov'era, con i cuori.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
update public.home_note_reads set heart=true where note_id=:N;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('chi l''ha scritto lo elimina', format($$delete from public.home_notes where id=%L$$, :N));
select pg_temp.works('«Annulla»', format($$select pg_temp.undo('home_notes',%L)$$, :N));
insert into results select 'torna sul suo giorno', count(*)=1 from public.home_notes where id=:N and about='day' and about_on='2027-01-14';
insert into results select 'con il cuore', count(*)=1 from public.home_note_reads where note_id=:N and heart;
set role anon;
select pg_temp.refused('senza accesso niente', $$select 1 from public.home_notes$$);
reset role;
select test, case when ok then 'ok' else 'NO' end from results;
