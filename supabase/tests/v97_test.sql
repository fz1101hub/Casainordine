-- Prova locale di migrate_v97_audit_natale.sql: i casi trovati dall'audit indipendente del 25 dicembre 2026.
-- a = proprietaria, b ed e = editor, c = lettore, d = estraneo.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-0000-0000-00000000000'||x)::uuid, x||'@x.it', now() from unnest(array['a','b','c','d','e']) x;
insert into public.homes(id,name,owner_id) values ('10000000-0000-0000-0000-000000000001','Casa prova','00000000-0000-0000-0000-00000000000a'),('10000000-0000-0000-0000-000000000002','Casa due','00000000-0000-0000-0000-00000000000a');
insert into public.home_members(home_id,user_id,email,role) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','a@x.it','owner'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','b@x.it','editor'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000e','e@x.it','editor'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','c@x.it','viewer'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','a@x.it','owner') on conflict do nothing;
create or replace function pg_temp.me(x text) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-00000000000'||x,'role','authenticated','email',x||'@x.it')::text, false)$$;
create temp table results(n serial, test text, ok boolean); create temp table kept(k text primary key, v text);
grant all on results, kept to authenticated, anon, service_role; grant usage on sequence results_n_seq to authenticated, anon, service_role;
create or replace function pg_temp.refused(label text, stmt text, why text default null) returns void language plpgsql as $$
begin execute stmt; insert into results(test,ok) values (label, false);
exception when others then insert into results(test,ok) values (label || case when why is not null and sqlerrm !~ why then ' — rifiutata per altro: ' || sqlerrm else '' end, why is null and (sqlstate = '42501' or sqlstate not like '42%') or sqlerrm ~ why); end $$;
create or replace function pg_temp.works(label text, stmt text) returns void language plpgsql as $$
begin execute stmt; insert into results(test,ok) values (label, true);
exception when others then insert into results(test,ok) values (label || ' — ' || sqlerrm, false); end $$;
create or replace function pg_temp.bin(tab text, rid uuid) returns uuid language sql security definer as $$ select id from public.home_recycle_bin where source_table=tab and record_id=rid and restored_at is null $$;
\set H '''10000000-0000-0000-0000-000000000001'''
set role authenticated;

-- ===== 1. Registro =====
select pg_temp.me('b');
insert into public.home_occasions(id,home_id,kind,name,month,day,about_user) values ('20000000-0000-0000-0000-000000000001',:H,'birthday','Anna',3,3,'00000000-0000-0000-0000-00000000000a');
insert into public.home_gifts(id,occasion_id,title) values ('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Orologio a sorpresa');
delete from public.home_gifts where id='20000000-0000-0000-0000-000000000002';
select pg_temp.works('regalo rimesso', $$select public.v20_restore_deleted(pg_temp.bin('home_gifts','20000000-0000-0000-0000-000000000002'))$$);
insert into public.health_people(id,home_id,name) values ('20000000-0000-0000-0000-000000000003',:H,'Nonna');
insert into public.health_therapies(id,person_id,name,times,start_on) values ('20000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000003','Xeplion 100 mg',array['08:00']::time[],'2027-01-01');
delete from public.health_therapies where id='20000000-0000-0000-0000-000000000004';
select pg_temp.me('a');
insert into results(test,ok) select 'il festeggiato non legge il regalo nel registro', count(*)=2 and bool_and(summary='Idea regalo') from public.home_audit_log where source_table='home_gifts';
insert into results(test,ok) select 'il registro non dice il nome della medicina', count(*)=1 and bool_and(summary='Terapia') from public.home_audit_log where source_table='health_therapies';

