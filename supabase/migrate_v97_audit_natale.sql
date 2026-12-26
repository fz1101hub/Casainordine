-- Casa in Ordine: correzioni dell'audit indipendente del 25 dicembre 2026 (sicurezza, dati, logica).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v96_avviso_sera.sql. Rieseguibile.
--
-- Sicurezza e privacy
--  1. registro: di un'idea regalo, di una terapia, di una visita o di una spesa sanitaria eliminata resta solo il
--     tipo, mai il nome (la persona festeggiata e tutta la casa leggono il registro per un anno);
--  2. inviti: accettarne uno, uscire o essere tolti dalla casa chiude gli altri inviti aperti a quell'indirizzo;
--     un invito nuovo sostituisce il precedente. Prima chi era stato tolto rientrava con un vecchio link;
--  3. affitti: un verbale firmato da entrambi se ne va solo insieme alla casa o all'account, che prima non si
--     potevano eliminare; la firma vale per il verbale che si ha davanti;
--  4. bacheca: un messaggio eliminato lo vede nel cestino, e lo rimette, solo chi l'ha eliminato o il proprietario;
--  5. link delle vacanze: smette di valere se chi l'ha creato non può più modificare la casa;
--  6. carte regalo: chi non può scrivere riceve sempre la stessa risposta, senza indizi sul saldo.
-- Dati
--  7. eliminare un account non si ferma più per una vecchia voce (turni e voci del 730);
--  8. «Annulla» su una bolletta rimette anche ricevute, controlli e collegamenti;
--  9. una bolletta può citare l'utenza scritta da un altro membro della stessa casa (serviva al ripristino);
-- 10. turni: chi esce resta con il solo nome; un secondo «Fatto» sullo stesso turno non vale per quello dopo;
-- 11. paghette: un figlio con il registro pieno non ferma quelle degli altri; niente blocchi incrociati;
-- 12. cestino: tornano anche contratti, letture e veicoli di chi ha eliminato l'account, e i messaggi letti da lui;
-- 13. le foto dei verbali di una casa eliminata si possono togliere dallo Storage; i voti di una decisione restano;
-- 14. si può cedere la casa a un altro membro (v97_transfer_home), e aggiungere a un obiettivo senza sovrascrivere
--     quello che ha aggiunto un altro (v97_add_saving).
begin;

-- Corregge un pezzo di una funzione che c'è già, senza riscriverla tutta: il testo da cambiare deve esserci una
-- volta sola, altrimenti la migrazione si ferma. Se la correzione c'è già non fa niente.
create or replace function pg_temp.v97_edit(fn regprocedure, old_text text, new_text text) returns void
language plpgsql as $$
declare def text := pg_get_functiondef(fn); n int;
begin
 if strpos(def, new_text) > 0 then return; end if;
 n := (length(def) - length(replace(def, old_text, ''))) / length(old_text);
 if n <> 1 then raise exception 'v97: % non è come previsto (% volte)', fn, n; end if;
 execute replace(def, old_text, new_text);
end $$;

-- ===== 1. Registro senza nomi delicati =====
create or replace function private.v97_audit_label(tab text, what text) returns text
language sql immutable set search_path = '' as $$
 select case tab when 'home_gifts' then 'Idea regalo' when 'health_therapies' then 'Terapia' when 'health_appointments' then 'Visita'
  when 'health_expenses' then 'Spesa sanitaria' when 'home_notes' then 'Messaggio in bacheca' else what end
$$;
revoke all on function private.v97_audit_label(text, text) from public, anon, authenticated;
select pg_temp.v97_edit('private.v83_to_bin()', $q$old.id, 'DELETE', what);$q$, $q$old.id, 'DELETE', private.v97_audit_label(tg_table_name, what));$q$);
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$  left(coalesce(item->>'title',item->>'supplier',item->>'meter_name',item->>'name',item->>'label',item->>'creditor_name','Elemento'),180));$q$,
 $q$  private.v97_audit_label(entry.source_table,left(coalesce(item->>'title',item->>'supplier',item->>'meter_name',item->>'name',item->>'label',item->>'creditor_name','Elemento'),180)));$q$);
