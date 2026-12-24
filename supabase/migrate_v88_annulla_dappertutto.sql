-- Casa in Ordine: «Annulla» dappertutto (24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v87_oggi_in_casa.sql. Rieseguibile.
--
-- Nel cestino (30 giorni, solo per chi vede la voce) vanno anche: persone, terapie, visite e spese della
-- Salute; animali, piante e lavori con le loro voci; impegni a rate e rate; documenti di famiglia;
-- professionisti; scorte; automazioni; voci del 730; vacanze; traslochi; utenze; idee regalo e voci dei
-- collaboratori. Restano definitive, per scelta: i documenti e le foto (il file viene cancellato
-- dall'archivio), le schede SOS (dicono dove sono chiavi e cassaforte) e i verbali d'affitto (hanno due parti).
--
-- Il meccanismo resta quello della v83, con una sola tabella di regole (private.v88_bin_config) al posto
-- dei casi particolari scritti nelle funzioni:
-- - parent:   la voce a cui questa appartiene. Dice in quale spazio sta una riga che non lo dice da sola
--             (una terapia sta dove sta la sua persona) e senza di lei la riga non può tornare;
-- - children: le righe che se ne vanno in cascata, anche su più livelli (persona, terapie, dosi);
--             «only» prende solo le righe con quei valori, «needs» salta le righe rimaste senza quel documento;
-- - links:    le righe che restano ma perdono il collegamento, e che al ripristino lo ritrovano.
-- Una prova del database controlla che ogni chiave esterna verso una di queste tabelle sia nelle regole.
--
-- Le note private sui professionisti (le vede solo chi le scrive) non possono stare nel cestino, che gli
-- altri della casa leggono: passano da home_recycle_bin_notes, che dall'app nessuno può leggere (protezione
-- attiva e nessuna regola di accesso, come le altre tabelle solo del server), e tornano da lì.
--
-- Corregge anche la cancellazione di una casa o di un account con lavori, animali o piante che hanno righe
-- collegate a professionisti, scorte o documenti: si fermava con «Progetto non trovato» o «Animale non trovato».

begin;

alter table public.home_recycle_bin drop constraint if exists home_recycle_bin_source_table_check;
alter table public.home_recycle_bin add constraint home_recycle_bin_source_table_check
 check (source_table in ('house_tasks','home_shopping','bills','home_contracts','meter_readings','home_vehicles','home_expenses','maintenance_assets',
  'home_inventory_items','home_savings_goals','pagopa_notices',
  'home_waste_rules','home_waste_days','home_chores','home_workers','home_meals','home_occasions',
  'home_condos','home_condo_meetings','home_condo_decisions',
  'health_people','health_therapies','health_appointments','health_expenses',
  'home_pets','home_pet_tasks','home_pet_log','home_garden_plants','home_garden_tasks','home_garden_log',
  'payment_plans','payment_installments','family_documents',
  'home_projects','home_project_phases','home_project_quotes','home_project_expenses',
  'home_professionals','home_stock_items','home_automations','home_tax_items',
  'home_vacation_plans','home_move_plans','utilities','home_gifts','home_worker_entries'));

-- Note private di un professionista nel cestino: una riga per persona, via con la voce del cestino o con l'account.
create table if not exists public.home_recycle_bin_notes(
 bin_id uuid not null references public.home_recycle_bin(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 note text not null,
 updated_at timestamptz not null default now(),
 primary key (bin_id, user_id)
);
create index if not exists idx_home_recycle_bin_notes_user on public.home_recycle_bin_notes(user_id);
alter table public.home_recycle_bin_notes enable row level security;
revoke all on table public.home_recycle_bin_notes from public, anon, authenticated;
comment on table public.home_recycle_bin_notes is 'Note private di un professionista nel cestino: le scrivono e le rileggono solo le funzioni del cestino.';

create or replace function private.v88_bin_config(tab text) returns jsonb
language sql immutable set search_path = '' as $$
 select case tab
  when 'home_waste_rules' then $j${"children":[{"table":"home_waste_days","key":"rule_id","as":"days"}]}$j$::jsonb
  when 'home_waste_days' then $j${"parent":{"table":"home_waste_rules","key":"rule_id","missing":"Il ritiro di questo giorno speciale non c'è più: ripristina prima il ritiro"}}$j$::jsonb
  when 'home_chores' then $j${"children":[{"table":"home_chore_log","key":"chore_id","as":"log"}]}$j$::jsonb
  when 'home_workers' then $j${"children":[{"table":"home_worker_entries","key":"worker_id","as":"entries"}]}$j$::jsonb
  when 'home_worker_entries' then $j${"parent":{"table":"home_workers","key":"worker_id","missing":"Il collaboratore di questa voce non c'è più: ripristina prima il collaboratore"}}$j$::jsonb
  when 'home_meals' then $j${}$j$::jsonb
  when 'home_occasions' then $j${"children":[{"table":"home_gifts","key":"occasion_id","as":"gifts"},{"table":"home_gift_budgets","key":"occasion_id","as":"budgets"}]}$j$::jsonb
  when 'home_gifts' then $j${"parent":{"table":"home_occasions","key":"occasion_id","missing":"La ricorrenza di questa idea regalo non c'è più: ripristina prima la ricorrenza"}}$j$::jsonb
  when 'home_condos' then $j${"children":[{"table":"home_condo_meetings","key":"condo_id","as":"meetings"},{"table":"home_condo_decisions","key":"condo_id","as":"decisions"}]}$j$::jsonb
  when 'home_condo_meetings' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"},"links":[{"table":"home_condo_decisions","column":"meeting_id","as":"decision_links"}]}$j$::jsonb
  when 'home_condo_decisions' then $j${"parent":{"table":"home_condos","key":"condo_id","missing":"Il condominio di questa voce non c'è più: ripristina prima il condominio"}}$j$::jsonb
  when 'health_people' then $j${"children":[{"table":"health_therapies","key":"person_id","as":"therapies","children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]},{"table":"health_appointments","key":"person_id","as":"appointments","children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}]},{"table":"health_expenses","key":"person_id","as":"expenses","children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}]}$j$::jsonb
  when 'health_therapies' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa terapia non c'è più: ripristina prima la persona"},"children":[{"table":"health_doses","key":"therapy_id","as":"doses"}]}$j$::jsonb
  when 'health_appointments' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa visita non c'è più: ripristina prima la persona"},"children":[{"table":"health_reminders_sent","key":"appointment_id","as":"reminders_sent"}],"links":[{"table":"health_expenses","column":"appointment_id","as":"expense_links"}]}$j$::jsonb
  when 'health_expenses' then $j${"parent":{"table":"health_people","key":"person_id","missing":"La persona di questa spesa non c'è più: ripristina prima la persona"},"children":[{"table":"home_tax_items","key":"source_id","as":"tax_items","only":{"source":"health_expense"}}]}$j$::jsonb
  when 'home_pets' then $j${"children":[{"table":"home_pet_tasks","key":"pet_id","as":"tasks"},{"table":"home_pet_log","key":"pet_id","as":"log"}]}$j$::jsonb
  when 'home_pet_tasks' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"},"links":[{"table":"home_pet_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_pet_log' then $j${"parent":{"table":"home_pets","key":"pet_id","missing":"L'animale di questa voce non c'è più: ripristina prima l'animale"}}$j$::jsonb
  when 'home_garden_plants' then $j${"children":[{"table":"home_garden_tasks","key":"plant_id","as":"tasks"},{"table":"home_garden_log","key":"plant_id","as":"log"},{"table":"home_garden_photos","key":"plant_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_garden_tasks' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_log","column":"task_id","as":"log_links"}]}$j$::jsonb
  when 'home_garden_log' then $j${"parent":{"table":"home_garden_plants","key":"plant_id","missing":"La pianta di questa voce non c'è più: ripristina prima la pianta"},"links":[{"table":"home_garden_photos","column":"log_id","as":"photo_links"}]}$j$::jsonb
  when 'payment_plans' then $j${"children":[{"table":"payment_installments","key":"plan_id","as":"installments"}],"links":[{"table":"home_condo_decisions","column":"plan_id","as":"condo_links"}]}$j$::jsonb
  when 'payment_installments' then $j${"parent":{"table":"payment_plans","key":"plan_id","missing":"L'impegno di questa rata non c'è più: ripristina prima l'impegno"}}$j$::jsonb
  when 'family_documents' then $j${}$j$::jsonb
  when 'home_projects' then $j${"children":[{"table":"home_project_phases","key":"project_id","as":"phases"},{"table":"home_project_quotes","key":"project_id","as":"quotes"},{"table":"home_project_expenses","key":"project_id","as":"expenses"},{"table":"home_project_photos","key":"project_id","as":"photos","needs":"document_id"}]}$j$::jsonb
  when 'home_project_phases' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_project_quotes' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"},"links":[{"table":"home_project_expenses","column":"quote_id","as":"expense_links"}]}$j$::jsonb
  when 'home_project_expenses' then $j${"parent":{"table":"home_projects","key":"project_id","missing":"Il lavoro di questa voce non c'è più: ripristina prima il lavoro"}}$j$::jsonb
  when 'home_professionals' then $j${"links":[{"table":"home_project_quotes","column":"professional_id","as":"quote_links"},{"table":"maintenance_events","column":"professional_id","as":"event_links"}]}$j$::jsonb
  when 'home_stock_items' then $j${"links":[{"table":"health_therapies","column":"stock_item_id","as":"therapy_links"},{"table":"home_pets","column":"food_stock_item_id","as":"pet_links"},{"table":"home_pet_tasks","column":"stock_item_id","as":"pet_task_links"},{"table":"home_garden_tasks","column":"stock_item_id","as":"garden_task_links"}]}$j$::jsonb
  when 'home_automations' then $j${}$j$::jsonb
  when 'home_tax_items' then $j${}$j$::jsonb
  when 'home_vacation_plans' then $j${}$j$::jsonb
  when 'home_move_plans' then $j${"children":[{"table":"home_move_steps","key":"plan_id","as":"steps"}]}$j$::jsonb
  when 'utilities' then $j${"links":[{"table":"bills","column":"utility_id","as":"bill_links"},{"table":"home_vehicle_deadlines","column":"utility_id","as":"deadline_links"}]}$j$::jsonb
 end
$$;
revoke all on function private.v88_bin_config(text) from public, anon, authenticated;

-- Aggiunge a una riga quelle che se ne andrebbero con lei, livello dopo livello.
create or replace function private.v88_pack(item jsonb, cfg jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare child jsonb; list jsonb;
begin
 for child in select value from jsonb_array_elements(coalesce(cfg->'children', '[]'::jsonb)) loop
  execute format('select coalesce(jsonb_agg(to_jsonb(c)), ''[]''::jsonb) from public.%I c where c.%I = $1 and to_jsonb(c) @> $2', child->>'table', child->>'key')
   into list using (item->>'id')::uuid, coalesce(child->'only', '{}'::jsonb);
  if child ? 'children' then
   select coalesce(jsonb_agg(private.v88_pack(x.value, child)), '[]'::jsonb) into list from jsonb_array_elements(list) x;
  end if;
  item := item || jsonb_build_object(child->>'as', list);
 end loop;
 return item;
end $$;
revoke all on function private.v88_pack(jsonb, jsonb) from public, anon, authenticated;

-- Collegamenti facoltativi verso righe che non ci sono più: vuoti, come se ci fossero state quando
-- l'altra riga è stata tolta (vale per ogni chiave esterna «on delete set null» della tabella).
create or replace function private.v88_clean_links(tab text, item jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare link record; found_row boolean; gone boolean;
begin
 for link in select a.attname::text as col, k.confrelid::regclass::text as target
   from pg_catalog.pg_constraint k join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
   where k.contype = 'f' and k.confdeltype = 'n' and cardinality(k.conkey) = 1 and k.conrelid = format('public.%I', tab)::regclass loop
  if item->>link.col is null then continue; end if;
  execute format('select exists(select 1 from %s t where t.id = $1)', link.target) into found_row using (item->>link.col)::uuid;
  if not found_row then item := item || jsonb_build_object(link.col, null); end if;
 end loop;
 -- Una voce del 730 presa da una spesa che non c'è più resta come voce scritta a mano.
 if tab = 'home_tax_items' and coalesce(item->>'source', 'manual') <> 'manual' then
  gone := case item->>'source'
   when 'bill' then not exists(select 1 from public.bills x where x.id = (item->>'source_id')::uuid)
   when 'home_expense' then not exists(select 1 from public.home_expenses x where x.id = (item->>'source_id')::uuid)
   when 'project_expense' then not exists(select 1 from public.home_project_expenses x where x.id = (item->>'source_id')::uuid)
   when 'pet_log' then not exists(select 1 from public.home_pet_log x where x.id = (item->>'source_id')::uuid)
   when 'health_expense' then not exists(select 1 from public.health_expenses x where x.id = (item->>'source_id')::uuid)
   when 'installment' then not exists(select 1 from public.payment_installments x where x.id = (item->>'source_id')::uuid)
   else false end;
  if gone then item := item || '{"source":"manual","source_id":null}'::jsonb; end if;
 end if;
 return item;
end $$;
revoke all on function private.v88_clean_links(text, jsonb) from public, anon, authenticated;

-- Rimette una riga e quelle che se n'erano andate con lei.
create or replace function private.v88_put(tab text, item jsonb, cfg jsonb, fallback uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare child jsonb; part jsonb; found_row boolean;
begin
 perform private.v83_insert(tab, private.v88_clean_links(tab, private.v83_clean_links(item, fallback)));
 for child in select value from jsonb_array_elements(coalesce(cfg->'children', '[]'::jsonb)) loop
  for part in select value from jsonb_array_elements(coalesce(item->(child->>'as'), '[]'::jsonb)) loop
   execute format('select exists(select 1 from public.%I c where c.id = $1)', child->>'table') into found_row using (part->>'id')::uuid;
   if found_row then continue; end if;
   -- Una foto senza più il suo file non torna.
   if child ? 'needs' and not exists(select 1 from public.home_documents d where d.id = (part->>(child->>'needs'))::uuid) then continue; end if;
   perform private.v88_put(child->>'table', part || jsonb_build_object(child->>'key', item->>'id'), child, fallback);
  end loop;
 end loop;
end $$;
revoke all on function private.v88_put(text, jsonb, jsonb, uuid) from public, anon, authenticated;

-- Prima di eliminare: nel cestino con le righe collegate, e nel registro.
create or replace function private.v83_to_bin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); item jsonb := to_jsonb(old); cfg jsonb; owner_row jsonb; link jsonb; ids jsonb;
 owner_user uuid; owner_home uuid; entry_id uuid; what text;
begin
 -- Profondità 1: la riga che la persona ha chiesto di eliminare. In cascata è di più.
 if uid is null or pg_trigger_depth() > 1 or coalesce(current_setting('casa.ex_membro', true), '') <> ''
    or not exists(select 1 from auth.users u where u.id = uid) then
  return old;
 end if;
 cfg := private.v88_bin_config(tg_table_name);
 -- Lo spazio è scritto nella riga oppure nella voce a cui appartiene.
 owner_row := item;
 if not item ? 'home_id' then
  execute format('select to_jsonb(p) from public.%I p where p.id = $1', cfg#>>'{parent,table}') into owner_row using (item->>(cfg#>>'{parent,key}'))::uuid;
 end if;
 owner_user := (owner_row->>'user_id')::uuid; owner_home := (owner_row->>'home_id')::uuid;
 if owner_user is null or not exists(select 1 from auth.users u where u.id = owner_user)
    or (owner_home is not null and not exists(select 1 from public.homes h where h.id = owner_home)) then
  return old;
 end if;
 item := private.v88_pack(item, cfg);
 for link in select value from jsonb_array_elements(coalesce(cfg->'links', '[]'::jsonb)) loop
  execute format('select coalesce(jsonb_agg(x.id), ''[]''::jsonb) from public.%I x where x.%I = $1', link->>'table', link->>'column') into ids using old.id;
  item := item || jsonb_build_object(link->>'as', ids);
 end loop;
 what := left(coalesce(nullif(btrim(item->>'title'), ''), nullif(btrim(item->>'label'), ''), nullif(btrim(item->>'name'), ''),
  nullif(btrim(item->>'supplier'), ''), nullif(btrim(item->>'description'), ''), nullif(btrim(item->>'holder'), ''), 'Elemento'), 180);
 if what = 'Elemento' and tg_table_name = 'home_project_quotes' then
  select coalesce(left(p.name, 180), what) into what from public.home_professionals p where p.id = (item->>'professional_id')::uuid;
  what := coalesce(what, 'Elemento');
 end if;
 -- Chi non ha un nome fra le sue colonne lo prende qui, per il registro del ripristino.
 if not item ?| array['title','label','name'] then item := item || jsonb_build_object('label', what); end if;
 insert into public.home_recycle_bin(user_id, home_id, source_table, record_id, snapshot, deleted_by, hidden_from)
 values (owner_user, owner_home, tg_table_name, old.id, item, uid, nullif(owner_row->>'about_user', '')::uuid)
 on conflict (source_table, record_id) do update set deleted_at = now(), restored_at = null, snapshot = excluded.snapshot, deleted_by = excluded.deleted_by, hidden_from = excluded.hidden_from
 returning id into entry_id;
 if tg_table_name = 'home_professionals' then
  delete from public.home_recycle_bin_notes n where n.bin_id = entry_id;
  insert into public.home_recycle_bin_notes(bin_id, user_id, note, updated_at)
   select entry_id, n.user_id, n.note, n.updated_at from public.home_professional_notes n where n.professional_id = old.id;
 end if;
 -- Alcune tabelle scrivono già il registro da sole (v20_audit_changes).
 if not exists(select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = tg_relid and p.proname = 'v20_audit_changes' and (t.tgtype & 8) = 8) then
  insert into public.home_audit_log(user_id, home_id, actor_id, source_table, record_id, action, summary)
  values (owner_user, owner_home, uid, tg_table_name, old.id, 'DELETE', what);
 end if;
 return old;
end $$;
revoke all on function private.v83_to_bin() from public, anon, authenticated;

create or replace function private.v83_restore(entry public.home_recycle_bin) returns void
language plpgsql security definer set search_path = '' as $$
declare cfg jsonb := private.v88_bin_config(entry.source_table); item jsonb; parent jsonb; link jsonb;
begin
 if cfg is null then raise exception 'Tipo di elemento non recuperabile'; end if;
 item := private.v83_clean_links(entry.snapshot || jsonb_build_object('id', entry.record_id, 'home_id', entry.home_id), entry.user_id);
 -- Senza la voce a cui apparteneva (o se ora è in uno spazio in cui non si può scrivere) non torna.
 if cfg ? 'parent' and item->>(cfg#>>'{parent,key}') is not null then
  execute format('select to_jsonb(p) from public.%I p where p.id = $1', cfg#>>'{parent,table}') into parent using (item->>(cfg#>>'{parent,key}'))::uuid;
  if parent is null then raise exception '%', cfg#>>'{parent,missing}'; end if;
  if not private.v19_can_edit((parent->>'user_id')::uuid, (parent->>'home_id')::uuid) then raise exception 'Accesso negato'; end if;
 end if;
 -- Turni: chi nel frattempo è uscito dalla casa resta nel turno con il solo nome.
 if entry.source_table = 'home_chores' and entry.home_id is not null then
  item := jsonb_set(item, '{people}', (select jsonb_agg(case when p->>'user_id' is null
     or exists(select 1 from public.home_members m where m.home_id = entry.home_id and m.user_id = (p->>'user_id')::uuid) then p else p - 'user_id' end order by n)
   from jsonb_array_elements(item->'people') with ordinality x(p, n)));
 end if;
 -- Ricorrenze: la persona festeggiata resta collegata solo se è ancora nella casa.
 if entry.source_table = 'home_occasions' and item->>'about_user' is not null
    and (entry.home_id is null or not exists(select 1 from public.home_members m where m.home_id = entry.home_id and m.user_id = (item->>'about_user')::uuid)) then
  item := item || '{"about_user":null}'::jsonb;
 end if;
 -- L'autore delle utenze resta quello originale (v19_reference_guard).
 perform set_config('casa.ripristino', 'yes', true);
 perform private.v88_put(entry.source_table, item, cfg, entry.user_id);
 perform set_config('casa.ripristino', '', true);
 -- Le righe rimaste senza collegamento lo ritrovano, se nel frattempo non ne hanno preso un altro.
 for link in select value from jsonb_array_elements(coalesce(cfg->'links', '[]'::jsonb)) loop
  begin
   execute format('update public.%1$I x set %2$I = $1 where x.%2$I is null and x.id in (select (v.value#>>''{}'')::uuid from jsonb_array_elements($2) v)', link->>'table', link->>'column')
    using entry.record_id, coalesce(item->(link->>'as'), '[]'::jsonb);
  exception when check_violation or foreign_key_violation or raise_exception then
   null; -- La riga collegata nel frattempo è cambiata: la voce torna lo stesso, senza quel collegamento.
  end;
 end loop;
 if entry.source_table = 'home_professionals' then
  insert into public.home_professional_notes(professional_id, user_id, note, updated_at)
   select entry.record_id, n.user_id, n.note, n.updated_at from public.home_recycle_bin_notes n where n.bin_id = entry.id
   on conflict do nothing;
  delete from public.home_recycle_bin_notes n where n.bin_id = entry.id;
 end if;
end $$;
revoke all on function private.v83_restore(public.home_recycle_bin) from public, anon, authenticated;

-- Sostituite da private.v88_bin_config e private.v88_clean_links.
drop function if exists private.v83_bin_config(text);
drop function if exists private.v86_clean_condo(jsonb);

-- ===== Eliminare la casa o l'account con lavori, animali e piante =====
-- Quando si cancella una casa (o un account) il lavoro se ne va prima delle sue righe, e togliere il
-- documento o il professionista collegato le aggiorna ancora una volta: il controllo dei riferimenti non
-- trovava più il lavoro (o l'animale, o la pianta) e fermava tutta la cancellazione. Le due funzioni sono
-- quelle della v47 e della v59 con questo solo caso in più.
create or replace function public.v47_reference_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p_user uuid; p_home uuid; r_user uuid; r_home uuid; j jsonb := to_jsonb(new);
 o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
begin
 select user_id, home_id into p_user, p_home from public.home_projects where id = new.project_id;
 if not found then
  -- v8.8: il lavoro se n'è già andato e la riga sta per seguirlo.
  if tg_op = 'UPDATE' and new.project_id = old.project_id then return new; end if;
  raise exception 'Progetto non trovato';
 end if;
 -- I collegamenti che non cambiano sono già stati controllati (e il loro documento può essersene già andato con la casa).
 if o->>'project_id' is distinct from j->>'project_id' then o := null; end if;
 if j->>'professional_id' is not null and j->>'professional_id' is distinct from o->>'professional_id' then
  select user_id, home_id into r_user, r_home from public.home_professionals where id = (j->>'professional_id')::uuid;
  if not found or r_home is distinct from p_home or (r_home is null and r_user is distinct from p_user) then raise exception 'Professionista non appartenente allo spazio'; end if;
 end if;
 if j->>'document_id' is not null and j->>'document_id' is distinct from o->>'document_id' then
  select user_id, home_id into r_user, r_home from public.home_documents where id = (j->>'document_id')::uuid;
  if not found or r_home is distinct from p_home or (r_home is null and r_user is distinct from p_user) then raise exception 'Documento non appartenente allo spazio'; end if;
 end if;
 if j->>'quote_id' is not null and j->>'quote_id' is distinct from o->>'quote_id' and not exists(select 1 from public.home_project_quotes q where q.id = (j->>'quote_id')::uuid and q.project_id = new.project_id) then
  raise exception 'Preventivo di un altro progetto';
 end if;
 return new;
end $$;
revoke all on function public.v47_reference_guard() from public, anon, authenticated;

create or replace function private.v59_reference_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); o_user uuid; o_home uuid; r_user uuid; r_home uuid;
begin
 if tg_table_name in ('home_pets','home_tax_items') then
  o_user := (j->>'user_id')::uuid; o_home := (j->>'home_id')::uuid;
 elsif tg_table_name = 'home_garden_photos' then
  select p.user_id, p.home_id into o_user, o_home from public.home_garden_plants p where p.id = (j->>'plant_id')::uuid;
  if not found then
   if tg_op = 'UPDATE' and j->>'plant_id' = to_jsonb(old)->>'plant_id' then return new; end if;
   raise exception 'Pianta non trovata' using errcode = '23503';
  end if;
 else
  select p.user_id, p.home_id into o_user, o_home from public.home_pets p where p.id = (j->>'pet_id')::uuid;
  if not found then
   -- v8.8: l'animale se n'è già andato e la riga sta per seguirlo.
   if tg_op = 'UPDATE' and j->>'pet_id' = to_jsonb(old)->>'pet_id' then return new; end if;
   raise exception 'Animale non trovato' using errcode = '23503';
  end if;
 end if;
 if j->>'food_stock_item_id' is not null or j->>'stock_item_id' is not null then
  select s.user_id, s.home_id into r_user, r_home from public.home_stock_items s
   where s.id = coalesce(j->>'food_stock_item_id', j->>'stock_item_id')::uuid;
  if not found or not private.v59_same_space(r_user, r_home, o_user, o_home) then
   raise exception 'La scorta è di un altro spazio' using errcode = '23514';
  end if;
 end if;
 if j->>'document_id' is not null then
  select d.user_id, d.home_id into r_user, r_home from public.home_documents d where d.id = (j->>'document_id')::uuid;
  if not found or not private.v59_same_space(r_user, r_home, o_user, o_home) then
   raise exception 'Il documento è di un altro spazio' using errcode = '23514';
  end if;
 end if;
 if tg_table_name = 'home_pet_log' and j->>'task_id' is not null
    and not exists(select 1 from public.home_pet_tasks t where t.id = (j->>'task_id')::uuid and t.pet_id = (j->>'pet_id')::uuid) then
  raise exception 'Voce del piano di un altro animale' using errcode = '23514';
 end if;
 if tg_table_name = 'home_garden_photos' and j->>'log_id' is not null
    and not exists(select 1 from public.home_garden_log l where l.id = (j->>'log_id')::uuid and l.plant_id = (j->>'plant_id')::uuid) then
  raise exception 'Riga del registro di un''altra pianta' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v59_reference_guard() from public, anon, authenticated;

-- Un preventivo vuole un professionista o un fornitore scritto a mano: togliendo il professionista restava
-- senza nessuno dei due e l'eliminazione (anche della casa o dell'account) non riusciva. Ora ne tiene il nome.
create or replace function private.v88_keep_supplier() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 update public.home_project_quotes q set supplier = left(btrim(old.name), 120)
  where q.professional_id = old.id and char_length(btrim(q.supplier)) < 2;
 return old;
end $$;
revoke all on function private.v88_keep_supplier() from public, anon, authenticated;
drop trigger if exists v88_keep_supplier on public.home_professionals;
create trigger v88_keep_supplier before delete on public.home_professionals for each row execute function private.v88_keep_supplier();

do $$
declare t text;
begin
 foreach t in array array['health_people','health_therapies','health_appointments','health_expenses',
   'home_pets','home_pet_tasks','home_pet_log','home_garden_plants','home_garden_tasks','home_garden_log',
   'payment_plans','payment_installments','family_documents',
   'home_projects','home_project_phases','home_project_quotes','home_project_expenses',
   'home_professionals','home_stock_items','home_automations','home_tax_items',
   'home_vacation_plans','home_move_plans','utilities','home_gifts','home_worker_entries'] loop
  execute format('drop trigger if exists v83_to_bin on public.%I', t);
  execute format('create trigger v83_to_bin before delete on public.%I for each row execute function private.v83_to_bin()', t);
 end loop;
end $$;

commit;
