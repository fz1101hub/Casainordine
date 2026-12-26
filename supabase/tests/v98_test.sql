-- Prova locale di migrate_v98_lavori_programmati.sql.
\set ON_ERROR_STOP 0
\pset pager off
create temp table results(test text, ok boolean);
grant all on results to anon, authenticated, service_role;
create or replace function pg_temp.refused(label text, stmt text, codes text[]) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate = any(codes) then '' else ' — ' || sqlerrm end, sqlstate = any(codes)); end $$;
set role service_role;
insert into public.cron_runs(job,ok,problems,ms) values ('daily',true,0,1200) on conflict (job) do update set ok=excluded.ok;
insert into public.cron_runs(job,ok,problems,ms) values ('daily',false,2,900) on conflict (job) do update set ok=excluded.ok, problems=excluded.problems;
insert into results select 'il server tiene una riga per lavoro, l''ultima', (select count(*)=1 and bool_and(not ok and problems=2) from public.cron_runs where job='daily');
select pg_temp.refused('un lavoro che non esiste', $$insert into public.cron_runs(job) values ('altro')$$, array['23514']);
reset role;
set role authenticated;
select pg_temp.refused('chi usa l''app non lo legge', $$select * from public.cron_runs$$, array['42501']);
select pg_temp.refused('e non lo scrive', $$update public.cron_runs set ok=true$$, array['42501']);
reset role;
set role anon;
select pg_temp.refused('chi non ha fatto l''accesso nemmeno', $$select * from public.cron_runs$$, array['42501']);
reset role;
insert into results select 'RLS attiva', relrowsecurity from pg_class where oid='public.cron_runs'::regclass;
-- Chi esce: le attività che aveva restano, senza persona, e si possono modificare.
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','editor') on conflict do nothing;
insert into public.house_tasks(id,user_id,home_id,title,assigned_to) values ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Caldaia','00000000-0000-0000-0000-00000000000b');
delete from public.home_members where user_id='00000000-0000-0000-0000-00000000000b';
insert into results select 'attività di chi è uscito: senza persona', (select assigned_to is null from public.house_tasks where title='Caldaia');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
set role authenticated;
update public.house_tasks set title='Caldaia, revisione' where title='Caldaia';
reset role;
insert into results select 'e si modifica', (select count(*)=1 from public.house_tasks where title='Caldaia, revisione');
insert into results select 'chi esce resta tra gli ex membri', (select count(*)=1 from public.home_former_members where user_id='00000000-0000-0000-0000-00000000000b');
select test, case when ok then 'ok' else 'NO' end from results;
