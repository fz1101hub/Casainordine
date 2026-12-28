-- Casa in Ordine: la pagina per l'altro genitore, senza account (scelta dell'utente del 28 dicembre 2026, giro 20).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v124_accordi.sql. Rieseguibile.
--
-- home_custody_links: i link di un calendario dei figli con due case. Si conserva solo l'impronta del codice (sha256): il codice
-- lo vede una volta sola chi lo crea. Un link dura da 1 a 400 giorni, si può revocare, e smette di funzionare se chi l'ha creato
-- non può più scrivere in quella casa. Chi lo crea sceglie se si vedono i soldi e il quaderno e se si può scrivere.
-- - v125_custody_link e v125_custody_link_revoke: creare e revocare, dall'app.
-- - v125_custody_open: che cosa vede chi apre il link; v125_custody_write: rispondere a una proposta, farne una, rispondere su
--   una spesa, segnarne una, scrivere nel quaderno. Le chiama solo il server (app/api/custody/[token]). Al massimo 60 scritture
--   al giorno per link. Le note private, le note del calendario e chi ha scritto che cosa nella casa non escono mai.
-- by_link: la proposta, la spesa o la risposta è arrivata dal link (serve per l'avviso). Limite: 5 link attivi per calendario.
begin;

alter table public.home_custody_requests add column if not exists by_link boolean not null default false;
alter table public.home_custody_costs add column if not exists by_link boolean not null default false;
alter table public.home_custody_costs add column if not exists answered_on date;
grant update (by_link) on public.home_custody_requests to authenticated;
grant update (by_link, answered_on) on public.home_custody_costs to authenticated;

create table if not exists public.home_custody_links (
 id uuid primary key default gen_random_uuid(),
 custody_id uuid not null references public.home_custody(id) on delete cascade,
 created_by uuid not null references auth.users(id) on delete cascade,
 label text not null default '' check (char_length(label) <= 60),
 show_money boolean not null default true,
 show_log boolean not null default true,
 can_write boolean not null default true,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 opened_at timestamptz,
 writes_on date,
 writes smallint not null default 0,
 created_at timestamptz not null default now()
);
create index if not exists idx_home_custody_links_custody on public.home_custody_links(custody_id);
create index if not exists idx_home_custody_links_created_by on public.home_custody_links(created_by);
comment on table public.home_custody_links is 'Figli con due case: link per l''altro genitore (solo l''impronta del codice).';
alter table public.home_custody_links enable row level security;
drop policy if exists v125_read on public.home_custody_links;
create policy v125_read on public.home_custody_links for select to authenticated using (private.v119_custody_access(custody_id, true));
revoke all on public.home_custody_links from anon, authenticated;
grant select (id, custody_id, created_by, label, show_money, show_log, can_write, expires_at, revoked_at, opened_at, created_at) on public.home_custody_links to authenticated;
grant select, insert, update, delete on public.home_custody_links to service_role;

create or replace function public.v125_custody_link(p_custody uuid, p_label text default '', p_money boolean default true, p_log boolean default true, p_write boolean default true, p_days int default 365) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare code text; made public.home_custody_links;
begin
 if (select auth.uid()) is null or not private.v119_custody_access(p_custody, true) then raise exception 'Accesso negato' using errcode = '42501'; end if;
 if p_days is null or p_days not between 1 and 400 or char_length(btrim(coalesce(p_label, ''))) > 60 then raise exception 'Durata o nome non validi' using errcode = '22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('home_custody_links:' || p_custody::text, 0));
 delete from public.home_custody_links l where l.custody_id = p_custody and least(l.expires_at, coalesce(l.revoked_at, l.expires_at)) < now() - interval '30 days';
 if (select count(*) from public.home_custody_links l where l.custody_id = p_custody and l.revoked_at is null and l.expires_at > now()) >= 5 then
  raise exception 'Ci sono già 5 link attivi per questo calendario: revocane uno.' using errcode = 'P0001';
 end if;
 code := encode(extensions.gen_random_bytes(32), 'hex');
 insert into public.home_custody_links(custody_id, created_by, label, show_money, show_log, can_write, token_hash, expires_at)
  values (p_custody, (select auth.uid()), btrim(coalesce(p_label, '')), coalesce(p_money, false), coalesce(p_log, false), coalesce(p_write, false), encode(extensions.digest(code, 'sha256'), 'hex'), now() + make_interval(days => p_days))
  returning * into made;
 return jsonb_build_object('token', code, 'id', made.id, 'custody_id', made.custody_id, 'label', made.label, 'show_money', made.show_money, 'show_log', made.show_log, 'can_write', made.can_write, 'expires_at', made.expires_at, 'revoked_at', null, 'opened_at', null, 'created_at', made.created_at);
end $$;
revoke all on function public.v125_custody_link(uuid, text, boolean, boolean, boolean, int) from public, anon;
grant execute on function public.v125_custody_link(uuid, text, boolean, boolean, boolean, int) to authenticated;

create or replace function public.v125_custody_link_revoke(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 update public.home_custody_links l set revoked_at = now() where l.id = target and l.revoked_at is null and private.v119_custody_access(l.custody_id, true);
 if not found then raise exception 'Link non trovato' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.v125_custody_link_revoke(uuid) from public, anon;
grant execute on function public.v125_custody_link_revoke(uuid) to authenticated;

-- Il link valido con quell'impronta: non scaduto, non revocato, creato da chi può ancora scrivere in quella casa.
create or replace function private.v125_link(p_hash text) returns public.home_custody_links
language sql stable security definer set search_path = '' as $$
 select l from public.home_custody_links l join public.home_custody c on c.id = l.custody_id
 where l.token_hash = p_hash and l.revoked_at is null and l.expires_at > now()
  and case when c.home_id is null then c.user_id = l.created_by
   else exists(select 1 from public.home_members m where m.home_id = c.home_id and m.user_id = l.created_by and m.role in ('owner','editor')) end
$$;
revoke all on function private.v125_link(text) from public, anon, authenticated;
grant execute on function private.v125_link(text) to service_role;

create or replace function public.v125_custody_open(p_hash text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare l public.home_custody_links; c public.home_custody; today date := (now() at time zone 'Europe/Rome')::date;
begin
 select * into l from private.v125_link(p_hash); if l.id is null then return null; end if;
 update public.home_custody_links x set opened_at = now() where x.id = l.id and (x.opened_at is null or x.opened_at < now() - interval '1 hour');
 select * into c from public.home_custody x where x.id = l.custody_id;
 return jsonb_build_object('custody_id', c.id, 'expires_at', l.expires_at, 'show_money', l.show_money, 'show_log', l.show_log, 'can_write', l.can_write,
  'plan', jsonb_build_object('id', c.id, 'children', c.children, 'home_a', c.home_a, 'home_b', c.home_b, 'parent_a', c.parent_a, 'parent_b', c.parent_b, 'starts_on', c.starts_on, 'ends_on', c.ends_on, 'nights', to_jsonb(c.nights),
   'swap_time', c.swap_time, 'swap_place', c.swap_place, 'swap_school', c.swap_school, 'share_a', c.share_a, 'reply_days', c.reply_days, 'refund_days', c.refund_days, 'here', case when c.here = 'a' then 'b' else 'a' end),
  'periods', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'custody_id', p.custody_id, 'name', p.name, 'rule', p.rule, 'from_on', p.from_on, 'to_on', p.to_on, 'from_offset', p.from_offset, 'to_offset', p.to_offset, 'even_place', p.even_place, 'odd_place', p.odd_place) order by p.created_at, p.id) from public.home_custody_periods p where p.custody_id = c.id), '[]'::jsonb),
  'days', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'custody_id', d.custody_id, 'on_date', d.on_date, 'place', d.place, 'note', d.note) order by d.on_date) from public.home_custody_days d where d.custody_id = c.id and d.on_date between today - 400 and today + 400), '[]'::jsonb),
  'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'custody_id', i.custody_id, 'title', i.title, 'follows', i.follows, 'place', i.place) order by i.title, i.id) from public.home_custody_items i where i.custody_id = c.id and i.follows), '[]'::jsonb),
  'requests', coalesce((select jsonb_agg(to_jsonb(r) - 'created_by' - 'by_link' order by r.from_on desc, r.id) from (select * from public.home_custody_requests q where q.custody_id = c.id and (q.state = 'open' or q.to_on >= today - 90) order by q.created_at desc limit 60) r), '[]'::jsonb),
  'costs', case when l.show_money then coalesce((select jsonb_agg(to_jsonb(k) - 'created_by' - 'by_link' - 'answered_on' order by k.on_date desc, k.id) from (select * from public.home_custody_costs q where q.custody_id = c.id and (q.settled_on is null or q.on_date >= today - 365) order by q.on_date desc limit 300) k), '[]'::jsonb) else '[]'::jsonb end,
  'support', case when l.show_money then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'custody_id', s.custody_id, 'payer', s.payer, 'amount_cents', s.amount_cents, 'due_day', s.due_day, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'revalued', s.revalued) order by s.starts_on) from public.home_custody_support s where s.custody_id = c.id), '[]'::jsonb) else '[]'::jsonb end,
  'payments', case when l.show_money then coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'custody_id', y.custody_id, 'month', y.month, 'paid_on', y.paid_on, 'amount_cents', y.amount_cents) order by y.month, y.id) from public.home_custody_payments y where y.custody_id = c.id), '[]'::jsonb) else '[]'::jsonb end,
  'log', case when l.show_log then coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'custody_id', g.custody_id, 'author', g.author, 'on_date', g.on_date, 'kind', g.kind, 'body', g.body, 'shared', true, 'created_at', g.created_at) order by g.on_date desc, g.created_at desc) from (select * from public.home_custody_log q where q.custody_id = c.id and q.shared and q.on_date >= today - 180 order by q.on_date desc, q.created_at desc limit 100) g), '[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke all on function public.v125_custody_open(text) from public, anon, authenticated;