update public.home_audit_log l set summary = private.v97_audit_label(l.source_table, l.summary)
 where l.source_table in ('home_gifts','health_therapies','health_appointments','health_expenses','home_notes') and l.summary is distinct from private.v97_audit_label(l.source_table, l.summary);

-- ===== 2. Inviti =====
select pg_temp.v97_edit('public.accept_home_invite(text)', $q$ update public.home_invites set claimed_at=now() where id=inv.id;$q$,
 $q$ update public.home_invites set claimed_at=now() where id=inv.id;
 -- v9.7: gli altri inviti aperti allo stesso indirizzo non servono più.
 delete from public.home_invites i where i.home_id=inv.home_id and i.email=inv.email and i.id<>inv.id and i.claimed_at is null;$q$);
select pg_temp.v97_edit('public.invite_home_member(uuid,text,text)', $q$ if (select count(*) from public.home_invites$q$,
 $q$ -- v9.7: un invito nuovo sostituisce quello precedente allo stesso indirizzo.
 delete from public.home_invites i where i.home_id=target_home and i.email=normalized and i.claimed_at is null;
 if (select count(*) from public.home_invites$q$);

-- ===== 2, 5, 10. Quando un membro esce, o può solo leggere =====
create or replace function private.v41_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'DELETE' then
  if exists(select 1 from public.homes h where h.id = old.home_id and h.owner_id <> old.user_id) then
   insert into public.home_former_members(home_id, user_id, display_name, left_at)
   values (old.home_id, old.user_id, nullif(left(split_part(coalesce(old.email, ''), '@', 1), 120), ''), now())
   on conflict (home_id, user_id) do update
    set display_name = coalesce(excluded.display_name, public.home_former_members.display_name), left_at = excluded.left_at;
   -- v9.7: con un invito rimasto aperto rientrerebbe da solo.
   delete from public.home_invites i where i.home_id = old.home_id and i.email = lower(old.email) and i.claimed_at is null;
   delete from public.home_vacation_shares s where s.home_id = old.home_id and s.created_by = old.user_id;
   -- v9.7: nei turni resta con il solo nome, come una persona senza account: l'avviso va a chi può farla.
   update public.home_chores c set people = (select jsonb_agg(case when p.value->>'user_id' is null
      or exists(select 1 from public.home_members m where m.home_id = c.home_id and m.user_id = (p.value->>'user_id')::uuid) then p.value else p.value - 'user_id' end order by p.ordinality)
     from jsonb_array_elements(c.people) with ordinality p)
    where c.home_id = old.home_id and c.people @> jsonb_build_array(jsonb_build_object('user_id', old.user_id));
  end if;
  return old;
 end if;
 if tg_op = 'UPDATE' then
  if new.role = 'viewer' then delete from public.home_vacation_shares s where s.home_id = new.home_id and s.created_by = new.user_id; end if;
  return new;
 end if;
 delete from public.home_former_members where home_id = new.home_id and user_id = new.user_id;
 return new;
end $$;
revoke all on function private.v41_member_left() from public, anon, authenticated;
drop trigger if exists v41_member_left on public.home_members;
create trigger v41_member_left after insert or delete or update of role on public.home_members for each row execute function private.v41_member_left();
alter table public.home_vacation_shares add column if not exists created_by uuid references auth.users(id) on delete cascade;
create index if not exists idx_home_vacation_shares_created_by on public.home_vacation_shares(created_by);
select pg_temp.v97_edit('public.v21_create_vacation_share(uuid,text,integer)', $q$(plan_id,user_id,home_id,token_hash,shared_text,expires_at)$q$, $q$(plan_id,user_id,home_id,created_by,token_hash,shared_text,expires_at)$q$);
select pg_temp.v97_edit('public.v21_create_vacation_share(uuid,text,integer)', $q$values(plan,p.user_id,p.home_id,encode($q$, $q$values(plan,p.user_id,p.home_id,(select auth.uid()),encode($q$);

-- ===== 3. Affitti =====
-- Il contratto con un verbale firmato da entrambi resta, salvo che se ne vada la casa o l'account: allora il
-- verbale lo segue. Un verbale da solo non si elimina mai.
create or replace function public.v49_report_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
 if tg_op = 'DELETE' then
  if old.landlord_signed_at is not null and old.tenant_signed_at is not null and pg_trigger_depth() = 1 then raise exception 'Verbale firmato da entrambi: non si elimina'; end if;
  return old;
 end if;
 if old.landlord_signed_at is not null and old.tenant_signed_at is not null then raise exception 'Verbale firmato da entrambi: non si modifica'; end if;
 -- La data di modifica è quella del contenuto: una firma non la cambia, così l'altra parte può firmare lo stesso testo.
 if (new.report_date, new.rooms, new.readings, new.notes) is distinct from (old.report_date, old.rooms, old.readings, old.notes) then
  new.landlord_signed_at := null; new.tenant_signed_at := null; new.updated_at := now();
 else new.updated_at := old.updated_at; end if;
 return new;
end $$;
create or replace function private.v97_lease_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if exists(select 1 from auth.users u where u.id = old.user_id) and (old.home_id is null or exists(select 1 from public.homes h where h.id = old.home_id))
    and exists(select 1 from public.home_lease_reports r where r.lease_id = old.id and r.landlord_signed_at is not null and r.tenant_signed_at is not null) then
  raise exception 'Verbale firmato da entrambi: non si elimina';
 end if;
 return old;
end $$;
revoke all on function private.v97_lease_delete() from public, anon, authenticated;
drop trigger if exists v97_lease_delete on public.home_leases;
create trigger v97_lease_delete before delete on public.home_leases for each row execute function private.v97_lease_delete();
-- Una casa con un contratto ancora attivo e un inquilino collegato non si elimina: prima va segnato come finito.
select pg_temp.v97_edit('public.delete_home(uuid,text)', $q$ delete from public.homes where id=target_home;$q$,
 $q$ if exists(select 1 from public.home_leases l where l.home_id=target_home and l.tenant_id is not null and l.status='active') then
  raise exception 'C''è un contratto d''affitto attivo con un inquilino: segnalo come finito, poi elimina la casa.' using errcode='P0001';
 end if;
 delete from public.homes where id=target_home;$q$);
drop function if exists public.v49_sign_report(uuid);
create or replace function public.v49_sign_report(target uuid, seen timestamptz default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r record; me uuid := auth.uid();
begin
 select r2.id, r2.lease_id, r2.updated_at, l.tenant_id, l.status into r from public.home_lease_reports r2 join public.home_leases l on l.id = r2.lease_id where r2.id = target for update of r2;
 if not found then raise exception 'Verbale non trovato' using errcode = 'P0002'; end if;
 if r.status <> 'active' then raise exception 'Contratto non attivo' using errcode = '42501'; end if;
 if r.tenant_id is distinct from me and not private.v49_is_landlord(r.lease_id) then raise exception 'Non sei parte di questo contratto' using errcode = '42501'; end if;
 -- La firma vale per il testo che si ha davanti: se nel frattempo è cambiato, prima si rilegge.
 if seen is not null and r.updated_at is distinct from seen then raise exception 'Il verbale è cambiato: rileggilo prima di firmare.' using errcode = '55000'; end if;
 if private.v49_is_landlord(r.lease_id) then
  update public.home_lease_reports set landlord_signed_at = now() where id = target and landlord_signed_at is null;
  return 'landlord';
 end if;
 update public.home_lease_reports set tenant_signed_at = now() where id = target and tenant_signed_at is null;
 return 'tenant';
end $$;
revoke all on function public.v49_sign_report(uuid, timestamptz) from public, anon;
grant execute on function public.v49_sign_report(uuid, timestamptz) to authenticated;

-- ===== 4. Messaggi della bacheca nel cestino =====
create or replace function private.v97_bin_owner(entry public.home_recycle_bin) returns boolean
language sql stable security definer set search_path = '' as $$
 select entry.source_table <> 'home_notes' or entry.home_id is null or entry.deleted_by = (select auth.uid())
  or exists(select 1 from public.homes h where h.id = entry.home_id and h.owner_id = (select auth.uid()))
$$;
revoke all on function private.v97_bin_owner(public.home_recycle_bin) from public, anon;
grant execute on function private.v97_bin_owner(public.home_recycle_bin) to authenticated, service_role;
drop policy if exists v20_bin_read on public.home_recycle_bin;
create policy v20_bin_read on public.home_recycle_bin for select to authenticated
 using (private.v19_can_read(user_id, home_id) and hidden_from is distinct from (select auth.uid()) and (source_table <> 'home_notes' or private.v97_bin_owner(home_recycle_bin)));
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$ if not private.v19_can_edit(entry.user_id,entry.home_id) then raise exception 'Accesso negato';end if;$q$,
 $q$ if not private.v19_can_edit(entry.user_id,entry.home_id) or not private.v97_bin_owner(entry) then raise exception 'Accesso negato';end if;$q$);

-- ===== 6. Carte regalo =====
select pg_temp.v97_edit('private.v95_use_guard()', $q$ select * into c from public.home_cards x where x.id = new.card_id for update;$q$,
 $q$ -- v9.7: chi non può scrivere ha sempre la stessa risposta, qualunque sia il saldo.
 if (select auth.uid()) is not null and not private.v95_card_access(new.card_id, true) then raise exception 'Accesso negato' using errcode = '42501'; end if;
 select * into c from public.home_cards x where x.id = new.card_id for update;$q$);

-- ===== 7. Un controllo che non riguarda ciò che cambia non deve fermare il passaggio al proprietario =====
select pg_temp.v97_edit('private.v80_people_guard()', $q$begin
 for p in select value$q$, $q$begin
 -- v9.7: cambia solo l'autore (un membro ha eliminato l'account): il turno resta com'è.
 if tg_op = 'UPDATE' and new.people is not distinct from old.people and new.home_id is not distinct from old.home_id then return new; end if;
 for p in select value$q$);
select pg_temp.v97_edit('private.v64_tax_source_guard()', $q$begin
 if new.source$q$, $q$begin
 -- v9.7: la spesa citata non è cambiata: si controlla solo quando la si sceglie.
 if tg_op = 'UPDATE' and (new.source, new.source_id, new.home_id) is not distinct from (old.source, old.source_id, old.home_id) then return new; end if;
 if new.source$q$);
select pg_temp.v97_edit('private.v69_tax_source_guard()', $q$begin
 if new.source$q$, $q$begin
 -- v9.7: la spesa citata non è cambiata: si controlla solo quando la si sceglie.
 if tg_op = 'UPDATE' and (new.source, new.source_id, new.home_id) is not distinct from (old.source, old.source_id, old.home_id) then return new; end if;
 if new.source$q$);

-- ===== 9. Utenza di un altro membro =====
-- La casa la controlla già validate_bill_utility_home; nello spazio personale anche la persona.
alter table public.bills drop constraint if exists bills_utility_id_user_id_fkey;
alter table public.bills drop constraint if exists bills_utility_id_fkey;
alter table public.bills add constraint bills_utility_id_fkey foreign key (utility_id) references public.utilities(id) on delete set null;
create or replace function public.validate_bill_utility_home() returns trigger
language plpgsql set search_path = '' as $$
declare parent_home uuid; parent_user uuid;
begin
 if new.utility_id is null then return new; end if;
 select home_id, user_id into parent_home, parent_user from public.utilities where id = new.utility_id;
 if not found or parent_home is distinct from new.home_id or (parent_home is null and parent_user is distinct from new.user_id) then raise exception 'Utenza di una casa diversa'; end if;
 return new;
end $$;
select pg_temp.v97_edit('private.v41_hand_over_shared_rows()', $q$ set constraints public.bills_utility_id_user_id_fkey deferred;$q$, $q$ -- v9.7: le bollette non dipendono più dall'autore dell'utenza.$q$);

-- ===== 8, 12. Cestino =====
create or replace function private.v94_bin_rules(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_events' then $j${}$j$::jsonb
  when 'home_notes' then $j${"children":[{"table":"home_note_reads","key":"note_id","as":"reads","person":"user_id"}]}$j$::jsonb
  when 'home_cards' then $j${"children":[{"table":"home_card_uses","key":"card_id","as":"uses"}]}$j$::jsonb
  when 'home_card_uses' then $j${"parent":{"table":"home_cards","key":"card_id","missing":"La carta di questo movimento non c'è più: ripristina prima la carta"}}$j$::jsonb
  when 'bills' then $j${"children":[{"table":"payment_receipts","key":"bill_id","as":"receipts"},{"table":"bill_security_reviews","key":"bill_id","as":"reviews"}],"links":[{"table":"home_documents","column":"bill_id","as":"document_links"},{"table":"pagopa_notices","column":"bill_id","as":"notice_links"},{"table":"home_refund_expectations","column":"bill_id","as":"refund_links"},{"table":"home_vehicle_deadlines","column":"bill_id","as":"deadline_links"},{"table":"mail_payment_evidence","column":"bill_id","as":"mail_links"}]}$j$::jsonb
 end
$$;
revoke all on function private.v94_bin_rules(text) from public, anon, authenticated;
drop trigger if exists v83_to_bin on public.bills;
create trigger v83_to_bin before delete on public.bills for each row execute function private.v83_to_bin();
-- Le bollette ora vanno nel cestino con le loro righe (v83_to_bin): v20_audit_changes scrive solo il registro.
select pg_temp.v97_edit('public.v20_audit_changes()', $q$in ('house_tasks','home_shopping','bills','home_contracts'$q$, $q$in ('house_tasks','home_shopping','home_contracts'$q$);
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$ elsif entry.source_table='bills' then$q$, $q$ elsif entry.source_table='bills' and not entry.snapshot ? 'receipts' then$q$);
-- Una ricevuta già confermata torna com'era.
select pg_temp.v97_edit('public.v19_reference_guard()', $q$ service boolean :=$q$, $q$ -- v9.7: anche le ricevute di una bolletta tolta per sbaglio tornano com'erano, conferma compresa.
 bringing_back boolean := tg_op='INSERT' and tg_table_name='payment_receipts' and coalesce(current_setting('casa.ripristino',true),'')='yes';
 service boolean :=$q$);
select pg_temp.v97_edit('public.v19_reference_guard()', $q$'maintenance_assets','maintenance_events')) then raise exception 'Autore non autorizzato'$q$, $q$'maintenance_assets','maintenance_events','payment_receipts','bill_security_reviews')) then raise exception 'Autore non autorizzato'$q$);
select pg_temp.v97_edit('public.v19_reference_guard()', $q$is distinct from j->>'status') and not internal then$q$, $q$is distinct from j->>'status') and not internal and not bringing_back then$q$);
select pg_temp.v97_edit('public.v19_reference_guard()', $q$or j->>'confirmed_by' is not null) and not internal then$q$, $q$or j->>'confirmed_by' is not null) and not internal and not bringing_back then$q$);
-- Chi ha eliminato l'account: la voce torna a nome di chi la conserva.
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$  contract.created_at := coalesce(contract.created_at, now());$q$,
 $q$  contract.created_at := coalesce(contract.created_at, now());
  if not exists(select 1 from auth.users u where u.id=contract.user_id) then contract.user_id := entry.user_id; end if;$q$);
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$  reading.created_at := coalesce(reading.created_at, now());$q$,
 $q$  reading.created_at := coalesce(reading.created_at, now());
  if not exists(select 1 from auth.users u where u.id=reading.user_id) then reading.user_id := entry.user_id; end if;$q$);
