-- Casa in Ordine: «Annulla» anche per inventario, obiettivi di risparmio e avvisi pagoPA (6 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v77_annulla_spese.sql. Rieseguibile.
--
-- Le tre tabelle hanno già il trigger di registro v20_audit_changes e nessuna riga collegata in
-- cascata: basta aggiungerle all'elenco del cestino e a v20_restore_deleted. Riferimenti tolti nel
-- frattempo (immobile, oggetto, documento, bolletta) restano vuoti; un avviso pagoPA registrato di
-- nuovo con lo stesso codice non si duplica. Le funzioni sono quelle della v77 con solo queste
-- aggiunte; nessun controllo degli autori su queste tabelle (le regole di accesso valgono già).

begin;

alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets',
  'home_inventory_items','home_savings_goals','pagopa_notices'));

create or replace function public.v20_audit_changes() returns trigger
language plpgsql security definer set search_path='' as $function$
declare r jsonb;uid uuid;house uuid;record_uuid uuid; description text;
begin
 -- v4.1: durante il passaggio dei dati di un ex membro non si scrive una riga per ogni voce.
 if coalesce(current_setting('casa.ex_membro', true), '') <> '' then return null; end if;
 r=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 -- Home expenses/shopping use created_by and have no user_id; keep the initiator as owner metadata.
 uid=coalesce((r->>'user_id')::uuid,(r->>'created_by')::uuid,(select auth.uid()));
 house=(r->>'home_id')::uuid;
 record_uuid=(r->>'id')::uuid;
 -- v6.9: le schede SOS possono contenere dove sono chiavi e cassaforte: nel registro solo «Scheda SOS».
 description=case when tg_table_name='home_emergency_cards' then 'Scheda SOS'
  else left(coalesce(r->>'title',r->>'label',r->>'supplier',r->>'name',r->>'meter_name',r->>'creditor_name','Elemento'),180) end;
 if uid is null then return null;end if;
 -- Cancellazione a cascata di un account o di una casa: il registro verrebbe a sua volta
 -- cancellato, e scriverlo farebbe fallire l'intera cancellazione.
 if not exists(select 1 from auth.users u where u.id=uid) then return null;end if;
 if house is not null and not exists(select 1 from public.homes h where h.id=house) then return null;end if;
 insert into public.home_audit_log(user_id,home_id,actor_id,source_table,record_id,action,summary)
 values(uid,house,(select auth.uid()),tg_table_name,record_uuid,tg_op,description);
 -- v7.5: anche le bollette vanno nel cestino (per «Annulla» e per lo Storico); v7.6: anche contratti
 -- e letture del contatore; v7.8: inventario, obiettivi di risparmio e avvisi pagoPA. I veicoli, le
 -- spese e gli oggetti delle manutenzioni ci vanno con le righe collegate dai trigger «before delete».
 if tg_op='DELETE' and tg_table_name in ('house_tasks','home_shopping','bills','home_contracts','meter_readings',
   'home_inventory_items','home_savings_goals','pagopa_notices') then
  insert into public.home_recycle_bin(user_id,home_id,source_table,record_id,snapshot,deleted_by)
  values(uid,house,tg_table_name,record_uuid,r,(select auth.uid()))
  on conflict(source_table,record_id) do update set deleted_at=now(),restored_at=null,snapshot=excluded.snapshot,deleted_by=excluded.deleted_by;
 end if;
 return null;
end $function$;

create or replace function public.v20_restore_deleted(target_id uuid) returns uuid
language plpgsql security definer set search_path='' as $function$
declare entry public.home_recycle_bin%rowtype; item jsonb; bill public.bills; task public.house_tasks;
 contract public.home_contracts; reading public.meter_readings; vehicle public.home_vehicles; deadline public.home_vehicle_deadlines;
 utility public.utilities; part jsonb;
 expense public.home_expenses; share public.home_expense_shares; asset public.maintenance_assets; event public.maintenance_events;
 plan public.home_replacement_plans; inventory public.home_inventory_items; goal public.home_savings_goals;
 notice public.pagopa_notices;
