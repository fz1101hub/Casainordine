-- Prova locale di migrate_v77_annulla_spese.sql: spese di casa con le quote e oggetti delle manutenzioni
-- con interventi, piano di sostituzione e inventario nel cestino; il ripristino li rimette com'erano
-- (anche se li aveva scritti un altro membro); chi può solo leggere non ripristina; fuori dal ripristino
-- il controllo degli autori resta; eliminare una casa funziona ancora.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000077a1','anna77@x.it',now()),('00000000-0000-0000-0000-0000000077b1','bruno77@x.it',now()),
 ('00000000-0000-0000-0000-0000000077c1','carla77@x.it',now());
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label, true); end $$;
create temp table casa(id uuid);
grant all on casa to authenticated;
create temp table altra(id uuid);
grant all on altra to authenticated;
create temp table ids(k text, id uuid);
grant all on ids to authenticated;

insert into results select 'v77: il cestino accetta spese e oggetti', (select pg_get_constraintdef(oid) like '%home_expenses%maintenance_assets%' from pg_constraint where conname = 'home_recycle_bin_source_table_check');
insert into results select 'v77: le funzioni dei trigger non si chiamano dall''app', not has_function_privilege('authenticated', 'public.v77_expense_to_bin()', 'execute')
 and not has_function_privilege('authenticated', 'public.v77_asset_to_bin()', 'execute');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000077a1');
insert into casa select public.create_home('Casa del cestino 77');
reset role;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000077b1', 'bruno77@x.it', 'editor' from casa;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000077c1', 'carla77@x.it', 'viewer' from casa;
set role authenticated;

-- Bruno registra una spesa di 90 € pagata da lui, divisa con Anna.
select pg_temp.as_user('00000000-0000-0000-0000-0000000077b1');
insert into ids select 'spesa', public.add_home_expense((select id from casa), 'Spesa Esselunga', 'Altro', 9000, date '2026-11-28', '00000000-0000-0000-0000-0000000077b1',
 array['00000000-0000-0000-0000-0000000077a1','00000000-0000-0000-0000-0000000077b1']::uuid[]);
insert into results select 'v77: spesa con due quote', (select count(*) from public.home_expense_shares where expense_id = (select id from ids where k = 'spesa')) = 2;

-- Anna la elimina: nel cestino con le quote, nel registro una volta sola.
select pg_temp.as_user('00000000-0000-0000-0000-0000000077a1');
delete from public.home_expenses where id = (select id from ids where k = 'spesa');
insert into results select 'v77: spesa nel cestino con le due quote', exists(select 1 from public.home_recycle_bin where record_id = (select id from ids where k = 'spesa')
 and source_table = 'home_expenses' and jsonb_array_length(snapshot->'shares') = 2 and user_id = '00000000-0000-0000-0000-0000000077b1');
insert into results select 'v77: eliminazione della spesa nel registro una volta', (select count(*) from public.home_audit_log where record_id = (select id from ids where k = 'spesa') and action = 'DELETE') = 1;

select pg_temp.as_user('00000000-0000-0000-0000-0000000077c1');
select pg_temp.refused('v77: chi legge soltanto non ripristina la spesa', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = (select id from ids where k = 'spesa')))$s$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000077a1');
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = (select id from ids where k = 'spesa')));
insert into results select 'v77: spesa ripristinata com''era', exists(select 1 from public.home_expenses where id = (select id from ids where k = 'spesa')
 and paid_by = '00000000-0000-0000-0000-0000000077b1' and created_by = '00000000-0000-0000-0000-0000000077b1' and amount = 90 and title = 'Spesa Esselunga' and incurred_on = date '2026-11-28');
insert into results select 'v77: quote ripristinate (45 + 45)', (select count(*) from public.home_expense_shares where expense_id = (select id from ids where k = 'spesa') and amount = 45) = 2;

-- Oggetto di Bruno con due interventi (uno di Anna, con il professionista), il piano di sostituzione
-- e una voce dell'inventario collegata.
select pg_temp.as_user('00000000-0000-0000-0000-0000000077b1');
insert into public.maintenance_assets(id, user_id, home_id, name, category, notes) select '00000000-0000-0000-0000-0000000a0077', '00000000-0000-0000-0000-0000000077b1', id, 'Caldaia', 'Impianto', 'In cantina' from casa;
insert into public.home_professionals(id, user_id, home_id, name, trade) select '00000000-0000-0000-0000-0000000f0077', '00000000-0000-0000-0000-0000000077b1', id, 'Mario Rossi', 'plumber' from casa;
insert into public.maintenance_events(id, user_id, home_id, asset_id, done_on, cost, description) select '00000000-0000-0000-0000-0000000e1077', '00000000-0000-0000-0000-0000000077b1', id, '00000000-0000-0000-0000-0000000a0077', date '2026-03-10', 120, 'Pulizia' from casa;
insert into public.home_replacement_plans(asset_id, item_type, life_years, cost, saved) values ('00000000-0000-0000-0000-0000000a0077', 'boiler', 15, 2500, 300);
insert into public.home_inventory_items(id, user_id, home_id, asset_id, name) select '00000000-0000-0000-0000-0000000d0077', '00000000-0000-0000-0000-0000000077b1', id, '00000000-0000-0000-0000-0000000a0077', 'Caldaia a condensazione' from casa;
select pg_temp.as_user('00000000-0000-0000-0000-0000000077a1');
insert into public.maintenance_events(id, user_id, home_id, asset_id, done_on, cost, description, professional_id) select '00000000-0000-0000-0000-0000000e2077', '00000000-0000-0000-0000-0000000077a1', id, '00000000-0000-0000-0000-0000000a0077', date '2026-11-20', 85.5, 'Valvola', '00000000-0000-0000-0000-0000000f0077' from casa;