-- ===== 2. Inviti =====
insert into kept select 'uno', public.invite_home_member(:H,'d@x.it','editor');
insert into kept select 'due', public.invite_home_member(:H,'d@x.it','viewer');
insert into results(test,ok) select 'un invito nuovo sostituisce il precedente', count(*)=1 from public.home_invites where email='d@x.it';
select pg_temp.me('d');
select pg_temp.refused('il primo link non vale più', $$select public.accept_home_invite((select v from kept where k='uno'))$$, 'scaduto');
select pg_temp.works('il secondo sì', $$select public.accept_home_invite((select v from kept where k='due'))$$);
reset role; insert into public.home_invites(home_id,email,role,token_hash,expires_at,created_by) values (:H,'d@x.it','editor',encode(sha256(repeat('a',64)::bytea),'hex'),now()+interval '1 day','00000000-0000-0000-0000-00000000000a'); set role authenticated;
select pg_temp.me('a'); select public.remove_home_member(:H,'00000000-0000-0000-0000-00000000000d');
insert into results(test,ok) select 'tolto dalla casa: gli inviti rimasti si chiudono', count(*)=0 from public.home_invites where email='d@x.it' and claimed_at is null;
select pg_temp.me('d'); select pg_temp.refused('e non rientra', $$select public.accept_home_invite(repeat('a',64))$$, 'scaduto');