select pg_temp.v97_edit('public.v20_restore_deleted(uuid)', $q$   utility.home_id := entry.home_id; utility.created_at := coalesce(utility.created_at, now());$q$,
 $q$   utility.home_id := entry.home_id; utility.created_at := coalesce(utility.created_at, now());
   if utility.user_id is null or not exists(select 1 from auth.users u where u.id=utility.user_id) then utility.user_id := entry.user_id; end if;$q$);
select pg_temp.v97_edit('private.v83_clean_links(jsonb,uuid)', $q$array['user_id','created_by','done_by_user']$q$, $q$array['user_id','created_by','done_by_user','confirmed_by']$q$);
-- Una riga che vale solo per una persona («letto») non torna se la persona non c'è più.
select pg_temp.v97_edit('private.v88_put(text,jsonb,jsonb,uuid)', $q$   perform private.v88_put(child->>'table',$q$,
 $q$   if child ? 'person' and not exists(select 1 from auth.users u where u.id = (part->>(child->>'person'))::uuid) then continue; end if;
   perform private.v88_put(child->>'table',$q$);

-- ===== 10. «Fatto» =====
drop function if exists public.v80_chore_done(uuid, date);
create or replace function public.v80_chore_done(target uuid, day date, seen date default null) returns jsonb
language plpgsql set search_path = '' as $$
declare c public.home_chores; n int; who jsonb; who_user uuid; next_turn int; next_day date; log_id uuid; kid public.home_allowances; reward jsonb;
begin
 if day is null then raise exception 'Manca il giorno' using errcode = '22023'; end if;
 select * into c from public.home_chores where id = target for update;
 if not found then raise exception 'Faccenda non trovata' using errcode = 'P0002'; end if;
 -- v9.7: seen è la data che la persona aveva davanti. Se un altro l'ha già segnata non si tocca il turno dopo.
 if seen is not null and seen is distinct from c.next_on then
  return jsonb_build_object('already', true, 'turn', c.turn, 'next_on', c.next_on,
   'by', (select l.done_by_name from public.home_chore_log l where l.chore_id = c.id order by l.created_at desc limit 1));
 end if;
 n := jsonb_array_length(c.people);
 who := c.people -> c.turn;
 who_user := case when jsonb_typeof(who->'user_id') = 'string' then (who->>'user_id')::uuid end;
 -- Chi non è più nella casa (o ha eliminato l'account) resta nel registro con il solo nome.
 if who_user is not null and c.home_id is not null and not exists(select 1 from public.home_members m where m.home_id = c.home_id and m.user_id = who_user) then who_user := null; end if;
 insert into public.home_chore_log(chore_id, done_on, done_by_name, done_by_user)
  values (c.id, day, btrim(who->>'name'), who_user)
  returning id into log_id;
 if c.reward_cents is not null then
  select * into kid from public.home_allowances a
   where case when c.home_id is null then a.home_id is null and a.user_id = c.user_id else a.home_id = c.home_id end
     and (a.child_user = who_user or lower(btrim(a.name)) = lower(btrim(who->>'name')))
   order by (a.child_user is not distinct from who_user and who_user is not null) desc, a.created_at limit 1;
  if found then
   insert into public.home_allowance_entries(allowance_id, kind, amount_cents, on_date, note, chore_log_id)
    values (kid.id, 'chore', c.reward_cents, day, btrim(c.title), log_id);
   reward := jsonb_build_object('name', kid.name, 'cents', c.reward_cents);
  end if;
 end if;
 next_turn := (c.turn + 1) % n;
 next_day := greatest(c.next_on, day) + c.every_days;
 update public.home_chores set turn = next_turn, next_on = next_day where id = c.id;
 return jsonb_build_object('log_id', log_id, 'turn', next_turn, 'next_on', next_day, 'previous_turn', c.turn, 'previous_next_on', c.next_on, 'reward', reward);
end $$;
revoke all on function public.v80_chore_done(uuid, date, date) from public, anon;
grant execute on function public.v80_chore_done(uuid, date, date) to authenticated;

-- ===== 11. Paghette =====
create or replace function public.v89_allowance_credit(p_home uuid default null, p_day date default null, p_everywhere boolean default false) returns integer
language plpgsql set search_path = '' as $$
declare a public.home_allowances; today date := (now() at time zone 'Europe/Rome')::date; upto date; d date; made int := 0; mine int; n int;
begin
 upto := least(coalesce(p_day, today), today);
 for a in select * from public.home_allowances x where x.next_on <= upto
    and (p_everywhere or case when p_home is null then x.home_id is null and x.user_id = (select auth.uid()) else x.home_id = p_home end)
    order by x.id for update loop
  -- v9.7: ogni figlio per conto suo. Un registro pieno annullava le paghette di tutte le famiglie.
  begin
   d := a.next_on; n := 0; mine := 0;
   while d <= upto and n < 120 loop
    insert into public.home_allowance_entries(allowance_id, kind, amount_cents, on_date) values (a.id, 'allowance', a.amount_cents, d)
     on conflict (allowance_id, on_date) where kind = 'allowance' do nothing;
    if found then mine := mine + 1; end if;
    d := private.v89_next_day(a.every, a.day, d); n := n + 1;
   end loop;
   update public.home_allowances set next_on = d where id = a.id;
   made := made + mine;
  exception when others then
   raise warning 'Paghetta % non segnata: %', a.id, sqlerrm;
  end;
 end loop;
 return made;
end $$;
-- I limiti: per i movimenti si blocca la riga della paghetta (come l'accredito: niente blocchi incrociati), e un
-- ripristino dal cestino non riconta a ogni riga quello che rispettava già il limite.
select pg_temp.v97_edit('private.v89_limit()', $q$ perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'allowance_id', j->>'home_id', j->>'user_id'), 0));$q$,
 $q$ if coalesce(current_setting('casa.ripristino', true), '') = 'yes' then return new; end if;
 if tg_table_name = 'home_allowance_entries' then perform 1 from public.home_allowances a where a.id = (j->>'allowance_id')::uuid for update;
 else perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || coalesce(j->>'allowance_id', j->>'home_id', j->>'user_id'), 0)); end if;$q$);
