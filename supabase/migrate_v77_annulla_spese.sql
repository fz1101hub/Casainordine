-- Casa in Ordine: «Annulla» anche per spese di casa e oggetti delle manutenzioni (2 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v76_annulla_altre.sql. Rieseguibile.
--
-- Il cestino (home_recycle_bin, 30 giorni) tiene ora anche:
-- - le spese di casa (home_expenses) con le quote di ciascuno (home_expense_shares);
-- - gli oggetti delle manutenzioni (maintenance_assets) con gli interventi (maintenance_events), il
--   piano del fondo sostituzioni (home_replacement_plans) e il collegamento dall'inventario.
-- Le righe collegate se ne vanno in cascata prima dei trigger «after delete»: per questo il pacchetto
-- si prepara in un trigger «before delete», come per i veicoli nella v76. v20_restore_deleted rimette
-- ogni cosa com'era. Le funzioni sono quelle della v76 con solo queste aggiunte; il controllo degli
-- autori lascia passare oggetti e interventi di un altro membro solo durante il ripristino.

begin;

alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets'));

-- Spesa di casa: prima di eliminarla, nel cestino con le quote (il registro lo scrive già v20_audit).
create or replace function public.v77_expense_to_bin() returns trigger
language plpgsql security definer set search_path='' as $function$
declare uid uuid := (select auth.uid());
begin
 if uid is not null and exists(select 1 from public.homes h where h.id=old.home_id) and exists(select 1 from auth.users u where u.id=uid)
    and coalesce(current_setting('casa.ex_membro', true), '') = '' then
  insert into public.home_recycle_bin(user_id,home_id,source_table,record_id,snapshot,deleted_by)
  values(coalesce(old.created_by,uid),old.home_id,'home_expenses',old.id,
   to_jsonb(old) || jsonb_build_object('shares', coalesce((select jsonb_agg(to_jsonb(s)) from public.home_expense_shares s where s.expense_id=old.id), '[]'::jsonb)),uid)
  on conflict(source_table,record_id) do update set deleted_at=now(),restored_at=null,snapshot=excluded.snapshot,deleted_by=excluded.deleted_by;
 end if;
 return old;
end $function$;
revoke all on function public.v77_expense_to_bin() from public, anon, authenticated;
drop trigger if exists v77_expense_to_bin on public.home_expenses;
create trigger v77_expense_to_bin before delete on public.home_expenses for each row execute function public.v77_expense_to_bin();

-- Oggetto delle manutenzioni: prima di eliminarlo, nel cestino con interventi, piano di sostituzione e
-- voci dell'inventario collegate; e nel registro (gli oggetti non hanno il trigger v20_audit).
create or replace function public.v77_asset_to_bin() returns trigger
language plpgsql security definer set search_path='' as $function$
declare uid uuid := (select auth.uid());
begin
 if uid is not null and exists(select 1 from auth.users u where u.id=uid) and exists(select 1 from auth.users u where u.id=old.user_id)
    and (old.home_id is null or exists(select 1 from public.homes h where h.id=old.home_id))
    and coalesce(current_setting('casa.ex_membro', true), '') = '' then
  insert into public.home_recycle_bin(user_id,home_id,source_table,record_id,snapshot,deleted_by)
  values(old.user_id,old.home_id,'maintenance_assets',old.id,
   to_jsonb(old)
    || jsonb_build_object('events', coalesce((select jsonb_agg(to_jsonb(e) order by e.done_on) from public.maintenance_events e where e.asset_id=old.id), '[]'::jsonb))
    || jsonb_build_object('replacement_plans', coalesce((select jsonb_agg(to_jsonb(r)) from public.home_replacement_plans r where r.asset_id=old.id), '[]'::jsonb))
    || jsonb_build_object('inventory_links', coalesce((select jsonb_agg(i.id) from public.home_inventory_items i where i.asset_id=old.id), '[]'::jsonb)),uid)
  on conflict(source_table,record_id) do update set deleted_at=now(),restored_at=null,snapshot=excluded.snapshot,deleted_by=excluded.deleted_by;
  insert into public.home_audit_log(user_id,home_id,actor_id,source_table,record_id,action,summary)
  values(old.user_id,old.home_id,uid,'maintenance_assets',old.id,'DELETE',left(coalesce(old.name,'Oggetto'),180));
 end if;
 return old;
end $function$;
revoke all on function public.v77_asset_to_bin() from public, anon, authenticated;
drop trigger if exists v77_asset_to_bin on public.maintenance_assets;
create trigger v77_asset_to_bin before delete on public.maintenance_assets for each row execute function public.v77_asset_to_bin();

create or replace function public.v19_reference_guard() returns trigger
language plpgsql security definer set search_path='' as $function$
declare
 ref_user uuid; ref_home uuid;
 internal boolean := coalesce(current_setting('app.confirming_receipt',true),'')='yes';
 service boolean := coalesce((select auth.role()),'')='service_role';
 -- v7.5: ripristino dal cestino (v20_restore_deleted): l'autore resta quello originale (v7.6: anche per
 -- contratti, letture e le utenze delle scadenze di un veicolo; v7.7: oggetti delle manutenzioni e
 -- loro interventi).
 restoring boolean := coalesce(current_setting('casa.ripristino',true),'')='yes';
 j jsonb := to_jsonb(new);
 o jsonb := case when tg_op='UPDATE' then to_jsonb(old) end;