grant execute on function public.v125_custody_open(text) to service_role;

-- p: quello che il server ha già controllato (lib/custody-link.mjs). Qui si ricontrolla chi può fare che cosa.
create or replace function public.v125_custody_write(p_hash text, p_what text, p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare l public.home_custody_links; c public.home_custody; side text; made uuid; r public.home_custody_requests; today date := (now() at time zone 'Europe/Rome')::date;
begin
 select * into l from private.v125_link(p_hash);
 if l.id is null or not l.can_write then raise exception 'Link non valido' using errcode = '42501'; end if;
 update public.home_custody_links x set writes = case when x.writes_on = today then x.writes + 1 else 1 end, writes_on = today where x.id = l.id and (x.writes_on is distinct from today or x.writes < 60);
 if not found then raise exception 'Troppe modifiche per oggi: riprova domani.' using errcode = 'P0001'; end if;
 select * into c from public.home_custody x where x.id = l.custody_id; side := case when c.here = 'a' then 'b' else 'a' end;
 if p_what = 'ask' then
  insert into public.home_custody_requests(custody_id, created_by, asked_by, from_on, to_on, place, back_from, back_to, message, by_link)
   values (c.id, null, side, (p->>'from_on')::date, (p->>'to_on')::date, p->>'place', (p->>'back_from')::date, (p->>'back_to')::date, left(coalesce(p->>'message', ''), 300), true) returning id into made;
 elsif p_what = 'answer' then
  select * into r from public.home_custody_requests q where q.id = (p->>'id')::uuid and q.custody_id = c.id and q.state = 'open' and q.asked_by <> side and q.to_on >= today for update;
  if r.id is null then raise exception 'Proposta non trovata' using errcode = 'P0002'; end if;
  if (p->>'yes')::boolean then
   insert into public.home_custody_days(custody_id, created_by, on_date, place, note)
    select c.id, null, (n->>'on_date')::date, n->>'place', left(coalesce(nullif(r.message, ''), p->>'note', ''), 80) from jsonb_array_elements(coalesce(p->'nights', '[]'::jsonb)) n
     where ((n->>'on_date')::date between r.from_on and r.to_on and n->>'place' = r.place) or ((n->>'on_date')::date between r.back_from and r.back_to and n->>'place' <> r.place)
    on conflict (custody_id, on_date) do update set place = excluded.place, note = excluded.note;
  end if;
  update public.home_custody_requests q set state = case when (p->>'yes')::boolean then 'yes' else 'no' end, answer = left(coalesce(p->>'text', ''), 300), answered_on = today, by_link = true where q.id = r.id returning q.id into made;
 elsif p_what = 'withdraw' then
  update public.home_custody_requests q set state = 'gone', answered_on = today, by_link = true where q.id = (p->>'id')::uuid and q.custody_id = c.id and q.state = 'open' and q.asked_by = side returning q.id into made;
 elsif p_what = 'cost' and l.show_money then
  insert into public.home_custody_costs(custody_id, created_by, title, kind, amount_cents, on_date, paid_by, planned, agreed, asked_on, sent_on, by_link)
   values (c.id, null, p->>'title', p->>'kind', (p->>'amount_cents')::int, (p->>'on_date')::date, side, (p->>'planned')::boolean, case when (p->>'planned')::boolean then 'asked' else '' end, case when (p->>'planned')::boolean then today end, case when (p->>'planned')::boolean then null else today end, true) returning id into made;
 elsif p_what = 'answer_cost' and l.show_money then
  update public.home_custody_costs k set agreed = case when (p->>'yes')::boolean then 'yes' else 'no' end, answer = left(coalesce(p->>'text', ''), 300), answered_on = today, by_link = true where k.id = (p->>'id')::uuid and k.custody_id = c.id and k.planned and k.agreed = 'asked' and k.paid_by <> side and k.settled_on is null returning k.id into made;
 elsif p_what = 'log' and l.show_log then
  insert into public.home_custody_log(custody_id, created_by, author, on_date, kind, body, shared) values (c.id, null, side, (p->>'on_date')::date, p->>'kind', p->>'body', true) returning id into made;
 end if;
 if made is null then raise exception 'Voce non trovata' using errcode = 'P0002'; end if;
 return made;
end $$;
revoke all on function public.v125_custody_write(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.v125_custody_write(text, text, jsonb) to service_role;

commit;
