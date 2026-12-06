-- Prova locale di migrate_v78_annulla_inventario.sql: voci dell'inventario, obiettivi di risparmio e
-- avvisi pagoPA nel cestino e ripristinati com'erano (anche se scritti da un altro membro); riferimenti
-- tolti nel frattempo restano vuoti; un avviso registrato di nuovo con lo stesso codice non si duplica;
-- chi può solo leggere non ripristina.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000078a1','anna78@x.it',now()),('00000000-0000-0000-0000-0000000078b1','bruno78@x.it',now()),
 ('00000000-0000-0000-0000-0000000078c1','carla78@x.it',now());
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label, true); end $$;
create temp table casa(id uuid);
grant all on casa to authenticated;

insert into results select 'v78: il cestino accetta inventario, risparmi e pagoPA', (select pg_get_constraintdef(oid) like '%home_inventory_items%home_savings_goals%pagopa_notices%' from pg_constraint where conname = 'home_recycle_bin_source_table_check');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000078a1');
insert into casa select public.create_home('Casa del cestino 78');
reset role;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000078b1', 'bruno78@x.it', 'editor' from casa;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000078c1', 'carla78@x.it', 'viewer' from casa;
set role authenticated;

-- Bruno scrive una voce dell'inventario (collegata a un oggetto), un obiettivo e una bolletta con avviso pagoPA.
select pg_temp.as_user('00000000-0000-0000-0000-0000000078b1');
insert into public.maintenance_assets(id, user_id, home_id, name) select '00000000-0000-0000-0000-0000000a0078', '00000000-0000-0000-0000-0000000078b1', id, 'Lavatrice' from casa;
insert into public.home_inventory_items(id, user_id, home_id, asset_id, name, room, estimated_value, notes)
 select '00000000-0000-0000-0000-0000000d0078', '00000000-0000-0000-0000-0000000078b1', id, '00000000-0000-0000-0000-0000000a0078', 'Lavatrice Bosch', 'Bagno', 450, 'Garanzia fino al 2027' from casa;
insert into public.home_savings_goals(id, user_id, home_id, label, target_amount, current_amount, deadline)
 select '00000000-0000-0000-0000-0000000e0078', '00000000-0000-0000-0000-0000000078b1', id, 'Caldaia nuova', 3000, 750, date '2027-09-30' from casa;
insert into public.bills(id, user_id, home_id, title, supplier, category, amount, due_date)
 select '00000000-0000-0000-0000-0000000b0078', '00000000-0000-0000-0000-0000000078b1', id, 'TARI', 'Comune', 'Rifiuti', 210, date '2026-12-16' from casa;
insert into public.pagopa_notices(id, user_id, home_id, notice_code, creditor_code, creditor_name, amount, due_on, bill_id)
 select '00000000-0000-0000-0000-0000000f0078', '00000000-0000-0000-0000-0000000078b1', id, '301000000000000001', '01234567890', 'Comune di Torino', 210, date '2026-12-16', '00000000-0000-0000-0000-0000000b0078' from casa;

-- Anna elimina le tre voci: nel cestino e nel registro con il nome.
select pg_temp.as_user('00000000-0000-0000-0000-0000000078a1');
delete from public.home_inventory_items where id = '00000000-0000-0000-0000-0000000d0078';
delete from public.home_savings_goals where id = '00000000-0000-0000-0000-0000000e0078';
delete from public.pagopa_notices where id = '00000000-0000-0000-0000-0000000f0078';
insert into results select 'v78: le tre voci nel cestino', (select count(*) from public.home_recycle_bin where record_id in ('00000000-0000-0000-0000-0000000d0078', '00000000-0000-0000-0000-0000000e0078', '00000000-0000-0000-0000-0000000f0078')) = 3;
insert into results select 'v78: avviso pagoPA nel registro con il nome del creditore', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000f0078' and action = 'DELETE' and summary = 'Comune di Torino');

select pg_temp.as_user('00000000-0000-0000-0000-0000000078c1');
select pg_temp.refused('v78: chi legge soltanto non ripristina', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000e0078'))$s$);

-- Nel frattempo vanno via la lavatrice (oggetto) e la bolletta della TARI.
select pg_temp.as_user('00000000-0000-0000-0000-0000000078a1');
delete from public.maintenance_assets where id = '00000000-0000-0000-0000-0000000a0078';
delete from public.bills where id = '00000000-0000-0000-0000-0000000b0078';
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000d0078'));
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000e0078'));
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000f0078'));
insert into results select 'v78: inventario ripristinato com''era, senza l''oggetto tolto', exists(select 1 from public.home_inventory_items where id = '00000000-0000-0000-0000-0000000d0078'
 and user_id = '00000000-0000-0000-0000-0000000078b1' and asset_id is null and room = 'Bagno' and estimated_value = 450 and notes = 'Garanzia fino al 2027');
insert into results select 'v78: obiettivo ripristinato con quanto messo da parte', exists(select 1 from public.home_savings_goals where id = '00000000-0000-0000-0000-0000000e0078'
 and user_id = '00000000-0000-0000-0000-0000000078b1' and current_amount = 750 and target_amount = 3000 and deadline = date '2027-09-30');
insert into results select 'v78: avviso ripristinato, senza la bolletta tolta', exists(select 1 from public.pagopa_notices where id = '00000000-0000-0000-0000-0000000f0078'
 and user_id = '00000000-0000-0000-0000-0000000078b1' and bill_id is null and notice_code = '301000000000000001' and amount = 210);
insert into results select 'v78: ripristino nel registro con il nome', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000e0078' and action = 'RESTORE' and summary = 'Caldaia nuova');

-- Avviso eliminato e registrato di nuovo con lo stesso codice: il ripristino lo dice e non duplica.
delete from public.pagopa_notices where id = '00000000-0000-0000-0000-0000000f0078';
insert into public.pagopa_notices(user_id, home_id, notice_code, creditor_name) select '00000000-0000-0000-0000-0000000078a1', id, '301000000000000001', 'Comune di Torino' from casa;
select pg_temp.refused('v78: avviso registrato di nuovo: niente doppione', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000f0078'))$s$);
insert into results select 'v78: un solo avviso con quel codice', (select count(*) from public.pagopa_notices where notice_code = '301000000000000001') = 1;
reset role;

select test, case when ok then 'ok' else 'NO' end from results order by test;
select count(*) filter (where not ok) as falliti from results;
