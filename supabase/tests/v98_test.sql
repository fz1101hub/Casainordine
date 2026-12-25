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
select test, case when ok then 'ok' else 'NO' end from results;