select pg_temp.v97_edit('private.v80_limit()', $q$begin
 if tg_table_name = 'home_chores' then$q$, $q$begin
 if tg_table_name <> 'home_chores' and coalesce(current_setting('casa.ripristino', true), '') = 'yes' then return new; end if;
 if tg_table_name = 'home_chores' then$q$);
select pg_temp.v97_edit('private.v81_limit()', $q$begin
 if tg_table_name = 'home_workers' then$q$, $q$begin
 if tg_table_name <> 'home_workers' and coalesce(current_setting('casa.ripristino', true), '') = 'yes' then return new; end if;
 if tg_table_name = 'home_workers' then$q$);

-- ===== 13. File dei verbali e voti =====
create or replace function public.v97_orphan_lease_files(max_rows integer default 200) returns table(name text)
language sql stable security definer set search_path = '' as $$
 select o.name from storage.objects o
 where o.bucket_id = 'lease-files' and o.created_at < now() - interval '2 days'
   and not exists(select 1 from public.home_lease_photos p where p.storage_path = o.name)
 order by o.created_at
 limit least(greatest(coalesce(max_rows, 200), 1), 1000)
$$;
revoke all on function public.v97_orphan_lease_files(integer) from public, anon, authenticated;
grant execute on function public.v97_orphan_lease_files(integer) to service_role;
-- Il risultato di una decisione presa non cambia se chi ha votato elimina l'account: resta il voto, senza la persona.
alter table public.home_decision_votes drop constraint if exists home_decision_votes_user_id_fkey;

