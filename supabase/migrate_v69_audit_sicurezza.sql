-- Casa in Ordine: correzioni di sicurezza e privacy dell'audit indipendente del 1° dicembre 2026.
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v68_tributi_comune.sql. Rieseguibile.
--
-- 1. Verbali d'affitto firmati: prima le foto si potevano togliere, aggiungere o sostituire (anche il
--    file nello Storage) dopo la firma dell'altra parte, e la firma restava. Ora una foto aggiunta o
--    tolta azzera le firme, come un cambio del testo; un file citato da una foto non si cancella né si
--    ricarica allo stesso percorso.
-- 2. Spazio per utente (200 MB): contavano solo i documenti; ora anche le foto dei verbali caricate
--    dalla persona (prima con un contratto senza inquilino si caricavano file senza limite).
-- 3. Spese detraibili: una voce che cita una bolletta, una spesa di casa, una spesa di un lavoro o una
--    voce del diario di un animale deve stare nello stesso spazio (prima solo spese sanitarie e rate):
--    chi poteva solo leggere una casa occupava la chiave della bolletta e il proprietario non poteva
--    più aggiungerla; per gli estranei era anche un modo per sapere se una bolletta esisteva.
-- 4. Schede SOS: il registro delle modifiche teneva il titolo in chiaro anche dopo la cifratura. Ora
--    il riassunto è «Scheda SOS» e quelli già scritti si cancellano.
-- 5. Notifiche rinviate (orario silenzioso): ricordano la casa, così chi non ne fa più parte non le
--    riceve (lib/push-deferred.mjs).
-- 6. File dei documenti rimasti senza riga (casa eliminata, membro uscito, caricamento interrotto):
--    l'elenco per la pulizia notturna, solo per il server (lib/storage-cleanup.mjs).
begin;

-- ===== 1. Verbali d'affitto =====
create or replace function private.v69_lease_photo_resets_signatures() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
 target := case when tg_op = 'DELETE' then old.report_id else new.report_id end;
 update public.home_lease_reports set landlord_signed_at = null, tenant_signed_at = null
  where id = target and (landlord_signed_at is not null or tenant_signed_at is not null);
 return null;
end $$;
revoke all on function private.v69_lease_photo_resets_signatures() from public, anon, authenticated;
drop trigger if exists v69_lease_photo_signatures on public.home_lease_photos;
create trigger v69_lease_photo_signatures after insert or delete on public.home_lease_photos
 for each row execute function private.v69_lease_photo_resets_signatures();

-- Percorso già citato da una foto (anche di un verbale che la persona non vede).
create or replace function private.v69_lease_path_used(path text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.home_lease_photos p where p.storage_path = path)
$$;
revoke all on function private.v69_lease_path_used(text) from public, anon;
grant execute on function private.v69_lease_path_used(text) to authenticated, service_role;

-- ===== 2. Spazio per utente: documenti e foto dei verbali =====
create or replace function public.v36_my_storage_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)
  from storage.objects o
  where (o.bucket_id = 'house-documents' and (storage.foldername(o.name))[1] = (select auth.uid())::text)
     or (o.bucket_id = 'lease-files' and o.owner_id = (select auth.uid())::text)
$$;
revoke all on function public.v36_my_storage_used() from public, anon;
grant execute on function public.v36_my_storage_used() to authenticated;

-- L'app carica il file e poi scrive la foto; la cancella al contrario: prima la riga, poi il file.
drop policy if exists v49_lease_files_upload on storage.objects;
create policy v49_lease_files_upload on storage.objects for insert to authenticated
 with check (bucket_id = 'lease-files' and private.v49_lease_can(public.v49_lease_from_path(name), true)
  and not private.v69_lease_path_used(name)
  and public.v36_my_storage_used() < public.v36_storage_quota_bytes());
drop policy if exists v49_lease_files_delete on storage.objects;
create policy v49_lease_files_delete on storage.objects for delete to authenticated
 using (bucket_id = 'lease-files' and private.v49_lease_can(public.v49_lease_from_path(name), true)
  and not private.v69_lease_path_used(name));