begin
 select * into entry from public.home_recycle_bin where id=target_id and restored_at is null and deleted_at>now()-interval '30 days' for update;
 if not found then raise exception 'Elemento non più recuperabile';end if;
 if not private.v19_can_edit(entry.user_id,entry.home_id) then raise exception 'Accesso negato';end if;
 item=entry.snapshot;
 if entry.source_table='house_tasks' then
  -- v7.5: tutte le colonne (prima si perdeva a chi era assegnata).
  task := jsonb_populate_record(null::public.house_tasks, item);
  task.id := entry.record_id; task.user_id := entry.user_id; task.home_id := entry.home_id;
  task.created_at := coalesce(task.created_at, now());
  insert into public.house_tasks select task.*;
 elsif entry.source_table='home_shopping' then
  insert into public.home_shopping(id,home_id,title,quantity,checked,created_by,created_at)
   values(entry.record_id,entry.home_id,item->>'title',coalesce(item->>'quantity','1'),coalesce((item->>'checked')::boolean,false),entry.user_id,coalesce((item->>'created_at')::timestamptz,now()));
 elsif entry.source_table='bills' then
  -- v7.5: la bolletta com'era. Utenza o immobile tolti nel frattempo: il collegamento resta vuoto.
  bill := jsonb_populate_record(null::public.bills, item);
  bill.id := entry.record_id; bill.user_id := entry.user_id; bill.home_id := entry.home_id;
  bill.created_at := coalesce(bill.created_at, now());
  if bill.utility_id is not null and not exists(select 1 from public.utilities u where u.id=bill.utility_id) then bill.utility_id := null; end if;
  if bill.property_id is not null and not exists(select 1 from public.home_properties p where p.id=bill.property_id) then bill.property_id := null; end if;
  perform set_config('casa.ripristino','yes',true);
  insert into public.bills select bill.*;
  perform set_config('casa.ripristino','',true);
 elsif entry.source_table='home_contracts' then
  -- v7.6: il contratto com'era; immobile o documento tolti nel frattempo restano vuoti.
  contract := jsonb_populate_record(null::public.home_contracts, item);
  contract.id := entry.record_id; contract.user_id := coalesce(contract.user_id, entry.user_id); contract.home_id := entry.home_id;
  contract.created_at := coalesce(contract.created_at, now());
  if contract.property_id is not null and not exists(select 1 from public.home_properties p where p.id=contract.property_id) then contract.property_id := null; end if;
  if contract.document_id is not null and not exists(select 1 from public.home_documents d where d.id=contract.document_id) then contract.document_id := null; end if;
  perform set_config('casa.ripristino','yes',true);
  insert into public.home_contracts select contract.*;
  perform set_config('casa.ripristino','',true);
 elsif entry.source_table='meter_readings' then
  -- v7.6: la lettura del contatore com'era.
  reading := jsonb_populate_record(null::public.meter_readings, item);
  reading.id := entry.record_id; reading.user_id := coalesce(reading.user_id, entry.user_id); reading.home_id := entry.home_id;
  reading.created_at := coalesce(reading.created_at, now());
  if reading.property_id is not null and not exists(select 1 from public.home_properties p where p.id=reading.property_id) then reading.property_id := null; end if;
  perform set_config('casa.ripristino','yes',true);
  insert into public.meter_readings select reading.*;
  perform set_config('casa.ripristino','',true);
 elsif entry.source_table='home_vehicles' then
  -- v7.6: il veicolo con le sue scadenze, le utenze che le ripetono e il collegamento delle bollette.
  vehicle := jsonb_populate_record(null::public.home_vehicles, item);
  vehicle.id := entry.record_id; vehicle.home_id := entry.home_id; vehicle.created_at := coalesce(vehicle.created_at, now());
  insert into public.home_vehicles select vehicle.*;
  perform set_config('casa.ripristino','yes',true);
  for part in select value from jsonb_array_elements(coalesce(item->'recurring_utilities','[]'::jsonb)) loop
   utility := jsonb_populate_record(null::public.utilities, part);
   if utility.id is null or exists(select 1 from public.utilities u where u.id=utility.id) then continue; end if;
   utility.home_id := entry.home_id; utility.created_at := coalesce(utility.created_at, now());
   if utility.property_id is not null and not exists(select 1 from public.home_properties p where p.id=utility.property_id) then utility.property_id := null; end if;
   insert into public.utilities select utility.*;
  end loop;
  perform set_config('casa.ripristino','',true);
  for part in select value from jsonb_array_elements(coalesce(item->'deadlines','[]'::jsonb)) loop
   deadline := jsonb_populate_record(null::public.home_vehicle_deadlines, part);
   if deadline.id is null or exists(select 1 from public.home_vehicle_deadlines d where d.id=deadline.id) then continue; end if;
   deadline.home_id := entry.home_id; deadline.vehicle_id := entry.record_id; deadline.created_at := coalesce(deadline.created_at, now());
   if deadline.bill_id is not null and not exists(select 1 from public.bills b where b.id=deadline.bill_id and b.home_id=entry.home_id) then deadline.bill_id := null; end if;
   if deadline.utility_id is not null and not exists(select 1 from public.utilities u where u.id=deadline.utility_id and u.home_id=entry.home_id) then deadline.utility_id := null; end if;
   insert into public.home_vehicle_deadlines select deadline.*;
  end loop;
  -- Le bollette restano quando si toglie il veicolo, ma perdono l'utenza che le ripete: si ricollegano.
  update public.bills b set utility_id=(l->>'utility_id')::uuid
   from jsonb_array_elements(coalesce(item->'bill_links','[]'::jsonb)) l
   where b.id=(l->>'bill_id')::uuid and b.home_id=entry.home_id and b.utility_id is null
     and exists(select 1 from public.utilities u where u.id=(l->>'utility_id')::uuid and u.home_id=entry.home_id);
 elsif entry.source_table='home_expenses' then
  -- v7.7: la spesa di casa con le quote di ciascuno.
  expense := jsonb_populate_record(null::public.home_expenses, item);
  expense.id := entry.record_id; expense.home_id := entry.home_id; expense.created_at := coalesce(expense.created_at, now());
  insert into public.home_expenses select expense.*;
  for part in select value from jsonb_array_elements(coalesce(item->'shares','[]'::jsonb)) loop
   share := jsonb_populate_record(null::public.home_expense_shares, part);
   share.expense_id := entry.record_id; share.id := coalesce(share.id, gen_random_uuid());
   if exists(select 1 from public.home_expense_shares s where s.id=share.id) then continue; end if;
   insert into public.home_expense_shares select share.*;
  end loop;
 elsif entry.source_table='maintenance_assets' then
  -- v7.7: l'oggetto con i suoi interventi, il piano di sostituzione e il collegamento dall'inventario.
  -- Chi nel frattempo ha cancellato l'account lascia l'oggetto e gli interventi a chi li ripristina.
  asset := jsonb_populate_record(null::public.maintenance_assets, item);
  asset.id := entry.record_id; asset.home_id := entry.home_id; asset.created_at := coalesce(asset.created_at, now());
  if asset.user_id is null or not exists(select 1 from auth.users u where u.id=asset.user_id) then asset.user_id := entry.user_id; end if;
  if asset.property_id is not null and not exists(select 1 from public.home_properties p where p.id=asset.property_id) then asset.property_id := null; end if;
  perform set_config('casa.ripristino','yes',true);
  insert into public.maintenance_assets select asset.*;
  for part in select value from jsonb_array_elements(coalesce(item->'events','[]'::jsonb)) loop
   event := jsonb_populate_record(null::public.maintenance_events, part);
   if event.id is null or exists(select 1 from public.maintenance_events e where e.id=event.id) then continue; end if;
   event.asset_id := entry.record_id; event.home_id := entry.home_id; event.created_at := coalesce(event.created_at, now());
   if event.user_id is null or not exists(select 1 from auth.users u where u.id=event.user_id) then event.user_id := asset.user_id; end if;
   if event.document_id is not null and not exists(select 1 from public.home_documents d where d.id=event.document_id) then event.document_id := null; end if;
   if event.professional_id is not null and not exists(select 1 from public.home_professionals p where p.id=event.professional_id) then event.professional_id := null; end if;
   insert into public.maintenance_events select event.*;
  end loop;
  perform set_config('casa.ripristino','',true);
  for part in select value from jsonb_array_elements(coalesce(item->'replacement_plans','[]'::jsonb)) loop
   plan := jsonb_populate_record(null::public.home_replacement_plans, part);
   plan.asset_id := entry.record_id;
   if exists(select 1 from public.home_replacement_plans r where r.asset_id=entry.record_id) then continue; end if;
   if plan.created_by is not null and not exists(select 1 from auth.users u where u.id=plan.created_by) then plan.created_by := null; end if;
   insert into public.home_replacement_plans select plan.*;
  end loop;
  update public.home_inventory_items i set asset_id=entry.record_id
   where i.id in (select (value#>>'{}')::uuid from jsonb_array_elements(coalesce(item->'inventory_links','[]'::jsonb)))
     and i.asset_id is null and i.home_id is not distinct from entry.home_id;
 elsif entry.source_table='home_inventory_items' then
  -- v7.8: la voce dell'inventario; immobile, oggetto o documento tolti nel frattempo restano vuoti.
  inventory := jsonb_populate_record(null::public.home_inventory_items, item);
  inventory.id := entry.record_id; inventory.home_id := entry.home_id; inventory.created_at := coalesce(inventory.created_at, now());
  if inventory.user_id is null or not exists(select 1 from auth.users u where u.id=inventory.user_id) then inventory.user_id := entry.user_id; end if;
  if inventory.property_id is not null and not exists(select 1 from public.home_properties p where p.id=inventory.property_id) then inventory.property_id := null; end if;
  if inventory.asset_id is not null and not exists(select 1 from public.maintenance_assets a where a.id=inventory.asset_id) then inventory.asset_id := null; end if;
  if inventory.document_id is not null and not exists(select 1 from public.home_documents d where d.id=inventory.document_id) then inventory.document_id := null; end if;
  insert into public.home_inventory_items select inventory.*;
 elsif entry.source_table='home_savings_goals' then
  -- v7.8: l'obiettivo di risparmio con quanto messo da parte.
  goal := jsonb_populate_record(null::public.home_savings_goals, item);
  goal.id := entry.record_id; goal.home_id := entry.home_id; goal.created_at := coalesce(goal.created_at, now());
  if goal.user_id is null or not exists(select 1 from auth.users u where u.id=goal.user_id) then goal.user_id := entry.user_id; end if;
  insert into public.home_savings_goals select goal.*;
 elsif entry.source_table='pagopa_notices' then
  -- v7.8: l'avviso pagoPA; la bolletta collegata, se tolta nel frattempo, resta vuota. Se nel frattempo
  -- lo stesso codice avviso è stato registrato di nuovo, si dice invece di duplicarlo.
  notice := jsonb_populate_record(null::public.pagopa_notices, item);
  notice.id := entry.record_id; notice.home_id := entry.home_id; notice.created_at := coalesce(notice.created_at, now());
  if notice.user_id is null or not exists(select 1 from auth.users u where u.id=notice.user_id) then notice.user_id := entry.user_id; end if;
  if notice.bill_id is not null and not exists(select 1 from public.bills b where b.id=notice.bill_id) then notice.bill_id := null; end if;
  if exists(select 1 from public.pagopa_notices n where n.notice_code=notice.notice_code and (n.user_id=notice.user_id or (notice.home_id is not null and n.home_id=notice.home_id))) then
   raise exception 'Questo avviso pagoPA è già stato registrato di nuovo';
  end if;
  insert into public.pagopa_notices select notice.*;
 else raise exception 'Tipo di elemento non recuperabile';end if;
 update public.home_recycle_bin set restored_at=now() where id=target_id;
 insert into public.home_audit_log(user_id,home_id,actor_id,source_table,record_id,action,summary)
 values(entry.user_id,entry.home_id,(select auth.uid()),entry.source_table,entry.record_id,'RESTORE',
  left(coalesce(item->>'title',item->>'supplier',item->>'meter_name',item->>'name',item->>'label',item->>'creditor_name','Elemento'),180));
 return entry.record_id;
end $function$;
revoke all on function public.v20_restore_deleted(uuid) from public,anon;
grant execute on function public.v20_restore_deleted(uuid) to authenticated;

commit;
