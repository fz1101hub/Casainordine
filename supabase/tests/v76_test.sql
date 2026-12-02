-- Prova locale di migrate_v76_annulla_altre.sql: contratti, letture del contatore e veicoli nel cestino;
-- il ripristino li rimette com'erano (anche se li aveva scritti un altro membro), il veicolo con scadenze,
-- utenze che le ripetono e bollette ricollegate; chi può solo leggere non ripristina; fuori dal ripristino
-- il controllo degli autori resta; eliminare una casa con un veicolo funziona ancora.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000076a1','anna76@x.it',now()),('00000000-0000-0000-0000-0000000076b1','bruno76@x.it',now()),
 ('00000000-0000-0000-0000-0000000076c1','carla76@x.it',now());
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

insert into results select 'v76: il cestino accetta contratti, letture e veicoli', (select pg_get_constraintdef(oid) like '%home_contracts%meter_readings%home_vehicles%' from pg_constraint where conname = 'home_recycle_bin_source_table_check');
insert into results select 'v76: la funzione dei veicoli non si chiama dall''app', not has_function_privilege('authenticated', 'public.cancel_vehicle_recurring()', 'execute');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000076a1');
insert into casa select public.create_home('Casa del cestino 76');
reset role;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000076b1', 'bruno76@x.it', 'editor' from casa;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000076c1', 'carla76@x.it', 'viewer' from casa;
set role authenticated;

-- Bruno scrive un contratto e una lettura della casa.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076b1');
insert into public.home_contracts(id, user_id, home_id, supplier, service, offer_price, renewal_on, alert_days, notes)
 select '00000000-0000-0000-0000-0000000c0076', '00000000-0000-0000-0000-0000000076b1', id, 'Enel', 'Luce', 0.21, date '2027-03-01', 45, 'Prezzo bloccato' from casa;
insert into public.meter_readings(id, user_id, home_id, meter_name, utility_type, read_value, unit, read_on)
 select '00000000-0000-0000-0000-0000000e0076', '00000000-0000-0000-0000-0000000076b1', id, 'Luce casa', 'Luce', 1660.5, 'kWh', date '2026-11-30' from casa;
insert into results select 'v76: inserire una lettura non scrive nello Storico', not exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000e0076');

-- Anna li elimina: nel cestino, la lettura anche nello Storico con il nome del contatore.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076a1');
delete from public.home_contracts where id = '00000000-0000-0000-0000-0000000c0076';
delete from public.meter_readings where id = '00000000-0000-0000-0000-0000000e0076';
insert into results select 'v76: contratto e lettura nel cestino', (select count(*) from public.home_recycle_bin where record_id in ('00000000-0000-0000-0000-0000000c0076', '00000000-0000-0000-0000-0000000e0076')) = 2;
insert into results select 'v76: eliminazione della lettura nello Storico', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000e0076' and action = 'DELETE' and summary = 'Luce casa');

-- Carla può solo leggere.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076c1');
select pg_temp.refused('v76: chi legge soltanto non ripristina il contratto', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000c0076'))$s$);

-- Anna ripristina: autore Bruno, tutto com'era.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076a1');
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000c0076'));
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000e0076'));
insert into results select 'v76: contratto ripristinato con autore, prezzo, rinnovo e note', exists(select 1 from public.home_contracts where id = '00000000-0000-0000-0000-0000000c0076'
 and user_id = '00000000-0000-0000-0000-0000000076b1' and offer_price = 0.21 and renewal_on = date '2027-03-01' and alert_days = 45 and notes = 'Prezzo bloccato');
insert into results select 'v76: lettura ripristinata con autore e valore', exists(select 1 from public.meter_readings where id = '00000000-0000-0000-0000-0000000e0076'
 and user_id = '00000000-0000-0000-0000-0000000076b1' and read_value = 1660.5 and read_on = date '2026-11-30');
insert into results select 'v76: il permesso del ripristino non resta acceso', coalesce(current_setting('casa.ripristino', true), '') = '';
insert into results select 'v76: ripristino nello Storico con il nome', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000c0076' and action = 'RESTORE' and summary = 'Enel');

-- Fuori dal ripristino nessuno scrive a nome di un altro.
select pg_temp.refused('v76: contratto a nome di un altro rifiutato', $s$insert into public.home_contracts(user_id, home_id, supplier, service, renewal_on)
 select '00000000-0000-0000-0000-0000000076b1', id, 'Finto', 'Luce', date '2027-01-01' from casa$s$);
select pg_temp.refused('v76: lettura a nome di un altro rifiutata', $s$insert into public.meter_readings(user_id, home_id, meter_name, utility_type, read_value, unit, read_on)
 select '00000000-0000-0000-0000-0000000076b1', id, 'Finta', 'Luce', 1, 'kWh', date '2026-12-01' from casa$s$);
select pg_temp.refused('v76: utenza a nome di un altro rifiutata', $s$insert into public.utilities(user_id, home_id, supplier, category, estimated_amount, frequency, billing_day, next_due_date)
 select '00000000-0000-0000-0000-0000000076b1', id, 'Finta', 'Auto', 1, 'yearly', 1, date '2027-01-01' from casa$s$);