-- ===== 3. Affitti =====
select pg_temp.me('a');
insert into public.home_leases(id,home_id,property_label,tenant_email,start_on) values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','Bilocale','d@x.it','2027-01-01'),('30000000-0000-0000-0000-000000000002',null,'Box','d@x.it','2027-01-01');
insert into public.home_lease_reports(id,lease_id,kind,notes) values ('30000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000001','check_in','lavabo buono'),('30000000-0000-0000-0000-000000000012','30000000-0000-0000-0000-000000000002','check_in','box vuoto');
select pg_temp.me('d'); select public.v49_accept_lease('30000000-0000-0000-0000-000000000001'), public.v49_accept_lease('30000000-0000-0000-0000-000000000002');
insert into kept select 'letto', updated_at::text from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011';
select pg_sleep(0.01); select pg_temp.me('a');
select pg_temp.works('la firma del locatore', $$select public.v49_sign_report('30000000-0000-0000-0000-000000000011',(select v::timestamptz from kept where k='letto'))$$);
insert into results(test,ok) select 'una firma non cambia la data del testo', updated_at::text=(select v from kept where k='letto') from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011';
update public.home_lease_reports set notes='lavabo rotto' where id='30000000-0000-0000-0000-000000000011'; select public.v49_sign_report('30000000-0000-0000-0000-000000000011');
select pg_temp.me('d');
select pg_temp.refused('non si firma un testo cambiato nel frattempo', $$select public.v49_sign_report('30000000-0000-0000-0000-000000000011',(select v::timestamptz from kept where k='letto'))$$, 'cambiato');
insert into results(test,ok) select 'e la firma non c''è', tenant_signed_at is null from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011';
select pg_temp.works('riletto, si firma', $$select public.v49_sign_report('30000000-0000-0000-0000-000000000011',(select updated_at from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011'))$$);
select pg_temp.me('e'); select pg_temp.refused('un estraneo non firma', $$select public.v49_sign_report('30000000-0000-0000-0000-000000000011')$$);
select pg_temp.me('a');
select pg_temp.refused('un verbale firmato da entrambi non si elimina', $$delete from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011'$$, 'non si elimina');
select pg_temp.refused('nemmeno eliminando il contratto', $$delete from public.home_leases where id='30000000-0000-0000-0000-000000000001'$$, 'non si elimina');
select pg_temp.refused('casa con un contratto attivo', $$select public.delete_home('10000000-0000-0000-0000-000000000002','Casa due')$$, 'attivo');
update public.home_leases set status='ended' where id='30000000-0000-0000-0000-000000000001';
select pg_temp.works('contratto finito: la casa si elimina', $$select public.delete_home('10000000-0000-0000-0000-000000000002','Casa due')$$);
insert into results(test,ok) select 'e il verbale la segue', count(*)=0 from public.home_lease_reports where id='30000000-0000-0000-0000-000000000011';

-- ===== 4. Bacheca nel cestino =====
select pg_temp.me('b');
insert into public.home_notes(id,home_id,body) values ('40000000-0000-0000-0000-000000000001',:H,'PIN 4471');
select pg_temp.me('c'); insert into public.home_note_reads(note_id) values ('40000000-0000-0000-0000-000000000001');
select pg_temp.me('e'); insert into public.home_note_reads(note_id) values ('40000000-0000-0000-0000-000000000001');
select pg_temp.me('b'); delete from public.home_notes where id='40000000-0000-0000-0000-000000000001';
insert into results(test,ok) select 'chi l''ha eliminato lo vede nel cestino', count(*)=1 from public.home_recycle_bin where source_table='home_notes';
select pg_temp.me('c'); insert into results(test,ok) select 'il lettore no', count(*)=0 from public.home_recycle_bin where source_table='home_notes';
insert into results(test,ok) select 'il resto del cestino sì', count(*)>0 from public.home_recycle_bin;
select pg_temp.me('e'); insert into results(test,ok) select 'un altro editor no', count(*)=0 from public.home_recycle_bin where source_table='home_notes';
select pg_temp.refused('e non può rimetterlo', $$select public.v20_restore_deleted(pg_temp.bin('home_notes','40000000-0000-0000-0000-000000000001'))$$, 'negato');
select pg_temp.me('a'); insert into results(test,ok) select 'la proprietaria sì', count(*)=1 from public.home_recycle_bin where source_table='home_notes';

-- ===== 5. Link delle vacanze =====
select pg_temp.me('b');
insert into public.home_vacation_plans(id,home_id,title,starts_on,ends_on) values ('50000000-0000-0000-0000-000000000001',:H,'Mare','2027-08-01','2027-08-10');
select public.v21_create_vacation_share('50000000-0000-0000-0000-000000000001','Chiavi dalla vicina',24) is not null as creato;
select pg_temp.me('a'); select public.v21_create_vacation_share('50000000-0000-0000-0000-000000000001','Testo della proprietaria',24) is not null as creato;
select public.change_home_member_role(:H,'00000000-0000-0000-0000-00000000000b','viewer');
reset role; insert into results(test,ok) select 'chi può solo leggere non ha più link aperti; quello della proprietaria resta', string_agg(shared_text,'|')='Testo della proprietaria' from public.home_vacation_shares; set role authenticated;
select public.change_home_member_role(:H,'00000000-0000-0000-0000-00000000000b','editor');

-- ===== 6. Carte regalo =====
insert into public.home_cards(id,home_id,kind,title,amount_cents) values ('60000000-0000-0000-0000-000000000001',:H,'gift','Libri',5000);
select pg_temp.me('d');
select pg_temp.refused('estraneo, importo oltre il saldo: nessun indizio', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('60000000-0000-0000-0000-000000000001',5001,'2027-01-01')$$, 'Accesso negato');
select pg_temp.refused('estraneo, importo nel saldo: la stessa risposta', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('60000000-0000-0000-0000-000000000001',1,'2027-01-01')$$, 'Accesso negato');
select pg_temp.me('b'); select pg_temp.works('un editor la usa', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('60000000-0000-0000-0000-000000000001',1000,'2027-01-01')$$);
select pg_temp.refused('ma non oltre il saldo', $$insert into public.home_card_uses(card_id,amount_cents,on_date) values ('60000000-0000-0000-0000-000000000001',4001,'2027-01-01')$$, 'saldo');

-- ===== 8, 9. Bollette =====
insert into public.utilities(id,home_id,category,supplier,frequency,estimated_amount,billing_day,next_due_date) values ('70000000-0000-0000-0000-000000000001',:H,'Luce','Enel','monthly',50,20,'2027-01-20');
select pg_temp.me('a');
select pg_temp.works('la bolletta di Anna cita l''utenza di Bruno', $$insert into public.bills(id,home_id,title,supplier,category,amount,due_date,utility_id) values ('70000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','Luce gennaio','Enel','Luce',50,'2027-01-20','70000000-0000-0000-0000-000000000001')$$);
insert into public.home_documents(id,home_id,name,mime_type,file_size,sha256,storage_path,bill_id) values ('70000000-0000-0000-0000-000000000003',:H,'luce.pdf','application/pdf',10,repeat('a',64),'00000000-0000-0000-0000-00000000000a/luce.pdf','70000000-0000-0000-0000-000000000002');
insert into public.payment_receipts(id,home_id,bill_id,document_id,paid_on,amount,reference) values ('70000000-0000-0000-0000-000000000004',:H,'70000000-0000-0000-0000-000000000002','70000000-0000-0000-0000-000000000003','2027-01-15',50,'CRO 123');
select pg_temp.me('b'); insert into public.bill_security_reviews(home_id,bill_id,sender) values (:H,'70000000-0000-0000-0000-000000000002','x@enel.it');
reset role; select set_config('app.confirming_receipt','yes',false); update public.payment_receipts set status='confirmed',confirmed_by='00000000-0000-0000-0000-00000000000e',confirmed_at=now() where id='70000000-0000-0000-0000-000000000004'; select set_config('app.confirming_receipt','',false);
create temp table before_bill as select (select to_jsonb(b) from public.bills b where id='70000000-0000-0000-0000-000000000002') as bill, (select to_jsonb(r) from public.payment_receipts r) as receipt, (select to_jsonb(r) from public.bill_security_reviews r) as review; grant select on before_bill to authenticated;
set role authenticated; select pg_temp.me('b');
delete from public.bills where id='70000000-0000-0000-0000-000000000002';
insert into results(test,ok) select 'bolletta eliminata: via anche la ricevuta', (select count(*) from public.payment_receipts)=0 and (select bill_id is null from public.home_documents where id='70000000-0000-0000-0000-000000000003');
insert into results(test,ok) select 'una riga sola nel registro', count(*)=1 from public.home_audit_log where source_table='bills' and action='DELETE';
select pg_temp.works('annulla la bolletta', $$select public.v20_restore_deleted(pg_temp.bin('bills','70000000-0000-0000-0000-000000000002'))$$);
insert into results(test,ok) select 'torna com''era, con autore e utenza', to_jsonb(b)=bill from public.bills b, before_bill where b.id='70000000-0000-0000-0000-000000000002';
insert into results(test,ok) select 'con la ricevuta confermata', (select to_jsonb(r) from public.payment_receipts r)=receipt from before_bill;
insert into results(test,ok) select 'il controllo del mittente', (select to_jsonb(r) from public.bill_security_reviews r)=review from before_bill;
insert into results(test,ok) select 'e il documento collegato', bill_id='70000000-0000-0000-0000-000000000002' from public.home_documents where id='70000000-0000-0000-0000-000000000003';
select pg_temp.refused('una ricevuta confermata a mano resta vietata', $$insert into public.payment_receipts(home_id,bill_id,paid_on,amount,status) values ('10000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000002','2027-01-15',50,'confirmed')$$, 'conferma protetta');
-- Una voce messa nel cestino prima della v97 ha solo la bolletta.
delete from public.bills where id='70000000-0000-0000-0000-000000000002'; reset role; update public.home_recycle_bin set snapshot=snapshot-'receipts'-'reviews'-'document_links' where source_table='bills'; set role authenticated;
select pg_temp.works('anche una bolletta eliminata prima della v97 torna', $$select public.v20_restore_deleted(pg_temp.bin('bills','70000000-0000-0000-0000-000000000002'))$$);
insert into public.utilities(id,category,supplier,frequency,estimated_amount,billing_day,next_due_date) values ('70000000-0000-0000-0000-000000000009','Gas','Eni','monthly',50,20,'2027-01-20');
select pg_temp.me('d'); select pg_temp.refused('l''utenza personale di un altro non si cita', $$insert into public.bills(title,supplier,category,amount,due_date,utility_id) values ('X','Eni','Gas',1,'2027-01-20','70000000-0000-0000-0000-000000000009')$$, 'casa diversa');
-- Utenza eliminata: la bolletta resta.
select pg_temp.me('a'); delete from public.utilities where id='70000000-0000-0000-0000-000000000001';
insert into results(test,ok) select 'utenza eliminata: la bolletta resta, senza collegamento', utility_id is null from public.bills where id='70000000-0000-0000-0000-000000000002';

-- ===== 10, 11. Turni e paghette =====
insert into public.home_allowances(id,home_id,name,amount_cents,every,day,next_on) values ('80000000-0000-0000-0000-000000000001',:H,'Leo',500,'week',5,(now() at time zone 'Europe/Rome')::date),('80000000-0000-0000-0000-000000000002',:H,'Mia',500,'week',5,(now() at time zone 'Europe/Rome')::date);
insert into public.home_chores(id,home_id,title,every_days,next_on,people,turn,reward_cents) values ('80000000-0000-0000-0000-000000000003',:H,'Piatti',7,'2027-01-01','[{"name":"Leo"},{"name":"Bruno","user_id":"00000000-0000-0000-0000-00000000000b"}]',0,150);
insert into results(test,ok) select 'primo «Fatto»', (public.v80_chore_done('80000000-0000-0000-0000-000000000003','2027-01-01','2027-01-01'))->>'next_on'='2027-01-08';
insert into results(test,ok) select 'secondo «Fatto» sulla pagina vecchia: già fatta da Leo', r->>'already'='true' and r->>'by'='Leo' from (select public.v80_chore_done('80000000-0000-0000-0000-000000000003','2027-01-01','2027-01-01') r) x;
insert into results(test,ok) select 'un turno solo e un compenso solo', (select turn=1 and next_on='2027-01-08' from public.home_chores) and (select count(*) from public.home_chore_log)=1 and (select count(*) from public.home_allowance_entries where kind='chore')=1;
insert into results(test,ok) select 'le versioni vecchie dell''app funzionano ancora', (public.v80_chore_done(target=>'80000000-0000-0000-0000-000000000003',day=>'2027-01-08'))->>'next_on'='2027-01-15';
reset role; alter table public.home_allowance_entries disable trigger all; insert into public.home_allowance_entries(allowance_id,kind,amount_cents,on_date) select '80000000-0000-0000-0000-000000000001','extra',1,'2020-01-01' from generate_series(1,5000); alter table public.home_allowance_entries enable trigger all;
set role service_role; select set_config('request.jwt.claims','{"role":"service_role"}',false);
insert into results(test,ok) select 'il registro pieno di Leo non ferma la paghetta di Mia', public.v89_allowance_credit(null,null,true)=1;
reset role; insert into results(test,ok) select 'quella di Leo resta da segnare', (select next_on from public.home_allowances where name='Leo')=(now() at time zone 'Europe/Rome')::date and (select next_on from public.home_allowances where name='Mia')>(now() at time zone 'Europe/Rome')::date;

-- ===== 14. Obiettivi e cessione della casa =====
set role authenticated; select pg_temp.me('a');
insert into public.home_savings_goals(id,home_id,label,target_amount,current_amount,deadline) values ('90000000-0000-0000-0000-000000000001',:H,'Vacanze',1000,350.5,'2027-12-31');
insert into results(test,ok) select 'si aggiunge a quello che c''è', public.v97_add_saving('90000000-0000-0000-0000-000000000001',100)=450.5;
select pg_temp.me('b'); insert into results(test,ok) select 'anche da un''altra pagina', public.v97_add_saving('90000000-0000-0000-0000-000000000001',50)=500.5;
select pg_temp.me('c'); insert into results(test,ok) select 'chi può solo leggere non aggiunge', public.v97_add_saving('90000000-0000-0000-0000-000000000001',50) is null;
select pg_temp.me('b'); select pg_temp.refused('un editor non cede la casa', $$select public.v97_transfer_home('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b')$$, 'Solo il proprietario');
select pg_temp.me('a'); select pg_temp.refused('non a un estraneo', $$select public.v97_transfer_home('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000d')$$, 'già parte');
select pg_temp.works('la proprietaria cede la casa a Elena', $$select public.v97_transfer_home('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000e')$$);
insert into results(test,ok) select 'un proprietario solo', (select owner_id::text from public.homes where id=:H) like '%e' and (select string_agg(right(user_id::text,1)||role,',' order by user_id) from public.home_members where home_id=:H)='aeditor,beditor,cviewer,eowner';
select pg_temp.works('chi ha ceduto la casa può uscire', $$select public.leave_home('10000000-0000-0000-0000-000000000001')$$);

-- ===== 7, 10, 12, 13. Chi esce ed elimina l'account =====
reset role; select set_config('request.jwt.claims','',false);
insert into public.home_chores(id,home_id,user_id,title,every_days,next_on,people,turn) values ('a0000000-0000-0000-0000-000000000001',:H,'00000000-0000-0000-0000-00000000000b','Bagno',7,'2027-01-01','[{"name":"Bruno","user_id":"00000000-0000-0000-0000-00000000000b"},{"name":"Elena","user_id":"00000000-0000-0000-0000-00000000000e"}]',0);
set role authenticated; select pg_temp.me('b');
insert into public.home_tax_items(home_id,tax_year,category,description,amount_cents,source,source_id) values (:H,2026,'other','Luce',5000,'bill','70000000-0000-0000-0000-000000000002');
insert into public.home_contracts(id,home_id,supplier,service,renewal_on) values ('a0000000-0000-0000-0000-000000000002',:H,'Fibra','Internet','2027-05-01');
insert into public.home_decisions(id,home_id,title) values ('a0000000-0000-0000-0000-000000000004',:H,'Tende nuove');
insert into public.home_decision_votes(decision_id,user_id,choice) values ('a0000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-00000000000b','yes');
select pg_temp.me('e'); delete from public.home_contracts where id='a0000000-0000-0000-0000-000000000002'; delete from public.bills where id='70000000-0000-0000-0000-000000000002';
select pg_temp.me('b'); select pg_temp.works('Bruno esce', $$select public.leave_home('10000000-0000-0000-0000-000000000001')$$);
reset role;
insert into results(test,ok) select 'nel turno resta il nome, senza account', people='[{"name":"Bruno"},{"name":"Elena","user_id":"00000000-0000-0000-0000-00000000000e"}]'::jsonb from public.home_chores where id='a0000000-0000-0000-0000-000000000001';
select set_config('request.jwt.claims','',false);
select pg_temp.works('ed elimina l''account', $$delete from auth.users where id='00000000-0000-0000-0000-00000000000b'$$);
insert into results(test,ok) select 'la faccenda e la voce del 730 passano a chi ha la casa', (select right(user_id::text,1) from public.home_chores where id='a0000000-0000-0000-0000-000000000001')='e' and (select right(user_id::text,1) from public.home_tax_items)='e';
insert into results(test,ok) select 'il suo voto resta', count(*)=1 from public.home_decision_votes;
set role authenticated; select pg_temp.me('e');
insert into results(test,ok) select '«Fatto» sul turno di chi non c''è più', (public.v80_chore_done('a0000000-0000-0000-0000-000000000001','2027-01-01'))->>'log_id' is not null;
select pg_temp.works('torna il contratto scritto da chi non c''è più', $$select public.v20_restore_deleted(pg_temp.bin('home_contracts','a0000000-0000-0000-0000-000000000002'))$$);
reset role; delete from auth.users where id='00000000-0000-0000-0000-00000000000c'; set role authenticated; select pg_temp.me('e');
select pg_temp.works('torna il messaggio, senza il «letto» di chi non c''è più', $$select public.v20_restore_deleted(pg_temp.bin('home_notes','40000000-0000-0000-0000-000000000001'))$$);
insert into results(test,ok) select 'un solo «letto», di chi c''è', count(*)=1 and bool_and(right(user_id::text,1)='e') from public.home_note_reads;
reset role; insert into storage.objects(bucket_id,name,owner,metadata,created_at) values ('lease-files','30000000-0000-0000-0000-000000000001/foto.jpg',null,'{}',now()-interval '3 days');
insert into results(test,ok) select 'foto di un verbale che non c''è più', (select string_agg(name,',') from public.v97_orphan_lease_files())='30000000-0000-0000-0000-000000000001/foto.jpg' and not has_function_privilege('authenticated','public.v97_orphan_lease_files(integer)','execute');
select test, case when ok then 'ok' else 'NO' end from results order by n;
select count(*) filter (where ok is not true) as falliti from results;
