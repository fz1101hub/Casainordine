-- Prova locale di migrate_v68_tributi_comune.sql: piani «local_tax» accettati, tipi sconosciuti no.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x.it');
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.payment_plans(title, kind) values ('TARI 2027', 'local_tax');
insert into results select 'piano dei tributi del Comune', (select count(*) from public.payment_plans where kind = 'local_tax') = 1;
insert into public.payment_installments(plan_id, label, due_on, amount_cents) select id, '1ª rata TARI 2027', '2027-04-30', 12050 from public.payment_plans where kind = 'local_tax';
insert into results select 'rata del tributo', (select count(*) from public.payment_installments) = 1;
do $$ begin insert into public.payment_plans(title, kind) values ('Altro', 'tassa_strana'); insert into results values ('tipo sconosciuto rifiutato', false);
exception when check_violation then insert into results values ('tipo sconosciuto rifiutato', true); end $$;
insert into public.payment_plans(title, kind) values ('Retta', 'school');
insert into results select 'i tipi di prima restano', (select count(*) from public.payment_plans where kind = 'school') = 1;
reset role;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
