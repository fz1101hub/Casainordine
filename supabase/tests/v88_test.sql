-- Prova locale di migrate_v88_annulla_dappertutto.sql.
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
grant all on results to authenticated;
create or replace function pg_temp.refused(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, false);
exception when others then insert into results values (label || case when sqlstate like '42%' and sqlstate <> '42501' then ' — errore della prova, non un rifiuto: ' || sqlstate || ' ' || sqlerrm else '' end, sqlstate = '42501' or sqlstate not like '42%'); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results values (label, true);
exception when others then insert into results values (label || ' — ' || sqlerrm, false); end $$;
-- «Annulla»: la voce del cestino di questa riga, ripristinata.
create or replace function pg_temp.undo(tab text, rid uuid) returns uuid language sql as $$
 select public.v20_restore_deleted((select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null))$$;

-- ===== Le regole coprono ogni chiave esterna =====
-- Righe che se ne vanno in cascata o che perdono il collegamento: tutte in private.v88_bin_config, tranne
-- quelle lasciate fuori apposta.
create temp table fks as
 select k.conrelid::regclass::text as tab, a.attname::text as col, k.confrelid::regclass::text as target, k.confdeltype as how
 from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1]
 where k.contype='f' and k.confdeltype in ('c','n') and private.v88_bin_config(k.confrelid::regclass::text) is not null;
create temp table left_out(tab text, col text, why text);
insert into left_out values
 ('home_vacation_shares','plan_id','il link pubblico di una vacanza eliminata non deve tornare valido da solo'),
 ('home_guide_links','guide_id','i link di una guida eliminata non devono tornare validi da soli'),
 ('home_custody_links','custody_id','i link di un calendario eliminato non devono tornare validi da soli'),
 ('home_professional_notes','professional_id','note private: passano da public.home_recycle_bin_notes'),
 -- Dalla v97 anche le bollette: i registri degli invii non servono a una bolletta che torna.
 ('reminders','bill_id','promemoria già dato: se serve si rifà'),('push_delivery_log','bill_id','registro degli invii'),('reminder_email_log','bill_id','registro degli invii');
insert into results
 select 'regole: ogni riga in cascata è conservata' || coalesce(' — mancano: ' || string_agg(f.tab||'.'||f.col, ', '), ''), count(*)=0 from fks f
 where f.how='c' and not exists(select 1 from left_out l where l.tab=f.tab and l.col=f.col)
  and not exists(select 1 from jsonb_array_elements(coalesce(private.v88_bin_config(f.target)->'children','[]')) c where c->>'table'=f.tab and c->>'key'=f.col);
insert into results
 select 'regole: ogni collegamento perso si ritrova' || coalesce(' — mancano: ' || string_agg(f.tab||'.'||f.col, ', '), ''), count(*)=0 from fks f
 where f.how='n' and not exists(select 1 from jsonb_array_elements(coalesce(private.v88_bin_config(f.target)->'links','[]')) c where c->>'table'=f.tab and c->>'column'=f.col);
-- Anche al secondo livello: le righe di una terapia o di una visita, quando se ne va la persona.
insert into results
 select 'regole: secondo livello completo' || coalesce(' — mancano: ' || string_agg(f.tab||'.'||f.col, ', '), ''), count(*)=0
 from (select k.conrelid::regclass::text as tab, a.attname::text as col, k.confrelid::regclass::text as target from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1] where k.contype='f' and k.confdeltype='c') f
 join (select distinct c as rule from pg_constraint k, jsonb_array_elements(coalesce(private.v88_bin_config(k.confrelid::regclass::text)->'children','[]')) c) r on r.rule->>'table'=f.target
 where not exists(select 1 from jsonb_array_elements(coalesce(r.rule->'children','[]')) c where c->>'table'=f.tab and c->>'key'=f.col);
