-- Prova locale di migrate_v75_annulla.sql: le bollette vanno nel cestino e tornano com'erano, anche se le
-- aveva scritte un altro membro; le attività tornano con l'assegnazione; chi può solo leggere non
-- ripristina; fuori dal ripristino il controllo degli autori resta.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000075a1','anna75@x.it',now()),('00000000-0000-0000-0000-0000000075b1','bruno75@x.it',now()),
 ('00000000-0000-0000-0000-0000000075c1','carla75@x.it',now());
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label, true); end $$;
create temp table casa(id uuid);
grant all on casa to authenticated;
create temp table bin(id uuid, record_id uuid);
grant all on bin to authenticated;

insert into results select 'v75: il cestino accetta le bollette', (select pg_get_constraintdef(oid) like '%bills%' from pg_constraint where conname = 'home_recycle_bin_source_table_check');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000075a1');
insert into casa select public.create_home('Casa del cestino');
reset role;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000075b1', 'bruno75@x.it', 'editor' from casa;
insert into public.home_members(home_id, user_id, email, role) select id, '00000000-0000-0000-0000-0000000075c1', 'carla75@x.it', 'viewer' from casa;
set role authenticated;

-- Bruno scrive una bolletta della casa (con consumo e periodo) e un'attività assegnata ad Anna.
select pg_temp.as_user('00000000-0000-0000-0000-0000000075b1');
insert into public.bills(id, user_id, home_id, title, supplier, category, amount, due_date, source, is_estimate, consumption_value, consumption_unit, period_start, period_end)
 select '00000000-0000-0000-0000-00000000b175', '00000000-0000-0000-0000-0000000075b1', id, 'Luce di Bruno', 'Enel', 'Luce', 84.5, date '2026-12-20', 'manual', false, 350, 'kWh', date '2026-10-01', date '2026-11-30' from casa;
insert into public.house_tasks(id, user_id, home_id, title, due_date, assigned_to)
 select '00000000-0000-0000-0000-00000000a175', '00000000-0000-0000-0000-0000000075b1', id, 'Pulire i filtri', date '2026-12-10', '00000000-0000-0000-0000-0000000075a1' from casa;

-- Anna (proprietaria) le elimina: finiscono nel cestino.
select pg_temp.as_user('00000000-0000-0000-0000-0000000075a1');
delete from public.bills where id = '00000000-0000-0000-0000-00000000b175';
delete from public.house_tasks where id = '00000000-0000-0000-0000-00000000a175';
insert into bin select id, record_id from public.home_recycle_bin where record_id in ('00000000-0000-0000-0000-00000000b175', '00000000-0000-0000-0000-00000000a175');
insert into results select 'v75: bolletta e attività nel cestino, visibili ai membri', (select count(*) from bin) = 2;

-- Carla può solo leggere: niente ripristino.
select pg_temp.as_user('00000000-0000-0000-0000-0000000075c1');
select pg_temp.refused('v75: chi legge soltanto non ripristina', $s$select public.v20_restore_deleted((select id from bin where record_id = '00000000-0000-0000-0000-00000000b175'))$s$);

-- Anna ripristina: la bolletta torna com'era, con l'autore Bruno.
select pg_temp.as_user('00000000-0000-0000-0000-0000000075a1');
select public.v20_restore_deleted((select id from bin where record_id = '00000000-0000-0000-0000-00000000b175'));
insert into results select 'v75: bolletta ripristinata con autore, importo, consumo e periodo', exists(select 1 from public.bills where id = '00000000-0000-0000-0000-00000000b175'
 and user_id = '00000000-0000-0000-0000-0000000075b1' and amount = 84.5 and consumption_value = 350 and consumption_unit = 'kWh' and period_end = date '2026-11-30' and title = 'Luce di Bruno');
insert into results select 'v75: il permesso del ripristino non resta acceso', coalesce(current_setting('casa.ripristino', true), '') = '';
select pg_temp.refused('v75: una seconda volta no', $s$select public.v20_restore_deleted((select id from bin where record_id = '00000000-0000-0000-0000-00000000b175'))$s$);
select public.v20_restore_deleted((select id from bin where record_id = '00000000-0000-0000-0000-00000000a175'));
insert into results select 'v75: attività ripristinata con l''assegnazione', exists(select 1 from public.house_tasks where id = '00000000-0000-0000-0000-00000000a175'
 and assigned_to = '00000000-0000-0000-0000-0000000075a1' and user_id = '00000000-0000-0000-0000-0000000075b1');

-- Fuori dal ripristino nessuno scrive una bolletta a nome di un altro.
select pg_temp.refused('v75: bolletta a nome di un altro rifiutata', $s$insert into public.bills(user_id, home_id, title, supplier, category, amount, due_date, source, is_estimate)
 select '00000000-0000-0000-0000-0000000075b1', id, 'Finta', 'X', 'Luce', 1, date '2026-12-01', 'manual', false from casa$s$);

-- Bolletta personale con l'utenza tolta nel frattempo: torna senza il collegamento.
insert into public.utilities(id, user_id, category, supplier, estimated_amount, frequency, billing_day, next_due_date)
 values ('00000000-0000-0000-0000-00000000c175', '00000000-0000-0000-0000-0000000075a1', 'Gas', 'Eni', 50, 'monthly', 10, date '2027-01-10');
insert into public.bills(id, user_id, utility_id, title, supplier, category, amount, due_date, source, is_estimate)
 values ('00000000-0000-0000-0000-00000000d175', '00000000-0000-0000-0000-0000000075a1', '00000000-0000-0000-0000-00000000c175', 'Gas', 'Eni', 'Gas', 50, date '2026-12-10', 'manual', false);
delete from public.bills where id = '00000000-0000-0000-0000-00000000d175';
delete from public.utilities where id = '00000000-0000-0000-0000-00000000c175';
select public.v20_restore_deleted((select id from public.home_recycle_bin where record_id = '00000000-0000-0000-0000-00000000d175'));
insert into results select 'v75: utenza tolta nel frattempo: bolletta senza collegamento', exists(select 1 from public.bills where id = '00000000-0000-0000-0000-00000000d175' and utility_id is null);
reset role;

select test, case when ok then 'ok' else 'NO' end from results order by test;
select count(*) filter (where not ok) as falliti from results;