-- ===== 14. Cedere la casa, aggiungere a un obiettivo =====
create or replace function public.v97_transfer_home(target_home uuid, new_owner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
 perform 1 from public.homes h where h.id = target_home for update;
 if me is null or not private.is_home_owner(target_home) then raise exception 'Solo il proprietario può cedere la casa' using errcode = '42501'; end if;
 if new_owner is null or new_owner = me or not exists(select 1 from public.home_members m where m.home_id = target_home and m.user_id = new_owner) then
  raise exception 'La casa si cede a una persona che ne fa già parte' using errcode = '22023';
 end if;
 update public.homes set owner_id = new_owner where id = target_home;
 update public.home_members set role = 'editor' where home_id = target_home and user_id = me;
 update public.home_members set role = 'owner' where home_id = target_home and user_id = new_owner;
end $$;
revoke all on function public.v97_transfer_home(uuid, uuid) from public, anon;
grant execute on function public.v97_transfer_home(uuid, uuid) to authenticated;
create or replace function public.v97_add_saving(goal uuid, amount numeric) returns numeric
language sql set search_path = '' as $$
 update public.home_savings_goals g set current_amount = g.current_amount + round(amount, 2) where g.id = goal and amount > 0 returning g.current_amount
$$;
revoke all on function public.v97_add_saving(uuid, numeric) from public, anon;
grant execute on function public.v97_add_saving(uuid, numeric) to authenticated;

commit;
