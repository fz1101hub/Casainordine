-- Casa in Ordine: scadenze degli alimenti nelle Scorte (scelta dell'utente del 24 dicembre 2026).
-- Da eseguire una volta nel SQL Editor di Supabase, DOPO migrate_v83_annulla_novita.sql. Rieseguibile.
--
-- Nuove colonne di home_stock_items:
-- - place: dispensa, frigo o freezer (vuoto per detersivi, pile e tutto ciò che non è cibo);
-- - expiries: le scadenze, una per gruppo di pezzi con la stessa data ([{"on":"2026-12-28","qty":3}],
--   al massimo 12, in ordine di data). La somma non supera mai la quantità in casa: il resto non ha data;
-- - next_expiry: la più vicina, scritta dal database (indice per avvisi e Agenda);
-- - expiry_remind_days: quanti giorni prima avvisare (vuoto: nessun avviso).
-- Quando la quantità scende (il pulsante «−», una dose, un pasto dell'animale: tutti passano da
-- v46_adjust_stock) si consuma prima quello che scade prima, poi i pezzi senza data. Chi corregge la voce
-- a mano sceglie anche le date; se si scrive solo una quantità più bassa della somma, si toglie dal gruppo
-- più vicino. A zero, niente date.
-- user_alert_preferences.push_food e il tipo di avviso 'food' (lavoro giornaliero).
begin;

alter table public.home_stock_items add column if not exists place text;
alter table public.home_stock_items add column if not exists expiries jsonb not null default '[]'::jsonb;
alter table public.home_stock_items add column if not exists next_expiry date;
alter table public.home_stock_items add column if not exists expiry_remind_days smallint default 3;
alter table public.home_stock_items drop constraint if exists home_stock_items_place_check;
alter table public.home_stock_items add constraint home_stock_items_place_check check (place is null or place in ('pantry','fridge','freezer'));
alter table public.home_stock_items drop constraint if exists home_stock_items_expiry_remind_check;
alter table public.home_stock_items add constraint home_stock_items_expiry_remind_check check (expiry_remind_days is null or expiry_remind_days between 0 and 90);
create index if not exists idx_home_stock_items_expiry on public.home_stock_items(next_expiry) where next_expiry is not null;
comment on column public.home_stock_items.expiries is 'Scadenze per gruppo di pezzi: [{"on":"AAAA-MM-GG","qty":numero}], in ordine di data; la somma non supera quantity.';

-- Toglie `used` pezzi dalle scadenze, dalla più vicina.
create or replace function private.v84_consume(lots jsonb, used numeric) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare lot jsonb; kept jsonb := '[]'::jsonb; rest numeric := greatest(coalesce(used, 0), 0); pieces numeric;
begin
 for lot in select e.value from jsonb_array_elements(coalesce(lots, '[]'::jsonb)) e order by e.value->>'on' loop
  pieces := (lot->>'qty')::numeric;
  if rest >= pieces then rest := rest - pieces;
  else kept := kept || jsonb_build_array(jsonb_build_object('on', lot->>'on', 'qty', pieces - rest)); rest := 0;
  end if;
 end loop;
 return kept;
end $$;
revoke all on function private.v84_consume(jsonb, numeric) from public, anon;
grant execute on function private.v84_consume(jsonb, numeric) to authenticated, service_role;

create or replace function private.v84_stock_expiries() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lot jsonb; total numeric;
begin
 if tg_op = 'UPDATE' and new.expiries is not distinct from old.expiries then
  -- Quantità scritta senza toccare le date: ciò che non ci sta più è il più vicino alla scadenza.
  select coalesce(sum((e.value->>'qty')::numeric), 0) into total from jsonb_array_elements(new.expiries) e;
  if total > new.quantity then new.expiries := private.v84_consume(new.expiries, total - new.quantity); end if;
 end if;
 if new.expiries is null or jsonb_typeof(new.expiries) <> 'array' or jsonb_array_length(new.expiries) > 12 then
  raise exception 'Scadenze non valide (al massimo 12 date)' using errcode = '23514';
 end if;
 for lot in select e.value from jsonb_array_elements(new.expiries) e loop
  if jsonb_typeof(lot) <> 'object' or exists(select 1 from jsonb_object_keys(lot) k where k not in ('on','qty'))
     or coalesce(jsonb_typeof(lot->'on'), '') <> 'string' or coalesce(jsonb_typeof(lot->'qty'), '') <> 'number'
     or (lot->>'on') !~ '^\d{4}-\d{2}-\d{2}$' then
   raise exception 'Ogni scadenza ha una data e una quantità' using errcode = '23514';
  end if;
  begin perform (lot->>'on')::date; exception when others then raise exception 'Data di scadenza non valida' using errcode = '23514'; end;
  if round((lot->>'qty')::numeric, 2) <= 0 or (lot->>'qty')::numeric > 100000 then
   raise exception 'Quantità della scadenza non valida' using errcode = '23514';
  end if;
 end loop;
 -- Stessa data due volte: un gruppo solo. In ordine di data.
 select coalesce(jsonb_agg(jsonb_build_object('on', g.day, 'qty', g.qty) order by g.day), '[]'::jsonb), coalesce(sum(g.qty), 0), min(g.day)::date
  into new.expiries, total, new.next_expiry
  from (select e.value->>'on' as day, sum(round((e.value->>'qty')::numeric, 2)) as qty from jsonb_array_elements(new.expiries) e group by 1) g;
 if total > new.quantity then
  raise exception 'Le quantità con una scadenza superano quella in casa' using errcode = '23514';
 end if;
 return new;
end $$;
revoke all on function private.v84_stock_expiries() from public, anon, authenticated;
drop trigger if exists v84_stock_expiries on public.home_stock_items;
create trigger v84_stock_expiries before insert or update on public.home_stock_items
 for each row execute function private.v84_stock_expiries();

grant update (place, expiries, expiry_remind_days) on public.home_stock_items to authenticated;

-- «−» e «+» come nella v46 (stessi permessi di chi chiama, quantità tra 0 e 100.000), e con il «−» si
-- consuma prima quello che scade prima.
create or replace function public.v46_adjust_stock(p_item uuid, p_delta numeric) returns numeric
language plpgsql security invoker set search_path = '' as $$
declare result numeric;
begin
 if p_delta is null or abs(p_delta) > 100000 then raise exception 'Variazione non valida' using errcode = '22023'; end if;
 update public.home_stock_items set quantity = least(100000, greatest(0, quantity + p_delta)),
   expiries = case when p_delta < 0 then private.v84_consume(expiries, -p_delta) else expiries end
  where id = p_item returning quantity into result;
 if not found then raise exception 'Scorta non trovata' using errcode = 'P0002'; end if;
 return result;
end $$;
revoke all on function public.v46_adjust_stock(uuid, numeric) from public, anon;
grant execute on function public.v46_adjust_stock(uuid, numeric) to authenticated;

-- ===== Preferenze e avvisi =====
alter table public.user_alert_preferences add column if not exists push_food boolean not null default true;
alter table public.user_alerts drop constraint if exists user_alerts_kind_check;
alter table public.user_alerts add constraint user_alerts_kind_check
 check (kind in ('contract','maintenance','warranty','meter','missing_bill','mail_sync','move','savings','fraud','automation','garden','pet','weather','health','document','installment','tax','bill_high','year_report','price_lock','waste','chore','staff','food'));

commit;
