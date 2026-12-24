-- Prova locale di migrate_v79_differenziata.sql.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','a@x.it'),('00000000-0000-0000-0000-00000000000b','b@x.it'),
 ('00000000-0000-0000-0000-00000000000c','c@x.it'),('00000000-0000-0000-0000-00000000000d','d@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','viewer'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','c@x.it','editor')
 on conflict do nothing;
create or replace function pg_temp.as_user(u text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false)$$;
create temp table results(test text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
set role authenticated;

-- ===== A (proprietaria) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('carta il martedì nella casa', $$insert into public.home_waste_rules(id,home_id,kind,weekdays,notes) values
 ('71000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','paper','{2}','Mastello blu')$$);
select pg_temp.works('organico lunedì e giovedì', $$insert into public.home_waste_rules(id,home_id,kind,weekdays) values
 ('71000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','organic','{1,4}')$$);
select pg_temp.works('vetro ogni 2 settimane con una data di ritiro', $$insert into public.home_waste_rules(id,home_id,kind,weekdays,every_weeks,start_on) values
 ('71000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','glass','{5}',2,'2026-12-04')$$);
select pg_temp.refused('ogni 2 settimane senza data rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays,every_weeks) values ('10000000-0000-0000-0000-000000000001','glass','{5}',2)$$);
select pg_temp.refused('nessun giorno rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','paper','{}')$$);
select pg_temp.refused('giorno 8 rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','paper','{8}')$$);
select pg_temp.refused('ogni 5 settimane rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays,every_weeks,start_on) values ('10000000-0000-0000-0000-000000000001','paper','{1}',5,'2026-12-01')$$);
select pg_temp.refused('tipo sconosciuto rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','uranio','{1}')$$);
select pg_temp.refused('«altro» senza nome rifiutato', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','other','{1}')$$);
select pg_temp.works('«altro» con il nome', $$insert into public.home_waste_rules(home_id,kind,label,weekdays) values ('10000000-0000-0000-0000-000000000001','other','Pile e farmaci','{6}')$$);
select pg_temp.works('ritiro personale di A', $$insert into public.home_waste_rules(id,kind,weekdays) values ('71000000-0000-0000-0000-000000000009','plastic','{3}')$$);
-- Giorni speciali
select pg_temp.works('Natale senza ritiri (tutti i tipi)', $$insert into public.home_waste_days(home_id,type,on_date) values ('10000000-0000-0000-0000-000000000001','skip','2026-12-25')$$);
select pg_temp.works('carta spostata dal 29 al 30 dicembre', $$insert into public.home_waste_days(id,home_id,type,rule_id,on_date,to_date) values
 ('72000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','move','71000000-0000-0000-0000-000000000001','2026-12-29','2026-12-30')$$);
select pg_temp.works('ingombranti con le cose da buttare', $$insert into public.home_waste_days(id,home_id,type,on_date,notes) values
 ('72000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','bulky','2027-01-12','Divano e materasso')$$);
select pg_temp.refused('spostamento senza nuovo giorno rifiutato', $$insert into public.home_waste_days(home_id,type,rule_id,on_date) values ('10000000-0000-0000-0000-000000000001','move','71000000-0000-0000-0000-000000000001','2026-12-29')$$);
select pg_temp.refused('spostamento allo stesso giorno rifiutato', $$insert into public.home_waste_days(home_id,type,rule_id,on_date,to_date) values ('10000000-0000-0000-0000-000000000001','move','71000000-0000-0000-0000-000000000001','2026-12-29','2026-12-29')$$);
select pg_temp.refused('ritiro in più senza tipo rifiutato', $$insert into public.home_waste_days(home_id,type,on_date) values ('10000000-0000-0000-0000-000000000001','extra','2026-12-31')$$);
select pg_temp.refused('ingombranti legati a un ritiro rifiutati', $$insert into public.home_waste_days(home_id,type,rule_id,on_date) values ('10000000-0000-0000-0000-000000000001','bulky','71000000-0000-0000-0000-000000000001','2026-12-31')$$);
select pg_temp.refused('ritiro personale in un giorno speciale della casa rifiutato', $$insert into public.home_waste_days(home_id,type,rule_id,on_date) values ('10000000-0000-0000-0000-000000000001','extra','71000000-0000-0000-0000-000000000009','2026-12-31')$$);
select pg_temp.refused('ritiro della casa in un giorno speciale personale rifiutato', $$insert into public.home_waste_days(type,rule_id,on_date) values ('extra','71000000-0000-0000-0000-000000000001','2026-12-31')$$);
select pg_temp.refused('spostare un giorno speciale su un ritiro personale rifiutato', $$update public.home_waste_days set rule_id='71000000-0000-0000-0000-000000000009' where id='72000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('cambiare il tipo del giorno speciale rifiutato', $$update public.home_waste_days set type='extra' where id='72000000-0000-0000-0000-000000000001'$$);
select pg_temp.refused('spostare un ritiro in un altro spazio rifiutato', $$update public.home_waste_rules set home_id=null where id='71000000-0000-0000-0000-000000000001'$$);
select pg_temp.works('ingombranti fatti', $$update public.home_waste_days set done=true where id='72000000-0000-0000-0000-000000000002'$$);
-- Preferenze: ora della sera tra le 17 e le 23
select pg_temp.works('avviso alle 21', $$insert into public.user_alert_preferences(user_id,waste_hour) values ('00000000-0000-0000-0000-00000000000a',21) on conflict (user_id) do update set waste_hour=21$$);
select pg_temp.refused('avviso alle 9 rifiutato', $$update public.user_alert_preferences set waste_hour=9 where user_id='00000000-0000-0000-0000-00000000000a'$$);
insert into results select 'notifiche della differenziata accese di solito',
 (select push_waste from public.user_alert_preferences where user_id='00000000-0000-0000-0000-00000000000a');
-- Limite: 30 ritiri per spazio (il personale è il primo).
select pg_temp.works('altri 29 ritiri personali', $$insert into public.home_waste_rules(kind,weekdays) select 'residual','{1}' from generate_series(1,29)$$);
select pg_temp.refused('il 31° ritiro rifiutato', $$insert into public.home_waste_rules(kind,weekdays) values ('residual','{2}')$$);

-- ===== B (sola lettura) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'lettore vede ritiri e giorni speciali della casa, non quelli personali di A',
 (select count(*) from public.home_waste_rules where home_id='10000000-0000-0000-0000-000000000001')=4
 and (select count(*) from public.home_waste_days where home_id='10000000-0000-0000-0000-000000000001')=3
 and (select count(*) from public.home_waste_rules where home_id is null)=0;
select pg_temp.refused('lettore non aggiunge ritiri', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','paper','{3}')$$);
create temp table touched(n int); grant all on touched to authenticated;
with x as (update public.home_waste_rules set notes='cambiato' where id='71000000-0000-0000-0000-000000000001' returning 1) insert into touched select count(*) from x;
with x as (delete from public.home_waste_days where home_id='10000000-0000-0000-0000-000000000001' returning 1) insert into touched select count(*) from x;
insert into results select 'lettore non cambia né cancella', (select sum(n) from touched)=0;

-- ===== C (editor) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.works('editor aggiunge un ritiro in più del vetro', $$insert into public.home_waste_days(home_id,type,rule_id,on_date) values ('10000000-0000-0000-0000-000000000001','extra','71000000-0000-0000-0000-000000000003','2026-12-31')$$);
select pg_temp.works('editor cambia i giorni dell''organico', $$update public.home_waste_rules set weekdays='{1,5}' where id='71000000-0000-0000-0000-000000000002'$$);

-- ===== D (estranea) =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'estranea non vede niente',
 (select count(*) from public.home_waste_rules)=0 and (select count(*) from public.home_waste_days)=0;
select pg_temp.refused('estranea non scrive nella casa', $$insert into public.home_waste_rules(home_id,kind,weekdays) values ('10000000-0000-0000-0000-000000000001','paper','{1}')$$);
select pg_temp.refused('estranea non scrive a nome di A', $$insert into public.home_waste_rules(user_id,kind,weekdays) values ('00000000-0000-0000-0000-00000000000a','paper','{1}')$$);

reset role;
insert into results select 'avvisi di tipo «waste» accettati',
 exists(select 1 from pg_constraint where conname='user_alerts_kind_check' and pg_get_constraintdef(oid) like '%waste%');
insert into results select 'anonimi senza permessi; funzioni interne non eseguibili',
 not has_table_privilege('anon','public.home_waste_rules','select') and not has_table_privilege('anon','public.home_waste_days','select')
 and not has_function_privilege('authenticated','private.v79_limit()','execute')
 and not has_function_privilege('authenticated','private.v79_reference_guard()','execute');
-- Cancellare un ritiro cancella i suoi giorni speciali; la casa cancellata porta via tutto.
delete from public.home_waste_rules where id='71000000-0000-0000-0000-000000000001';
insert into results select 'ritiro cancellato con il suo spostamento',
 (select count(*) from public.home_waste_days where id='72000000-0000-0000-0000-000000000001')=0
 and (select count(*) from public.home_waste_days where type='skip' and home_id='10000000-0000-0000-0000-000000000001')=1;
delete from public.homes where id='10000000-0000-0000-0000-000000000001';
insert into results select 'casa cancellata: ritiri e giorni speciali via',
 (select count(*) from public.home_waste_rules where home_id is not null)=0 and (select count(*) from public.home_waste_days)=0;
select test, case when ok then 'ok' else 'NO' end from results;
select count(*) filter (where not ok) as falliti from results;