begin
 -- v4.1: un membro ha cancellato l'account. I suoi dati in una casa condivisa passano al
 -- proprietario (private.v41_hand_over_shared_rows): cambia solo l'autore, il resto no.
 if tg_op='UPDATE' and coalesce(current_setting('casa.ex_membro', true), '') <> '' then
  if private.v41_handover_ok(to_jsonb(old), to_jsonb(new)) then return new; end if;
 end if;
 -- Cancellazione di un account: la chiave esterna confirmed_by viene azzerata in automatico.
 if tg_table_name='payment_receipts' and tg_op='UPDATE'
    and o->>'confirmed_by' is not null and j->>'confirmed_by' is null
    and (j - 'confirmed_by') = (o - 'confirmed_by')
    and not exists(select 1 from auth.users u where u.id=(o->>'confirmed_by')::uuid) then
  return new;
 end if;
 if tg_op='UPDATE' and (new.home_id is distinct from old.home_id or new.user_id is distinct from old.user_id) then raise exception 'Impossibile spostare record tra spazi'; end if;
 -- v4.1: l'autore originale di un documento lo scrive solo il passaggio al proprietario.
 if tg_table_name='home_documents' and (j->>'former_user_id') is distinct from (case when tg_op='UPDATE' then o->>'former_user_id' end) then
  raise exception 'L''autore originale di un documento non si può impostare';
 end if;
 if tg_op='INSERT' and new.user_id is distinct from (select auth.uid()) and not service and not (restoring and tg_table_name in ('bills','home_contracts','meter_readings','utilities','maintenance_assets','maintenance_events')) then raise exception 'Autore non autorizzato'; end if;
 if tg_table_name='home_documents' and tg_op='UPDATE' and j->>'storage_path' is distinct from o->>'storage_path' then raise exception 'Il file di un documento non si può sostituire'; end if;
 if tg_table_name in ('home_documents','meter_readings','maintenance_assets','home_contracts','bills','utilities','meter_reminders') and j->>'property_id' is not null then
  select user_id,home_id into ref_user,ref_home from public.home_properties where id=(j->>'property_id')::uuid;
  if not found or ref_home is distinct from new.home_id or (ref_home is null and ref_user is distinct from new.user_id) then raise exception 'Immobile non appartenente allo spazio'; end if;
 end if;
 if tg_table_name='home_documents' and j->>'bill_id' is not null then
  select user_id,home_id into ref_user,ref_home from public.bills where id=(j->>'bill_id')::uuid;
  if not found or ref_home is distinct from new.home_id or (ref_home is null and ref_user is distinct from new.user_id) then raise exception 'Bolletta non appartenente allo spazio'; end if;
 end if;
 if tg_table_name in ('payment_receipts','maintenance_events','home_contracts') and j->>'document_id' is not null then
  select user_id,home_id into ref_user,ref_home from public.home_documents where id=(j->>'document_id')::uuid;
  if not found or ref_home is distinct from new.home_id or (ref_home is null and ref_user is distinct from new.user_id) then raise exception 'Documento non appartenente allo spazio'; end if;
 end if;
 if tg_table_name='payment_receipts' then
  select user_id,home_id into ref_user,ref_home from public.bills where id=(j->>'bill_id')::uuid;
  if not found or ref_home is distinct from new.home_id or (ref_home is null and ref_user is distinct from new.user_id) then raise exception 'Bolletta non appartenente allo spazio'; end if;
  if j->>'status'='confirmed' and (tg_op='INSERT' or o->>'status' is distinct from j->>'status') and not internal then raise exception 'Usa conferma protetta'; end if;
  if tg_op='INSERT' and (j->>'confirmed_at' is not null or j->>'confirmed_by' is not null) and not internal then raise exception 'Usa conferma protetta'; end if;
  if tg_op='UPDATE' and (j->>'confirmed_at' is distinct from o->>'confirmed_at' or j->>'confirmed_by' is distinct from o->>'confirmed_by') and not internal then raise exception 'Conferma non modificabile'; end if;
  if tg_op='UPDATE' and o->>'status'='confirmed' then raise exception 'Ricevuta già confermata, non modificabile'; end if;
 end if;
 if tg_table_name='maintenance_events' then
  select user_id,home_id into ref_user,ref_home from public.maintenance_assets where id=(j->>'asset_id')::uuid;
  if not found or ref_home is distinct from new.home_id or (ref_home is null and ref_user is distinct from new.user_id) then raise exception 'Manutenzione non appartenente allo spazio'; end if;
 end if;
 return new;
end $function$;
revoke all on function public.v19_reference_guard() from public, anon, authenticated;

create or replace function public.v20_restore_deleted(target_id uuid) returns uuid
language plpgsql security definer set search_path='' as $function$
declare entry public.home_recycle_bin%rowtype; item jsonb; bill public.bills; task public.house_tasks;
 contract public.home_contracts; reading public.meter_readings; vehicle public.home_vehicles; deadline public.home_vehicle_deadlines;
 utility public.utilities; part jsonb;
 expense public.home_expenses; share public.home_expense_shares; asset public.maintenance_assets; event public.maintenance_events;
 plan public.home_replacement_plans;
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
 else raise exception 'Tipo di elemento non recuperabile';end if;
 update public.home_recycle_bin set restored_at=now() where id=target_id;
 insert into public.home_audit_log(user_id,home_id,actor_id,source_table,record_id,action,summary)
 values(entry.user_id,entry.home_id,(select auth.uid()),entry.source_table,entry.record_id,'RESTORE',
  left(coalesce(item->>'title',item->>'supplier',item->>'meter_name',item->>'name','Elemento'),180));
 return entry.record_id;
end $function$;
revoke all on function public.v20_restore_deleted(uuid) from public,anon;
grant execute on function public.v20_restore_deleted(uuid) to authenticated;

commit;
