-- Prova locale di migrate_v133_compiti_posti_gruppi.sql.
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


set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('un figlio', $q$insert into public.home_students(id,user_id,home_id,name) values ('b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Luca')$q$);
select pg_temp.works('un compito', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values ('b2000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','2027-01-15','Storia','Pagina 12')$q$);
select pg_temp.refused('senza testo', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','2027-01-15','Storia','  ')$q$);
select pg_temp.refused('a nome di un altro', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','2027-01-15','Storia','Pagina 12')$q$);
select pg_temp.works('fatto', $q$update public.home_homework set done_on='2027-01-14', title='Pagina 12 e 13' where id='b2000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('ma non cambia figlio', $q$update public.home_homework set student_id='b1000000-0000-0000-0000-000000000001' where id='b2000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('una stanza', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values ('b3000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001',null,'room','Cantina')$q$);
select pg_temp.works('un armadio nella stanza', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values ('b3000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','b3000000-0000-0000-0000-000000000001','furniture','Armadio')$q$);
select pg_temp.works('una scatola nell''armadio', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values ('b3000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','b3000000-0000-0000-0000-000000000002','box','Natale')$q$);
select pg_temp.refused('la stanza dentro la sua scatola', $q$update public.home_places set parent_id='b3000000-0000-0000-0000-000000000003' where id='b3000000-0000-0000-0000-000000000001'$q$);
select pg_temp.refused('un posto dentro sé stesso', $q$update public.home_places set parent_id='b3000000-0000-0000-0000-000000000003' where id='b3000000-0000-0000-0000-000000000003'$q$);
select pg_temp.refused('un tipo che non esiste', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001',null,'luna','X')$q$);
select pg_temp.works('un posto privato', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values ('b3000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-00000000000b',null,null,'box','Mio')$q$);
select pg_temp.refused('non si mescolano gli spazi', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','b3000000-0000-0000-0000-000000000004','box','X')$q$);
select pg_temp.works('una cosa nella scatola', $q$insert into public.home_things(id,user_id,home_id,place_id,name) values ('b4000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','b3000000-0000-0000-0000-000000000003','Presepe')$q$);
select pg_temp.works('una senza posto', $q$insert into public.home_things(id,user_id,home_id,place_id,name) values ('b4000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001',null,'Trapano')$q$);
select pg_temp.refused('una cosa in un posto di un altro spazio', $q$insert into public.home_things(id,user_id,home_id,place_id,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','b3000000-0000-0000-0000-000000000004','X')$q$);
select pg_temp.works('si sposta', $q$update public.home_things set place_id='b3000000-0000-0000-0000-000000000002', moved_on='2027-01-02' where id='b4000000-0000-0000-0000-000000000002'$q$);
select pg_temp.works('un evento importato', $q$insert into public.home_events(user_id,home_id,title,on_date,source_uid) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Saggio','2027-02-01','abc@google.com')$q$);
select pg_temp.works('un gruppo', $q$insert into public.home_groups(id,user_id,home_id,title,people) values ('b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Montagna','[{"id":"a","name":"Anna","ours":true},{"id":"b","name":"Bea"},{"id":"c","name":"Carlo"}]')$q$);
select pg_temp.refused('due persone con lo stesso codice', $q$insert into public.home_groups(id,user_id,home_id,title,people) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Montagna','[{"id":"a","name":"Anna"},{"id":"a","name":"Bea"}]')$q$);
select pg_temp.refused('una persona senza nome', $q$insert into public.home_groups(id,user_id,home_id,title,people) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Montagna','[{"id":"a","name":" "}]')$q$);
select pg_temp.refused('un gruppo senza persone', $q$insert into public.home_groups(id,user_id,home_id,title,people) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Montagna','[]')$q$);
select pg_temp.works('una spesa per tutti', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values ('b6000000-0000-0000-0000-000000000001','b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'a','{"a":1,"b":1,"c":1}')$q$);
select pg_temp.works('soldi restituiti', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values ('b6000000-0000-0000-0000-000000000002','b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','transfer','Cena','2027-01-10',3000,'b','{"a":1}')$q$);
select pg_temp.refused('paga uno che non c''è', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'z','{"a":1,"b":1,"c":1}')$q$);
select pg_temp.refused('per uno che non c''è', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'a','{"z":1}')$q$);
select pg_temp.refused('una quota sotto zero', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'a','{"b":-1}')$q$);
select pg_temp.refused('una quota che non è un numero', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'a','{"b":"due"}')$q$);
select pg_temp.refused('per nessuno', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',9000,'a','{}')$q$);
select pg_temp.refused('zero euro', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','cost','Cena','2027-01-10',0,'a','{"a":1,"b":1,"c":1}')$q$);
select pg_temp.refused('chi ha una spesa non si toglie', $q$update public.home_groups set people='[{"id":"a","name":"Anna"},{"id":"b","name":"Bea"}]' where id='b5000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('ma si aggiunge e si rinomina', $q$update public.home_groups set people='[{"id":"a","name":"Anna R."},{"id":"b","name":"Bea"},{"id":"c","name":"Carlo"},{"id":"d","name":"Dino"}]', closed_on='2027-01-20' where id='b5000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('un foglietto su: meal', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','x','meal','b1000000-0000-0000-0000-000000000001',null,'x')$q$);
select pg_temp.works('un foglietto su: event', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','x','event','b1000000-0000-0000-0000-000000000001',null,'x')$q$);
select pg_temp.works('e quelli di prima', $q$insert into public.home_notes(user_id,home_id,author,body,about,about_id,about_on,about_label) values ('00000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','x','lesson','b1000000-0000-0000-0000-000000000001',null,'x')$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'chi legge soltanto vede', (select count(*)=1 from public.home_homework) and (select count(*)=3 from public.home_places) and (select count(*)=2 from public.home_things) and (select count(*)=1 from public.home_groups) and (select count(*)=2 from public.home_group_costs);
select pg_temp.refused('ma non scrive compiti', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','2027-01-15','Storia','Pagina 12')$q$);
select pg_temp.refused('né posti', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001',null,'box','X')$q$);
select pg_temp.refused('né cose', $q$insert into public.home_things(id,user_id,home_id,place_id,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001',null,'X')$q$);
select pg_temp.refused('né gruppi', $q$insert into public.home_groups(id,user_id,home_id,title,people) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001','Montagna','[{"id":"a","name":"Anna","ours":true},{"id":"b","name":"Bea"},{"id":"c","name":"Carlo"}]')$q$);
select pg_temp.refused('né spese', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','cost','Cena','2027-01-10',9000,'a','{"a":1,"b":1,"c":1}')$q$);
with x as (update public.home_homework set title='x' returning 1) insert into results select 'né cambia un compito', count(*)=0 from x;
with x as (update public.home_group_costs set title='x' returning 1) insert into results select 'né una spesa', count(*)=0 from x;
with x as (delete from public.home_things returning 1) insert into results select 'né elimina una cosa', count(*)=0 from x;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'chi non è della casa non vede niente', (select count(*)=0 from public.home_homework) and (select count(*)=0 from public.home_places) and (select count(*)=0 from public.home_things) and (select count(*)=0 from public.home_groups) and (select count(*)=0 from public.home_group_costs);
select pg_temp.refused('né scrive', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000d','cost','Cena','2027-01-10',9000,'a','{"a":1,"b":1,"c":1}')$q$);
select pg_temp.refused('né un compito', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000d','2027-01-15','Storia','Pagina 12')$q$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('si elimina l''armadio', $q$delete from public.home_places where id='b3000000-0000-0000-0000-000000000002'$q$);
insert into results select 'le cose restano senza posto, la scatola fuori', (select place_id is null from public.home_things where id='b4000000-0000-0000-0000-000000000002') and (select parent_id is null from public.home_places where id='b3000000-0000-0000-0000-000000000003');
select pg_temp.works('«Annulla»: l''armadio torna', $q$select pg_temp.undo('home_places','b3000000-0000-0000-0000-000000000002')$q$);
insert into results select 'con le sue cose e la sua scatola', (select place_id='b3000000-0000-0000-0000-000000000002' from public.home_things where id='b4000000-0000-0000-0000-000000000002') and (select parent_id='b3000000-0000-0000-0000-000000000002' from public.home_places where id='b3000000-0000-0000-0000-000000000003') and (select parent_id='b3000000-0000-0000-0000-000000000001' from public.home_places where id='b3000000-0000-0000-0000-000000000002');
select pg_temp.works('si elimina una cosa', $q$delete from public.home_things where id='b4000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('e il suo posto', $q$delete from public.home_places where id='b3000000-0000-0000-0000-000000000003'$q$);
select pg_temp.works('«Annulla»: la cosa torna senza posto', $q$select pg_temp.undo('home_things','b4000000-0000-0000-0000-000000000001')$q$);
insert into results select 'perché il posto non c''è più', (select place_id is null from public.home_things where id='b4000000-0000-0000-0000-000000000001');
select pg_temp.works('si elimina il gruppo', $q$delete from public.home_groups where id='b5000000-0000-0000-0000-000000000001'$q$);
insert into results select 'con le sue spese', (select count(*)=0 from public.home_group_costs);
select pg_temp.works('«Annulla»: il gruppo torna', $q$select pg_temp.undo('home_groups','b5000000-0000-0000-0000-000000000001')$q$);
insert into results select 'con le spese', (select count(*)=2 and sum(amount_cents)=12000 from public.home_group_costs);
select pg_temp.works('si elimina una spesa', $q$delete from public.home_group_costs where id='b6000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: la spesa torna', $q$select pg_temp.undo('home_group_costs','b6000000-0000-0000-0000-000000000001')$q$);
select pg_temp.works('si elimina un compito', $q$delete from public.home_homework where id='b2000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: il compito torna', $q$select pg_temp.undo('home_homework','b2000000-0000-0000-0000-000000000001')$q$);
select pg_temp.works('si elimina il figlio', $q$delete from public.home_students where id='b1000000-0000-0000-0000-000000000001'$q$);
select pg_temp.works('«Annulla»: il figlio torna', $q$select pg_temp.undo('home_students','b1000000-0000-0000-0000-000000000001')$q$);
insert into results select 'con i suoi compiti', (select count(*)=1 and bool_and(title='Pagina 12 e 13' and done_on='2027-01-14') from public.home_homework where student_id='b1000000-0000-0000-0000-000000000001');
set role anon;
select pg_temp.refused('senza accesso niente: home_homework', $q$select 1 from public.home_homework$q$);
select pg_temp.refused('senza accesso niente: home_places', $q$select 1 from public.home_places$q$);
select pg_temp.refused('senza accesso niente: home_things', $q$select 1 from public.home_things$q$);
select pg_temp.refused('senza accesso niente: home_groups', $q$select 1 from public.home_groups$q$);
select pg_temp.refused('senza accesso niente: home_group_costs', $q$select 1 from public.home_group_costs$q$);
reset role;
insert into results select 'le regole di prima ci sono ancora', private.v88_bin_config('home_meetings') is not null and private.v88_bin_config('home_students') #>> '{children,2,table}' = 'home_student_events' and private.v88_bin_config('home_students')::text ~ 'home_break_plans';
do $$ begin insert into public.home_homework(student_id,created_by,due_on,title) select 'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','2027-01-15','c'||g from generate_series(1,1999) g; insert into public.home_places(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','p'||g from generate_series(1,398) g; insert into public.home_things(user_id,home_id,name) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','t'||g from generate_series(1,3998) g; insert into public.home_groups(user_id,home_id,title,people) select '00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','g'||g,'[{"id":"a","name":"A"}]' from generate_series(1,59) g; insert into public.home_group_costs(group_id,created_by,on_date,amount_cents,paid_by,shares) select 'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','2027-01-15',100,'a','{"a":1}' from generate_series(1,998); end $$;
select pg_temp.refused('al massimo 2000 compiti', $q$insert into public.home_homework(id,student_id,created_by,due_on,subject,title) values (gen_random_uuid(),'b1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','2027-01-15','Storia','Pagina 12')$q$);
select pg_temp.refused('al massimo 400 posti', $q$insert into public.home_places(id,user_id,home_id,parent_id,kind,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001',null,'box','X')$q$);
select pg_temp.refused('al massimo 4000 cose', $q$insert into public.home_things(id,user_id,home_id,place_id,name) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001',null,'X')$q$);
select pg_temp.refused('al massimo 60 gruppi', $q$insert into public.home_groups(id,user_id,home_id,title,people) values (gen_random_uuid(),'00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Montagna','[{"id":"a","name":"Anna","ours":true},{"id":"b","name":"Bea"},{"id":"c","name":"Carlo"}]')$q$);
select pg_temp.refused('al massimo 1000 spese', $q$insert into public.home_group_costs(id,group_id,created_by,kind,title,on_date,amount_cents,paid_by,shares) values (gen_random_uuid(),'b5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','cost','Cena','2027-01-10',9000,'a','{"a":1,"b":1,"c":1}')$q$);
select pg_temp.works('si elimina la casa', $$delete from public.homes where id='10000000-0000-0000-0000-000000000001'$$);
insert into results select 'non resta niente', (select count(*)=0 from public.home_homework) and (select count(*)=0 from public.home_places where home_id is not null) and (select count(*)=0 from public.home_things where home_id is not null) and (select count(*)=0 from public.home_groups) and (select count(*)=0 from public.home_group_costs);
select test, case when ok then 'ok' else 'NO' end from results;
