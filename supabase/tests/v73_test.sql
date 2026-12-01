-- Prova locale di migrate_v73_prezzo_unitario.sql: prezzo per unità dell'offerta nei contratti, con
-- l'unità; valori fuori misura, unità inventate e prezzo senza unità rifiutati; chi è collegato può
-- scriverlo nei propri contratti (stessi permessi della tabella).
\set ON_ERROR_STOP 0
\pset pager off
create temp table results(name text, ok boolean);
insert into results select 'v73: colonna unit_price numeric(10,5)', exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'home_contracts' and column_name = 'unit_price' and numeric_precision = 10 and numeric_scale = 5);
insert into results select 'v73: colonna unit_price_unit', exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'home_contracts' and column_name = 'unit_price_unit');
insert into results select 'v73: authenticated può scrivere il prezzo', has_column_privilege('authenticated', 'public.home_contracts', 'unit_price', 'insert') and has_column_privilege('authenticated', 'public.home_contracts', 'unit_price_unit', 'update');
insert into results select 'v73: anon no', not has_column_privilege('anon', 'public.home_contracts', 'unit_price', 'update');
do $$
declare u uuid := gen_random_uuid(); c uuid; bad int := 0;
begin
  insert into auth.users(id, email) values (u, 'v73@example.org');
  -- Come la persona collegata (il controllo della v19 vuole l'autore uguale a chi scrive).
  perform set_config('request.jwt.claim.sub', u::text, true);
  insert into public.home_contracts(user_id, supplier, service, renewal_on, unit_price, unit_price_unit)
    values (u, 'Luce Casa', 'Luce', current_date + 200, 0.12345, 'kWh') returning id into c;
  insert into results values ('v73: prezzo con 5 decimali salvato', (select unit_price = 0.12345 and unit_price_unit = 'kWh' from public.home_contracts where id = c));
  insert into public.home_contracts(user_id, supplier, service, renewal_on) values (u, 'Senza prezzo', 'Internet', current_date + 100);
  insert into results values ('v73: contratto senza prezzo per unità', exists(select 1 from public.home_contracts where supplier = 'Senza prezzo' and unit_price is null));
  begin update public.home_contracts set unit_price = 0 where id = c; exception when check_violation then bad := bad + 1; end;
  begin update public.home_contracts set unit_price = 150 where id = c; exception when check_violation then bad := bad + 1; end;
  begin update public.home_contracts set unit_price_unit = 'litri' where id = c; exception when check_violation then bad := bad + 1; end;
  begin update public.home_contracts set unit_price_unit = null where id = c; exception when check_violation then bad := bad + 1; end;
  begin insert into public.home_contracts(user_id, supplier, service, renewal_on, unit_price) values (u, 'Solo prezzo', 'Gas', current_date + 10, 0.5); exception when check_violation then bad := bad + 1; end;
  insert into results values ('v73: zero, 150, unità inventata, prezzo senza unità rifiutati', bad = 5);
  update public.home_contracts set unit_price = 0.45, unit_price_unit = 'Smc' where id = c;
  insert into results values ('v73: Smc accettato', (select unit_price_unit = 'Smc' from public.home_contracts where id = c));
  update public.home_contracts set unit_price = 2.1, unit_price_unit = 'm³' where id = c;
  insert into results values ('v73: m³ accettato', (select unit_price_unit = 'm³' from public.home_contracts where id = c));
  delete from auth.users where id = u;
end $$;
select name, case when ok then 'ok' else 'NO' end from results order by name;
select count(*) filter (where not ok) as falliti from results;