-- Contratto personale con l'immobile tolto nel frattempo: torna senza collegamento.
insert into public.home_properties(id, user_id, label) values ('00000000-0000-0000-0000-0000000f0076', '00000000-0000-0000-0000-0000000076a1', 'Casa al mare');
insert into public.home_contracts(id, user_id, property_id, supplier, service, renewal_on)
 values ('00000000-0000-0000-0000-0000000c1076', '00000000-0000-0000-0000-0000000076a1', '00000000-0000-0000-0000-0000000f0076', 'Hera', 'Gas', date '2027-05-01');
delete from public.home_contracts where id = '00000000-0000-0000-0000-0000000c1076';
delete from public.home_properties where id = '00000000-0000-0000-0000-0000000f0076';
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000c1076'));
insert into results select 'v76: immobile tolto nel frattempo: contratto senza collegamento', exists(select 1 from public.home_contracts where id = '00000000-0000-0000-0000-0000000c1076' and property_id is null);

-- Veicolo di Bruno con due scadenze: il bollo si ripete ogni anno (utenza), la revisione no.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076b1');
insert into public.home_vehicles(id, home_id, name, plate) select '00000000-0000-0000-0000-0000000a0076', id, 'Panda', 'AB123CD' from casa;
insert into ids select 'bollo', public.add_home_vehicle_deadline((select id from casa), '00000000-0000-0000-0000-0000000a0076', 'Bollo', date '2027-02-28', 18000, 12);
insert into ids select 'revisione', public.add_home_vehicle_deadline((select id from casa), '00000000-0000-0000-0000-0000000a0076', 'Revisione', date '2027-06-15', 7900, 0);
insert into ids select 'utenza', utility_id from public.bills where id = (select id from ids where k = 'bollo');

-- Anna elimina il veicolo: scadenze e utenza del bollo spariscono, le bollette restano senza utenza.
select pg_temp.as_user('00000000-0000-0000-0000-0000000076a1');
delete from public.home_vehicles where id = '00000000-0000-0000-0000-0000000a0076';
insert into results select 'v76: veicolo eliminato con scadenze e utenza', not exists(select 1 from public.home_vehicle_deadlines where vehicle_id = '00000000-0000-0000-0000-0000000a0076')
 and not exists(select 1 from public.utilities where id = (select id from ids where k = 'utenza'));
insert into results select 'v76: nel cestino un solo pacchetto con 2 scadenze, 1 utenza, 1 bolletta collegata', exists(select 1 from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0076'
 and jsonb_array_length(snapshot->'deadlines') = 2 and jsonb_array_length(snapshot->'recurring_utilities') = 1 and jsonb_array_length(snapshot->'bill_links') = 1 and snapshot->>'name' = 'Panda');
insert into results select 'v76: veicolo eliminato nello Storico', exists(select 1 from public.home_audit_log where record_id = '00000000-0000-0000-0000-0000000a0076' and action = 'DELETE' and summary = 'Panda');

select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0076'));
insert into results select 'v76: veicolo ripristinato con la targa', exists(select 1 from public.home_vehicles where id = '00000000-0000-0000-0000-0000000a0076' and plate = 'AB123CD' and name = 'Panda');
insert into results select 'v76: scadenze ripristinate con le loro bollette', (select count(*) from public.home_vehicle_deadlines d where d.vehicle_id = '00000000-0000-0000-0000-0000000a0076'
 and d.bill_id in (select id from ids where k in ('bollo', 'revisione'))) = 2;
insert into results select 'v76: utenza del bollo ripristinata e collegata alla scadenza', exists(select 1 from public.home_vehicle_deadlines d join public.utilities u on u.id = d.utility_id
 where d.vehicle_id = '00000000-0000-0000-0000-0000000a0076' and d.label = 'Bollo' and d.repeat_months = 12 and u.id = (select id from ids where k = 'utenza')
 and u.user_id = '00000000-0000-0000-0000-0000000076b1' and u.active and u.supplier = 'Panda · Bollo');
insert into results select 'v76: bolletta del bollo di nuovo collegata all''utenza', exists(select 1 from public.bills where id = (select id from ids where k = 'bollo') and utility_id = (select id from ids where k = 'utenza'));
insert into results select 'v76: dopo il veicolo il permesso del ripristino è spento', coalesce(current_setting('casa.ripristino', true), '') = '';
select pg_temp.refused('v76: il veicolo non si ripristina due volte', $s$select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a0076'))$s$);

-- Eliminare una casa con un veicolo funziona ancora e non lascia niente nel cestino.
insert into altra select public.create_home('Casa da togliere 76');
insert into public.home_vehicles(id, home_id, name) select '00000000-0000-0000-0000-0000000a1076', id, 'Bici' from altra;
select public.add_home_vehicle_deadline((select id from altra), '00000000-0000-0000-0000-0000000a1076', 'Assicurazione', date '2027-04-01', 5000, 12);
select public.delete_home((select id from altra), 'Casa da togliere 76');
insert into results select 'v76: casa con un veicolo eliminata, niente nel cestino', not exists(select 1 from public.homes where id = (select id from altra))
 and not exists(select 1 from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-0000000a1076');
reset role;

select test, case when ok then 'ok' else 'NO' end from results order by test;
select count(*) filter (where not ok) as falliti from results;