insert into results
 select 'ogni tabella con le regole ha il trigger ed è ammessa nel cestino' || coalesce(' — ' || string_agg(t.relname, ', '), ''), count(*)=0
 from pg_class t join pg_namespace n on n.oid=t.relnamespace and n.nspname='public'
 where t.relkind='r' and private.v88_bin_config(t.relname::text) is not null
  and (not exists(select 1 from pg_trigger g where g.tgrelid=t.oid and g.tgname='v83_to_bin')
   or (select pg_get_constraintdef(oid) from pg_constraint where conname='home_recycle_bin_source_table_check') not like '%''' || t.relname || '''%');
insert into results select 'le funzioni interne non si possono chiamare', not has_function_privilege('authenticated','private.v88_put(text,jsonb,jsonb,uuid)','execute')
 and not has_function_privilege('authenticated','private.v88_pack(jsonb,jsonb)','execute') and not has_function_privilege('authenticated','private.v88_clean_links(text,jsonb)','execute')
 and not has_table_privilege('authenticated','public.home_recycle_bin_notes','select');

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');

-- ===== Salute: persona, terapie, dosi, visite, spese e 730 =====
select pg_temp.works('scorte, persona, terapia, dosi, visita, spesa e voce del 730', $$
 insert into public.home_stock_items(id,home_id,name,unit,quantity,threshold) values ('a1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Compresse','pcs',20,5);
 insert into public.health_people(id,home_id,name) values ('a2000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Nonna Rosa');
 insert into public.health_therapies(id,person_id,kind,name,times,start_on,stock_item_id,stock_use) values ('a3000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001','medicine','Pressione','{08:00}','2026-12-01','a1000000-0000-0000-0000-000000000001',1);
 insert into public.health_doses(id,therapy_id,due_at,status,done_at) values ('a4000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000001','2026-12-01T08:00Z','taken','2026-12-01T08:05Z');
 insert into public.health_appointments(id,person_id,kind,title,on_date) values ('a5000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001','visit','Cardiologo','2027-01-10');
 insert into public.health_expenses(id,person_id,spent_on,kind,description,amount_cents,payment_method,appointment_id) values ('a6000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001','2026-12-10','visit','Visita cardiologica',12000,'traceable','a5000000-0000-0000-0000-000000000001');
 insert into public.home_tax_items(id,home_id,tax_year,category,description,amount_cents,paid_on,payment_method,source,source_id) values ('a7000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',2026,'medical','Visita cardiologica',12000,'2026-12-10','traceable','health_expense','a6000000-0000-0000-0000-000000000001')$$);
delete from public.health_people where id='a2000000-0000-0000-0000-000000000001';
insert into results select 'persona tolta: se ne va tutto, una sola voce nel cestino', (select count(*) from public.health_people)+(select count(*) from public.health_therapies)+(select count(*) from public.health_doses)+(select count(*) from public.health_appointments)+(select count(*) from public.health_expenses)+(select count(*) from public.home_tax_items)=0
 and (select count(*) from public.home_recycle_bin)=1;
insert into results select 'persona nel registro con il suo nome', (select summary from public.home_audit_log where source_table='health_people' and action='DELETE')='Nonna Rosa';
select pg_temp.works('annulla: torna la persona', $$select pg_temp.undo('health_people','a2000000-0000-0000-0000-000000000001')$$);
insert into results select 'con terapia, dose, visita, spesa e 730 com''erano',
 exists(select 1 from public.health_therapies where id='a3000000-0000-0000-0000-000000000001' and person_id='a2000000-0000-0000-0000-000000000001' and stock_item_id='a1000000-0000-0000-0000-000000000001' and created_by='00000000-0000-0000-0000-00000000000a')
 and exists(select 1 from public.health_doses where id='a4000000-0000-0000-0000-000000000001' and status='taken')
 and exists(select 1 from public.health_expenses where id='a6000000-0000-0000-0000-000000000001' and appointment_id='a5000000-0000-0000-0000-000000000001')
 and exists(select 1 from public.home_tax_items where id='a7000000-0000-0000-0000-000000000001' and source_id='a6000000-0000-0000-0000-000000000001' and home_id='10000000-0000-0000-0000-000000000001');
insert into results select 'ripristino nel registro', exists(select 1 from public.home_audit_log where source_table='health_people' and action='RESTORE' and summary='Nonna Rosa');

-- Una visita: la spesa resta senza collegamento e lo ritrova.
delete from public.health_appointments where id='a5000000-0000-0000-0000-000000000001';
insert into results select 'visita tolta: la spesa resta senza collegamento', (select appointment_id is null from public.health_expenses where id='a6000000-0000-0000-0000-000000000001');
insert into results select 'la visita nel cestino sta nello spazio della sua persona', exists(select 1 from public.home_recycle_bin where source_table='health_appointments' and home_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-00000000000a');
select pg_temp.works('annulla: torna la visita', $$select pg_temp.undo('health_appointments','a5000000-0000-0000-0000-000000000001')$$);
insert into results select 'e la spesa è di nuovo collegata', (select appointment_id='a5000000-0000-0000-0000-000000000001' from public.health_expenses where id='a6000000-0000-0000-0000-000000000001');

-- Una spesa in detrazione porta con sé la voce del 730.
delete from public.health_expenses where id='a6000000-0000-0000-0000-000000000001';
insert into results select 'spesa tolta: via anche dal 730', (select count(*) from public.home_tax_items)=0;
select pg_temp.works('annulla: torna la spesa', $$select pg_temp.undo('health_expenses','a6000000-0000-0000-0000-000000000001')$$);
insert into results select 'con la voce del 730', (select count(*) from public.home_tax_items where source='health_expense')=1;
insert into results select 'il registro non dice quale spesa sanitaria (v97)', (select count(*) from public.home_audit_log where source_table='health_expenses' and summary='Spesa sanitaria')=2 and not exists(select 1 from public.home_audit_log where summary='Visita cardiologica');

-- Terapia tolta e poi via anche la persona: prima si ripristina la persona.
delete from public.health_therapies where id='a3000000-0000-0000-0000-000000000001';
delete from public.health_people where id='a2000000-0000-0000-0000-000000000001';
select pg_temp.refused('una terapia non torna senza la sua persona', $$select pg_temp.undo('health_therapies','a3000000-0000-0000-0000-000000000001')$$);
select pg_temp.works('prima la persona, poi la terapia', $$select pg_temp.undo('health_people','a2000000-0000-0000-0000-000000000001'); select pg_temp.undo('health_therapies','a3000000-0000-0000-0000-000000000001')$$);
insert into results select 'la terapia torna con le sue dosi', (select count(*) from public.health_doses where therapy_id='a3000000-0000-0000-0000-000000000001')=1;

-- ===== Scorte: tornano i collegamenti di terapie, animali e piante =====
select pg_temp.works('animale e pianta che usano la scorta', $$
 insert into public.home_pets(id,home_id,name,species,food_stock_item_id) values ('b1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Fido','dog','a1000000-0000-0000-0000-000000000001');
 insert into public.home_pet_tasks(id,pet_id,kind,title,stock_item_id) values ('b2000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001','antiparasitic','Antiparassitario','a1000000-0000-0000-0000-000000000001');
 insert into public.home_pet_log(id,pet_id,task_id,done_on,kind,title) values ('b3000000-0000-0000-0000-000000000001','b1000000-0000-0000-0000-000000000001','b2000000-0000-0000-0000-000000000001','2026-12-01','antiparasitic','Antiparassitario');
 insert into public.home_garden_plants(id,home_id,name,kind) values ('b4000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Limone','fruit');
 insert into public.home_garden_tasks(id,plant_id,kind,title,months,stock_item_id) values ('b5000000-0000-0000-0000-000000000001','b4000000-0000-0000-0000-000000000001','fertilize','Concime','{3}','a1000000-0000-0000-0000-000000000001');
 insert into public.home_garden_log(id,plant_id,task_id,done_on,kind,title) values ('b6000000-0000-0000-0000-000000000001','b4000000-0000-0000-0000-000000000001','b5000000-0000-0000-0000-000000000001','2026-12-01','fertilize','Concime')$$);
delete from public.home_stock_items where id='a1000000-0000-0000-0000-000000000001';
insert into results select 'scorta tolta: i collegamenti si svuotano', (select stock_item_id is null from public.health_therapies) and (select food_stock_item_id is null from public.home_pets) and (select stock_item_id is null from public.home_pet_tasks) and (select stock_item_id is null from public.home_garden_tasks);
select pg_temp.works('annulla: torna la scorta', $$select pg_temp.undo('home_stock_items','a1000000-0000-0000-0000-000000000001')$$);
insert into results select 'e tutti e quattro i collegamenti', (select stock_item_id is not null from public.health_therapies) and (select food_stock_item_id is not null from public.home_pets) and (select stock_item_id is not null from public.home_pet_tasks) and (select stock_item_id is not null from public.home_garden_tasks);

-- ===== Animali e piante =====
delete from public.home_pet_tasks where id='b2000000-0000-0000-0000-000000000001';
insert into results select 'voce del piano tolta: il registro resta', (select task_id is null from public.home_pet_log);
select pg_temp.works('annulla: torna la voce del piano', $$select pg_temp.undo('home_pet_tasks','b2000000-0000-0000-0000-000000000001')$$);
insert into results select 'e il registro la ritrova', (select task_id='b2000000-0000-0000-0000-000000000001' from public.home_pet_log);
delete from public.home_pets where id='b1000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna l''animale', $$select pg_temp.undo('home_pets','b1000000-0000-0000-0000-000000000001')$$);
insert into results select 'con piano e registro', (select count(*) from public.home_pet_tasks)=1 and (select task_id is not null from public.home_pet_log);

reset role;
insert into public.home_documents(id,user_id,home_id,name,storage_path,mime_type,file_size) values
 ('b7000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','limone.jpg','00000000-0000-0000-0000-00000000000a/1.jpg','image/jpeg',10),
 ('b7000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','limone2.jpg','00000000-0000-0000-0000-00000000000a/2.jpg','image/jpeg',10);
set role authenticated;
select pg_temp.works('due foto della pianta', $$insert into public.home_garden_photos(id,plant_id,log_id,document_id) values
 ('b8000000-0000-0000-0000-000000000001','b4000000-0000-0000-0000-000000000001','b6000000-0000-0000-0000-000000000001','b7000000-0000-0000-0000-000000000001'),
 ('b8000000-0000-0000-0000-000000000002','b4000000-0000-0000-0000-000000000001',null,'b7000000-0000-0000-0000-000000000002')$$);
delete from public.home_garden_log where id='b6000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna la riga del registro della pianta', $$select pg_temp.undo('home_garden_log','b6000000-0000-0000-0000-000000000001')$$);
insert into results select 'con la sua foto', (select log_id is not null from public.home_garden_photos where id='b8000000-0000-0000-0000-000000000001');
delete from public.home_garden_plants where id='b4000000-0000-0000-0000-000000000001';
delete from public.home_documents where id='b7000000-0000-0000-0000-000000000002';
select pg_temp.works('annulla: torna la pianta', $$select pg_temp.undo('home_garden_plants','b4000000-0000-0000-0000-000000000001')$$);
insert into results select 'con interventi, registro e la sola foto che ha ancora il file', (select count(*) from public.home_garden_tasks)=1 and (select task_id is not null from public.home_garden_log)
 and (select string_agg(id::text,',') from public.home_garden_photos)='b8000000-0000-0000-0000-000000000001';

-- ===== Rate, documenti, automazioni, 730 =====
select pg_temp.works('impegno con due rate, una pagata e una nel 730', $$
 insert into public.payment_plans(id,home_id,title,kind) values ('c1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Mensa','school');
 insert into public.payment_installments(id,plan_id,label,due_on,amount_cents,paid_on,paid_cents) values ('c2000000-0000-0000-0000-000000000001','c1000000-0000-0000-0000-000000000001','Gennaio','2027-01-10',9000,'2026-12-20',9000),('c2000000-0000-0000-0000-000000000002','c1000000-0000-0000-0000-000000000001','Febbraio','2027-02-10',9000,null,null);
 insert into public.home_tax_items(id,home_id,tax_year,category,description,amount_cents,payment_method,source,source_id) values ('c3000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',2026,'school','Mensa gennaio',9000,'traceable','installment','c2000000-0000-0000-0000-000000000001')$$);
delete from public.payment_plans where id='c1000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna l''impegno', $$select pg_temp.undo('payment_plans','c1000000-0000-0000-0000-000000000001')$$);
insert into results select 'con le rate, pagata compresa', (select count(*) from public.payment_installments)=2 and (select paid_cents from public.payment_installments where id='c2000000-0000-0000-0000-000000000001')=9000;
delete from public.home_tax_items where id='c3000000-0000-0000-0000-000000000001';
delete from public.payment_installments where id='c2000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna la voce del 730 anche senza la sua rata', $$select pg_temp.undo('home_tax_items','c3000000-0000-0000-0000-000000000001')$$);
insert into results select 'come voce scritta a mano', (select source='manual' and source_id is null from public.home_tax_items where id='c3000000-0000-0000-0000-000000000001');
insert into results select 'la rata ha il suo nome nel registro', exists(select 1 from public.home_audit_log where source_table='payment_installments' and action='DELETE' and summary='Gennaio');
select pg_temp.works('annulla: torna la rata', $$select pg_temp.undo('payment_installments','c2000000-0000-0000-0000-000000000001')$$);
select pg_temp.works('documento di famiglia e automazione', $$
 insert into public.family_documents(id,home_id,holder,kind,expires_on) values ('c4000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Bruno','passport','2027-05-01');
 insert into public.home_automations(id,home_id,kind,name,days_before) values ('c5000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','contract_renewal','Promemoria',30)$$);
delete from public.family_documents; delete from public.home_automations;
select pg_temp.works('annulla: tornano documento e automazione', $$select pg_temp.undo('family_documents','c4000000-0000-0000-0000-000000000001'); select pg_temp.undo('home_automations','c5000000-0000-0000-0000-000000000001')$$);
insert into results select 'con la loro scadenza', (select expires_on from public.family_documents)='2027-05-01' and (select count(*) from public.home_automations)=1;

-- ===== Lavori e professionisti, con le note private =====
select pg_temp.works('professionista, lavoro, preventivo e spesa', $$
 insert into public.home_professionals(id,home_id,name,trade) values ('d1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Ditta Verdi','plumber');
 insert into public.home_professional_notes(professional_id,note) values ('d1000000-0000-0000-0000-000000000001','Nota di A');
 insert into public.home_projects(id,home_id,title) values ('d2000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Bagno');
 insert into public.home_project_phases(id,project_id,title) values ('d3000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','Demolizione');
 insert into public.home_project_quotes(id,project_id,professional_id,amount) values ('d4000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001',3000);
 insert into public.home_project_expenses(id,project_id,quote_id,description,amount) values ('d5000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','d4000000-0000-0000-0000-000000000001','Acconto',1000)$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.works('B scrive la sua nota e toglie il professionista', $$insert into public.home_professional_notes(professional_id,note) values ('d1000000-0000-0000-0000-000000000001','Nota di B'); delete from public.home_professionals where id='d1000000-0000-0000-0000-000000000001'$$);
insert into results select 'il preventivo tiene il nome di chi l''ha fatto', (select professional_id is null and supplier='Ditta Verdi' from public.home_project_quotes);
insert into results select 'nel cestino non c''è nessuna nota privata', (select count(*) from public.home_recycle_bin where source_table='home_professionals' and snapshot::text ilike '%nota di%')=0;
select pg_temp.refused('nessuno legge le note messe da parte', $$select * from public.home_recycle_bin_notes$$);
select pg_temp.works('annulla: torna il professionista', $$select pg_temp.undo('home_professionals','d1000000-0000-0000-0000-000000000001')$$);
insert into results select 'B ritrova la sua nota e non vede quella di A', (select string_agg(note,',') from public.home_professional_notes)='Nota di B';
insert into results select 'e il preventivo il suo professionista', (select professional_id='d1000000-0000-0000-0000-000000000001' from public.home_project_quotes);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into results select 'A ritrova la sua', (select string_agg(note,',') from public.home_professional_notes)='Nota di A';
delete from public.home_project_quotes where id='d4000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna il preventivo', $$select pg_temp.undo('home_project_quotes','d4000000-0000-0000-0000-000000000001')$$);
insert into results select 'nel cestino il preventivo ha il nome del professionista', (select snapshot->>'label' from public.home_recycle_bin where source_table='home_project_quotes')='Ditta Verdi';
insert into results select 'con la spesa collegata', (select quote_id is not null from public.home_project_expenses);
delete from public.home_projects where id='d2000000-0000-0000-0000-000000000001';
select pg_temp.works('annulla: torna il lavoro', $$select pg_temp.undo('home_projects','d2000000-0000-0000-0000-000000000001')$$);
insert into results select 'con fasi, preventivi e spese', (select count(*) from public.home_project_phases)=1 and (select professional_id is not null from public.home_project_quotes) and (select quote_id is not null from public.home_project_expenses);

-- ===== Utenze, traslochi, vacanze =====
select pg_temp.works('utenza con una bolletta, trasloco con un passo, vacanza con un link', $$
 insert into public.utilities(id,user_id,home_id,supplier,category,frequency,billing_day,next_due_date) values ('e1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Enel','Luce','monthly',10,'2027-01-10');
 insert into public.bills(id,user_id,home_id,title,supplier,amount,due_date,utility_id) values ('e2000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Luce','Enel',50,'2027-01-10','e1000000-0000-0000-0000-000000000001');
 insert into public.home_move_plans(id,home_id,title,move_on) values ('e3000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Trasloco','2027-03-01');
 insert into public.home_move_steps(id,home_id,plan_id,title) values ('e4000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000001','Volture');
 insert into public.home_vacation_plans(id,home_id,title,starts_on,ends_on) values ('e5000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Mare','2027-07-01','2027-07-15')$$);
reset role;
insert into public.home_vacation_shares(plan_id,user_id,home_id,token_hash,shared_text,expires_at) values ('e5000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001',repeat('a',64),'Piante',now()+interval '7 days');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from public.utilities; delete from public.home_move_plans; delete from public.home_vacation_plans;
insert into results select 'una sola riga di registro per ogni eliminazione', (select max(n) from (select count(*) n from public.home_audit_log where action='DELETE' and source_table in ('utilities','home_move_plans','home_vacation_plans') group by record_id) x)=1;
select pg_temp.works('annulla di un altro della casa: tornano tutte e tre', $$select pg_temp.undo('utilities','e1000000-0000-0000-0000-000000000001'); select pg_temp.undo('home_move_plans','e3000000-0000-0000-0000-000000000001'); select pg_temp.undo('home_vacation_plans','e5000000-0000-0000-0000-000000000001')$$);
insert into results select 'la bolletta ritrova la sua utenza, che resta di chi l''aveva scritta', (select utility_id is not null from public.bills) and (select user_id='00000000-0000-0000-0000-00000000000a' from public.utilities);
insert into results select 'il trasloco i suoi passi', (select count(*) from public.home_move_steps)=1;
reset role;
insert into results select 'il link pubblico della vacanza non torna', (select count(*) from public.home_vacation_shares)=0;
set role authenticated;

-- ===== Idee regalo nascoste e voci dei collaboratori =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('ricorrenza di B con un''idea regalo, collaboratore con le ore', $$
 insert into public.home_occasions(id,home_id,kind,name,day,month,about_user) values ('f1000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','birthday','Bruno',5,3,'00000000-0000-0000-0000-00000000000b');
 insert into public.home_gifts(id,occasion_id,title) values ('f2000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','Orologio');
 insert into public.home_workers(id,home_id,name) values ('f3000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Maria');
 insert into public.home_worker_entries(id,worker_id,kind,on_date,hours) values ('f4000000-0000-0000-0000-000000000001','f3000000-0000-0000-0000-000000000001','hours','2026-12-01',4);
 delete from public.home_gifts; delete from public.home_worker_entries$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into results select 'B non vede nel cestino l''idea regalo per lui', (select count(*) from public.home_recycle_bin where source_table='home_gifts')=0 and (select count(*) from public.home_recycle_bin where source_table='home_worker_entries')=1;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('annulla: tornano idea regalo e ore', $$select pg_temp.undo('home_gifts','f2000000-0000-0000-0000-000000000001'); select pg_temp.undo('home_worker_entries','f4000000-0000-0000-0000-000000000001')$$);

-- ===== Chi può =====
delete from public.home_pet_log;
create temp table binned as select id from public.home_recycle_bin where source_table='home_pet_log' and restored_at is null;
grant all on binned to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into results select 'C (sola lettura) vede la voce', (select count(*) from public.home_recycle_bin where source_table='home_pet_log')=1;
select pg_temp.refused('ma non la ripristina', $$select public.v20_restore_deleted((select id from binned))$$);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into results select 'D (fuori) non vede il cestino della casa', (select count(*) from public.home_recycle_bin)=0;
select pg_temp.refused('e non ripristina', $$select public.v20_restore_deleted((select id from binned))$$);

-- ===== Account cancellato: note e autori =====
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.home_professionals where id='d1000000-0000-0000-0000-000000000001';
reset role;
insert into results select 'le note messe da parte sono due', (select count(*) from public.home_recycle_bin_notes)=2;
select set_config('request.jwt.claims','',false);
delete from auth.users where id='00000000-0000-0000-0000-00000000000b';
insert into results select 'con l''account se ne va la sua nota', (select count(*) from public.home_recycle_bin_notes)=1;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.works('e il professionista torna con la nota di chi c''è ancora', $$select pg_temp.undo('home_professionals','d1000000-0000-0000-0000-000000000001')$$);

-- ===== Cancellare una casa o un account con tutto collegato =====
-- Prima della v88 un preventivo con il professionista, una foto del lavoro o una scorta usata per un animale
-- fermavano la cancellazione («Progetto non trovato», «Animale non trovato»).
reset role;
create or replace function pg_temp.fill(h uuid) returns void language plpgsql as $$
declare doc uuid := gen_random_uuid(); prof uuid := gen_random_uuid(); proj uuid := gen_random_uuid(); quote uuid := gen_random_uuid(); stock uuid := gen_random_uuid();
 pet uuid := gen_random_uuid(); ptask uuid := gen_random_uuid(); plant uuid := gen_random_uuid(); gtask uuid := gen_random_uuid(); glog uuid := gen_random_uuid();
 person uuid := gen_random_uuid(); app uuid := gen_random_uuid(); plan uuid := gen_random_uuid(); condo uuid := gen_random_uuid(); meeting uuid := gen_random_uuid(); asset uuid := gen_random_uuid(); prop uuid := gen_random_uuid(); util uuid := gen_random_uuid(); bill uuid := gen_random_uuid();
begin
 insert into public.home_documents(id,home_id,name,storage_path,mime_type,file_size) values (doc,h,'f.jpg',auth.uid()||'/'||doc||'.jpg','image/jpeg',10);
 insert into public.home_properties(id,home_id,label) values (prop,h,'Mare');
 insert into public.home_professionals(id,home_id,name,trade) values (prof,h,'Ditta Neri','plumber');
 insert into public.home_projects(id,home_id,title) values (proj,h,'Tetto');
 insert into public.home_project_quotes(id,project_id,professional_id,amount,document_id) values (quote,proj,prof,10,doc);
 insert into public.home_project_expenses(project_id,quote_id,description,amount,document_id) values (proj,quote,'Acconto',10,doc);
 insert into public.home_project_photos(project_id,document_id) values (proj,doc);
 insert into public.home_stock_items(id,home_id,name) values (stock,h,'Compresse');
 insert into public.home_pets(id,home_id,name,species,food_stock_item_id) values (pet,h,'Micio','cat',stock);
 insert into public.home_pet_tasks(id,pet_id,title,stock_item_id) values (ptask,pet,'Antiparassitario',stock);
 insert into public.home_pet_log(pet_id,task_id,done_on,title,document_id) values (pet,ptask,'2026-12-01','Fatto',doc);
 insert into public.home_garden_plants(id,home_id,name) values (plant,h,'Limone');
 insert into public.home_garden_tasks(id,plant_id,title,months,stock_item_id) values (gtask,plant,'Concime','{3}',stock);
 insert into public.home_garden_log(id,plant_id,task_id,done_on,title) values (glog,plant,gtask,'2026-12-01','Concime');
 insert into public.home_garden_photos(plant_id,log_id,document_id) values (plant,glog,doc);
 insert into public.health_people(id,home_id,name) values (person,h,'Nonna');
 insert into public.health_therapies(person_id,kind,name,times,start_on,stock_item_id,stock_use) values (person,'medicine','Pressione','{08:00}','2026-12-01',stock,1);
 insert into public.health_appointments(id,person_id,title,on_date) values (app,person,'Cardiologo','2027-01-10');
 insert into public.health_expenses(person_id,spent_on,description,amount_cents,appointment_id) values (person,'2026-12-10','Visita',100,app);
 insert into public.payment_plans(id,home_id,title) values (plan,h,'Facciata');
 insert into public.home_condos(id,home_id,name) values (condo,h,'Aurora');
 insert into public.home_condo_meetings(id,home_id,condo_id,first_on,document_id) values (meeting,h,condo,'2027-01-20',doc);
 insert into public.home_condo_decisions(home_id,condo_id,meeting_id,kind,title,decided_on,plan_id) values (h,condo,meeting,'work','Facciata','2027-01-21',plan);
 insert into public.maintenance_assets(id,home_id,name,property_id) values (asset,h,'Caldaia',prop);
 insert into public.maintenance_events(home_id,asset_id,description,done_on,professional_id,document_id) values (h,asset,'Controllo','2026-12-01',prof,doc);
 insert into public.home_inventory_items(home_id,name,asset_id,document_id,property_id) values (h,'TV',asset,doc,prop);
 insert into public.utilities(id,home_id,supplier,category,frequency,billing_day,next_due_date,property_id) values (util,h,'Enel','Luce','monthly',10,'2027-01-10',prop);
 insert into public.bills(id,home_id,title,supplier,amount,due_date,utility_id,property_id) values (bill,h,'Luce','Enel',5,'2027-01-10',util,prop);
 insert into public.payment_receipts(home_id,bill_id,document_id,paid_on,amount) values (h,bill,doc,'2026-12-20',5);
 insert into public.home_tax_items(home_id,tax_year,category,description,amount_cents,payment_method,source,source_id,document_id) values (h,2026,'medical','Visita',100,'traceable','bill',bill,doc);
 insert into public.home_contracts(home_id,supplier,service,renewal_on,property_id,document_id) values (h,'Enel','Luce','2027-05-01',prop,doc);
end $$;
select set_config('request.jwt.claims','',false);
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000e','e@x.it');
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000002','Altra','00000000-0000-0000-0000-00000000000e');
insert into public.home_members(home_id,user_id,email,role) values ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000e','e@x.it','owner') on conflict do nothing;
set role authenticated; select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.works('casa e spazio personale con tutto collegato', $$select pg_temp.fill('10000000-0000-0000-0000-000000000002'); select pg_temp.fill(null)$$);
select pg_temp.works('la casa si cancella', $$select public.delete_home('10000000-0000-0000-0000-000000000002','Altra')$$);
reset role;
insert into results select 'e non riempie il cestino', (select count(*) from public.home_recycle_bin where home_id='10000000-0000-0000-0000-000000000002' or user_id='00000000-0000-0000-0000-00000000000e')=0;
insert into results select 'lo spazio personale è rimasto', (select count(*) from public.home_projects where user_id='00000000-0000-0000-0000-00000000000e')=1;
select set_config('request.jwt.claims','',false);
select pg_temp.works('l''account si cancella', $$delete from auth.users where id='00000000-0000-0000-0000-00000000000e'$$);
insert into results select 'senza lasciare niente', (select count(*) from public.home_projects where user_id='00000000-0000-0000-0000-00000000000e')=0 and (select count(*) from public.home_recycle_bin where user_id='00000000-0000-0000-0000-00000000000e')=0;
select test, case when ok then 'ok' else 'NO' end from results;