-- ===== 3. Spese detraibili: la voce citata è dello stesso spazio =====
create or replace function private.v69_tax_source_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.source = 'bill' and not exists(select 1 from public.bills b
   where b.id = new.source_id and private.v59_same_space(b.user_id, b.home_id, new.user_id, new.home_id)) then
  raise exception 'La bolletta è di un altro spazio' using errcode = '23514';
 elsif new.source = 'home_expense' and not exists(select 1 from public.home_expenses e
   where e.id = new.source_id and private.v59_same_space(null, e.home_id, new.user_id, new.home_id)) then
  raise exception 'La spesa di casa è di un altro spazio' using errcode = '23514';
 elsif new.source = 'project_expense' and not exists(select 1 from public.home_project_expenses x
   join public.home_projects p on p.id = x.project_id
   where x.id = new.source_id and private.v59_same_space(p.user_id, p.home_id, new.user_id, new.home_id)) then
  raise exception 'La spesa del lavoro è di un altro spazio' using errcode = '23514';
 elsif new.source = 'pet_log' and not exists(select 1 from public.home_pet_log l
   join public.home_pets p on p.id = l.pet_id
   where l.id = new.source_id and private.v59_same_space(p.user_id, p.home_id, new.user_id, new.home_id)) then
  raise exception 'La voce dell''animale è di un altro spazio' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v69_tax_source_guard() from public, anon, authenticated;
drop trigger if exists v69_tax_items_source_guard on public.home_tax_items;
create trigger v69_tax_items_source_guard before insert or update of source, source_id, user_id, home_id on public.home_tax_items
 for each row execute function private.v69_tax_source_guard();

-- ===== 4. Schede SOS fuori dal registro =====
create or replace function public.v20_audit_changes()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  else left(coalesce(r->>'title',r->>'label',r->>'supplier',r->>'name','Elemento'),180) end;
 if uid is null then return null;end if;
 -- Cancellazione a cascata di un account o di una casa: il registro verrebbe a sua volta
 -- cancellato, e scriverlo farebbe fallire l'intera cancellazione.
 if not exists(select 1 from auth.users u where u.id=uid) then return null;end if;
 if house is not null and not exists(select 1 from public.homes h where h.id=house) then return null;end if;
 insert into public.home_audit_log(user_id,home_id,actor_id,source_table,record_id,action,summary)
 values(uid,house,(select auth.uid()),tg_table_name,record_uuid,tg_op,description);
 if tg_op='DELETE' and tg_table_name in ('house_tasks','home_shopping') then
  insert into public.home_recycle_bin(user_id,home_id,source_table,record_id,snapshot,deleted_by)
  values(uid,house,tg_table_name,record_uuid,r,(select auth.uid()))
  on conflict(source_table,record_id) do update set deleted_at=now(),restored_at=null,snapshot=excluded.snapshot,deleted_by=excluded.deleted_by;
 end if;
 return null;
end $function$;
update public.home_audit_log set summary = 'Scheda SOS'
 where source_table = 'home_emergency_cards' and summary is distinct from 'Scheda SOS';

-- ===== 5. Notifiche rinviate: la casa =====
alter table public.push_deferred add column if not exists home_id uuid references public.homes(id) on delete cascade;

-- ===== 6. File dei documenti senza riga (solo il server) =====
create or replace function public.v69_orphan_document_files(max_rows integer default 200) returns table(name text)
language sql stable security definer set search_path = '' as $$
 select o.name from storage.objects o
 where o.bucket_id = 'house-documents' and o.created_at < now() - interval '2 days'
   and not exists(select 1 from public.home_documents d where d.storage_path = o.name)
 order by o.created_at
 limit least(greatest(coalesce(max_rows, 200), 1), 1000)
$$;
revoke all on function public.v69_orphan_document_files(integer) from public, anon, authenticated;
grant execute on function public.v69_orphan_document_files(integer) to service_role;

commit;

notify pgrst, 'reload schema';