-- Anna elimina l'oggetto: interventi e piano se ne vanno, l'inventario resta senza collegamento.
delete from public.maintenance_assets where id = '00000000-0000-0000-0000-0000000a0077';
insert into results select 'v77: oggetto eliminato con interventi e piano', not exists(select 1 from public.maintenance_events where asset_id = '00000000-0000-0000-0000-0000000a0077')
 and not exists(select 1 from public.home_replacement_plans where asset_id = '00000000-0000-0000-0000-0000000a0077')
 and exists(select 1 from public.home_inventory_items where id = '00000000-0000-0000-0000-0000000d0077' and asset_id is null);
insert into results select 'v77: nel cestino un pacchetto con 2 interventi, 1 piano, 1 voce d''inventario', exists(select 1 from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0077'
 and jsonb_array_length(snapshot->'events') = 2 and jsonb_array_length(snapshot->'replacement_plans') = 1 and jsonb_array_length(snapshot->'inventory_links') = 1 and snapshot->>'name' = 'Caldaia');
insert into results select 'v77: oggetto eliminato nel registro', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000a0077' and action = 'DELETE' and summary = 'Caldaia');

-- Nel frattempo il professionista viene tolto.
delete from public.home_professionals where id = '00000000-0000-0000-0000-0000000f0077';
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0077'));
insert into results select 'v77: oggetto ripristinato con autore e note', exists(select 1 from public.maintenance_assets where id = '00000000-0000-0000-0000-0000000a0077'
 and user_id = '00000000-0000-0000-0000-0000000077b1' and notes = 'In cantina');
insert into results select 'v77: interventi ripristinati con i loro autori', exists(select 1 from public.maintenance_events where id = '00000000-0000-0000-0000-0000000e1077' and user_id = '00000000-0000-0000-0000-0000000077b1' and cost = 120)
 and exists(select 1 from public.maintenance_events where id = '00000000-0000-0000-0000-0000000e2077' and user_id = '00000000-0000-0000-0000-0000000077a1' and cost = 85.5);
insert into results select 'v77: professionista tolto nel frattempo: intervento senza collegamento', exists(select 1 from public.maintenance_events where id = '00000000-0000-0000-0000-0000000e2077' and professional_id is null);
insert into results select 'v77: piano di sostituzione ripristinato', exists(select 1 from public.home_replacement_plans where asset_id = '00000000-0000-0000-0000-0000000a0077' and item_type = 'boiler' and saved = 300 and cost = 2500);
insert into results select 'v77: voce dell''inventario ricollegata', exists(select 1 from public.home_inventory_items where id = '00000000-0000-0000-0000-0000000d0077' and asset_id = '00000000-0000-0000-0000-0000000a0077');
insert into results select 'v77: il permesso del ripristino è spento', coalesce(current_setting('casa.ripristino', true), '') = '';
select pg_temp.refused('v77: l''oggetto non si ripristina due volte', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0077'))$s$);

-- Fuori dal ripristino nessuno scrive oggetti o interventi a nome di un altro.
select pg_temp.refused('v77: oggetto a nome di un altro rifiutato', $s$insert into public.maintenance_assets(user_id, home_id, name) select '00000000-0000-0000-0000-0000000077b1', id, 'Finto' from casa$s$);
select pg_temp.refused('v77: intervento a nome di un altro rifiutato', $s$insert into public.maintenance_events(user_id, home_id, asset_id, done_on, description)
 select '00000000-0000-0000-0000-0000000077b1', id, '00000000-0000-0000-0000-0000000a0077', date '2026-12-01', 'Finto' from casa$s$);

-- Oggetto personale (senza casa): eliminato e ripristinato.
insert into public.maintenance_assets(id, user_id, name) values ('00000000-0000-0000-0000-0000000a1077', '00000000-0000-0000-0000-0000000077a1', 'Bici');
delete from public.maintenance_assets where id = '00000000-0000-0000-0000-0000000a1077';
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a1077'));
insert into results select 'v77: oggetto personale ripristinato', exists(select 1 from public.maintenance_assets where id = '00000000-0000-0000-0000-0000000a1077' and home_id is null);

-- Eliminare una casa con spese e oggetti funziona ancora e non lascia niente nel cestino.
insert into altra select public.create_home('Casa da togliere 77');
insert into public.maintenance_assets(id, user_id, home_id, name) select '00000000-0000-0000-0000-0000000a2077', '00000000-0000-0000-0000-0000000077a1', id, 'Lavatrice' from altra;
insert into ids select 'spesa2', public.add_home_expense((select id from altra), 'Detersivo', 'Altro', 500, date '2026-11-30', '00000000-0000-0000-0000-0000000077a1', array['00000000-0000-0000-0000-0000000077a1']::uuid[]);
select public.delete_home((select id from altra), 'Casa da togliere 77');
insert into results select 'v77: casa eliminata, niente nel cestino', not exists(select 1 from public.homes where id = (select id from altra))
 and not exists(select 1 from public.home_recycle_bin where record_id in ('00000000-0000-0000-0000-0000000a2077', (select id from ids where k = 'spesa2')));
reset role;

select test, case when ok then 'ok' else 'NO' end from results order by test;
select count(*) filter (where not ok) as falliti from results;
