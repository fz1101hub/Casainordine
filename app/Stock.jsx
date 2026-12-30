'use client';
// Scorte domestiche (Fase 2, 3.3): quantità con − e +, soglia di riordino e proposta per la lista
// della spesa. Nella lista va solo quello che la persona sceglie (niente aggiunte silenziose).
// Dalla v84 le scadenze (lib/food.mjs): «Da usare presto» in cima, «Finito» con «Annulla»; con il «−» si
// consuma prima quello che scade prima.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Minus, Plus, Pencil, Trash2, ShoppingBasket, Copy, Info, CalendarClock, Check, X } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { showForm } from './form-focus';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { changedFields } from '../lib/changed-fields.mjs';
import { notifyDeleted } from './use-undo-delete';
import { groupFor, priceGroups } from '../lib/grocery-prices.mjs';
import { STOCK_UNITS, STOCK_LIMITS, normalizeStockItem, stockStatus, stepFor, adjustQuantity, shoppingProposal, sortStock, titleKey } from '../lib/stock.mjs';
import { FOOD_PLACES, FOOD_LIMITS, REMIND_CHOICES, normalizeExpiries, lotRows, lotsOf, consumeLots, useSoon as foodToUse } from '../lib/food.mjs';
import { todayRome } from '../lib/dates.mjs';
import DecimalInput from './DecimalInput';
import { useLatestRequest, useStableCallback } from './use-stable';
import ShowMore from './ShowMore';
import { numberFormat } from '../lib/formats.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const blank = () => ({ id: null, name: '', unit: 'pcs', quantity: '1', threshold: '1', usual_buy: '1', location: '', place: '', remind: String(FOOD_LIMITS.defaultRemind), lots: [{ on: '', qty: '' }] });
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function StockSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, locale, date, money } = useLanguage();
  const today = todayRome();
  // Messaggi sempre con la pagina e la lingua di adesso; conta solo l'ultima lettura (app/use-stable.js).
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [items, setItems] = useState([]), [shopping, setShopping] = useState([]), [prices, setPrices] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(blank());
  // Prima della v84 le colonne delle scadenze non ci sono: il modulo resta quello di prima.
  const [hasExpiry, setHasExpiry] = useState(true);
  const writable = demo || canWrite;
  const number = value => numberFormat(locale, { maximumFractionDigits: 2 }).format(Number(value) || 0);
  // «1 confezione», «2 confezioni»: il singolare solo per esattamente uno.
  const amount = (value, unit) => `${number(value)} ${tr((Number(value) === 1 ? 'stock.unitOne.' : 'stock.unit.') + unit)}`;

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
  const [stock, list, points] = await Promise.all([
      scope(client.from('home_stock_items').select('*')).order('name').limit(STOCK_LIMITS.perSpace),
      homeId ? client.from('home_shopping').select('title').eq('home_id', homeId).eq('checked', false).limit(300) : { data: [] },
      // Sono un di più: senza prezzi (o senza la migrazione) la proposta resta com'è.
      scope(client.from('home_price_points').select('id,product,shop,price_cents,amount,unit,promo,seen_on,created_at')).order('seen_on', { ascending: false }).limit(1000),
    ]);
    if (!fresh()) return;
    setLoading(false);
    if (stock.error) {
      if (MISSING_TABLE.has(stock.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(stock.error, trNow),{error:true}); }
      return;
    }
    setMissing(false); setItems(stock.data || []);
    setHasExpiry(!stock.data?.length || 'expiries' in stock.data[0]); setShopping((list.data || []).map(row => row.title)); setPrices(points.data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setItems([]); setShopping([]); setPrices([]); setForm(blank()); load(); }, [load]);

  const sorted = useMemo(() => sortStock(items), [items]), [stockRows, setStockRows] = useState(60);
  useEffect(() => { setStockRows(60); }, [homeId]);
  const proposal = useMemo(() => shoppingProposal(items, shopping), [items, shopping]);
  // «Meno caro da…» accanto a quello che sta finendo, solo con almeno due negozi da confrontare (lib/grocery-prices.mjs).
  const groups = useMemo(() => priceGroups(prices, today), [prices, today]), cheapest = name => { const g = groupFor(name, groups); return g && g.shops.length > 1 ? tr('stock.cheapest', { shop: g.best.shop, price: `${money(g.best.price)}/${tr('stock.per.' + g.unit)}` }) : ''; };
  const toBuy = proposal.filter(entry => !entry.inList);
  const soon = useMemo(() => foodToUse(items, today), [items, today]);
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
  const expiryText = (on, days) => (days < 0 ? tr('stock.expiredOn', { date: day(on) }) : days === 0 ? tr('stock.expiresToday') : days === 1 ? tr('stock.expiresTomorrow') : tr('stock.expiresOn', { date: day(on) }));

  async function save(event) {
    event.preventDefault();
    const result = normalizeStockItem(form);
    if (result.error) { onNotify(tr(result.error),{error:true}); return; }
    if (!form.id && items.length >= STOCK_LIMITS.perSpace) { onNotify(tr('stock.error.limit'),{error:true}); return; }
    const value = result.value;
    if (hasExpiry) {
      const expiries = normalizeExpiries(form.lots, value.quantity);
      if (expiries.error) { onNotify(tr(expiries.error), { error: true }); return; }
      Object.assign(value, { place: FOOD_PLACES.includes(form.place) ? form.place : null, expiries: expiries.value, expiry_remind_days: form.remind === '' ? null : Number(form.remind) });
    }
    if (demo) setItems(list => (form.id ? list.map(i => (i.id === form.id ? { ...i, ...value } : i)) : [...list, { ...value, id: uid() }]));
    else {
      setWorking(true);
      let result = { error: null };
      if (form.id) {
        // Solo ciò che è cambiato qui; quantità e scadenze solo se nessuno le ha cambiate nel frattempo.
        const patch = changedFields(form.original, value);
        if (Object.keys(patch).length) {
          let q = client.from('home_stock_items').update(patch).eq('id', form.id);
          if ('quantity' in patch || 'expiries' in patch) q = q.eq('quantity', form.original.quantity);
          result = await q.select('id');
        }
      } else result = await client.from('home_stock_items').insert({ ...value, home_id: homeId || null });
      setWorking(false);
      if (result.error) { onNotify(friendlyError(result.error, tr),{error:true}); return; }
      if (form.id && result.data && !result.data.length) { onNotify(tr('v32.flow.changedByOther'), { error: true }); await load(); setForm(blank()); return; }
      await load();
    }
    onNotify(tr(form.id ? 'stock.updated' : 'stock.saved'));
    setForm(blank());
  }

  // − e +: in un account passano dalla funzione del database, che non perde i tocchi fatti insieme.
  async function change(item, direction) {
    const delta = direction * stepFor(item.unit);
    let next = adjustQuantity(item.quantity, delta);
    if (!demo) {
      const { data, error } = await client.rpc('v46_adjust_stock', { p_item: item.id, p_delta: delta });
      if (error) { onNotify(friendlyError(error, tr),{error:true}); return; }
      next = Number(data);
    }
    setItems(list => list.map(i => (i.id === item.id ? { ...i, quantity: next, expiries: direction < 0 ? consumeLots(lotsOf(i), -delta) : i.expiries } : i)));
    if (direction < 0 && stockStatus({ ...item, quantity: next }) !== 'ok' && stockStatus(item) === 'ok') onNotify(tr('stock.nowLow', { name: item.name }));
    // I pezzi appena aggiunti non hanno una data: si può indicarla subito.
    if (direction > 0 && hasExpiry && (item.place || lotsOf(item).length)) onNotify(tr('stock.addedNoDate', { name: item.name }), { action: { text: tr('stock.setExpiry'), label: tr('stock.setExpiryNamed', { name: item.name }), run: () => edit({ ...item, quantity: next }, true) } });
  }

  // «Finito»: tutti i pezzi del gruppo che scade prima, usati o buttati; con «Annulla».
  async function finish({ item, qty }) {
    const before = { quantity: Number(item.quantity), expiries: lotsOf(item) };
    let next = adjustQuantity(item.quantity, -qty);
    if (!demo) {
      const { data, error } = await client.rpc('v46_adjust_stock', { p_item: item.id, p_delta: -qty });
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
      next = Number(data);
    }
    const patch = value => setItems(list => list.map(i => (i.id === item.id ? { ...i, ...value } : i)));
    patch({ quantity: next, expiries: consumeLots(before.expiries, qty) });
    onNotify(tr('stock.finishedDone', { name: item.name, quantity: amount(qty, item.unit) }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: item.name }), run: async () => {
      if (!demo) {
        // Solo se nel frattempo la quantità non è cambiata (un'altra persona, un altro telefono).
        const back = await client.from('home_stock_items').update(before).eq('id', item.id).eq('quantity', next).select('id');
        if (back.error) { onNotify(friendlyError(back.error, tr), { error: true }); return; }
        if (!(back.data || []).length) { onNotify(tr('stock.undoLate'), { error: true }); return; }
      }
      patch(before);
      onNotify(tr('undo.done'));
    } } });
  }

  function edit(item, addDate = false) {
    const rows = lotRows(item);
    // Con pezzi nuovi: la data di prima resta ai pezzi di prima e c'è una riga vuota per i nuovi.
    const lots = addDate && rows.length ? [...lotsOf(item).map(l => ({ on: l.on, qty: String(l.qty) })), { on: '', qty: '' }] : rows.length ? rows : [{ on: '', qty: '' }];
    setForm({ id: item.id, original: item, name: item.name, unit: item.unit, quantity: String(item.quantity), threshold: String(item.threshold), usual_buy: String(item.usual_buy), location: item.location || '',
      place: item.place || '', remind: item.expiry_remind_days === null ? '' : String(item.expiry_remind_days ?? FOOD_LIMITS.defaultRemind), lots });
    showForm('stock-form');
  }

  async function remove(item) {
    if (!(await askConfirm(tr('stock.deleteConfirm'), { danger: true }))) return;
    if (!demo) {
      const { error } = await client.from('home_stock_items').delete().eq('id', item.id);
      if (error) { onNotify(friendlyError(error, tr),{error:true}); return; }
    }
    setItems(list => list.filter(i => i.id !== item.id));
    if (form.id === item.id) setForm(blank());
    await notifyDeleted({ client, demo, table: 'home_stock_items', id: item.id, title: item.name, message: tr('stock.deleted'), tr, onNotify, reload: load,
      restore: () => { setItems(list => [...list, item]); } });
  }

  // Nella lista della spesa della casa: solo le scorte scelte, una volta sola.
  async function addToShopping(entries) {
    const rows = entries.filter(entry => !shopping.some(title => titleKey(title) === titleKey(entry.item.name)))
      .map(({ item }) => ({ home_id: homeId, title: item.name, quantity: amount(item.usual_buy, item.unit).slice(0, 40) }));
    if (!rows.length) return;
    const { error } = await client.from('home_shopping').insert(rows);
    if (error) { onNotify(friendlyError(error, tr),{error:true}); return; }
    setShopping(list => [...list, ...rows.map(row => row.title)]);
    onNotify(rows.length === 1 ? tr('stock.addedOne', { name: rows[0].title }) : tr('stock.addedMany', { count: rows.length }));
  }

  // Senza una casa condivisa la lista della spesa non c'è: si copia il testo da incollare dove serve.
  async function copyList() {
    const text = proposal.map(({ item }) => `- ${item.name}: ${amount(item.usual_buy, item.unit)}`).join('\n');
    try { await navigator.clipboard.writeText(text); onNotify(tr('stock.copied')); }
    catch { onNotify(tr('stock.copyFailed'),{error:true}); }
  }

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const setLot = (index, patch) => setForm(f => ({ ...f, lots: f.lots.map((l, i) => (i === index ? { ...l, ...patch } : l)) }));
  const statusLabel = status => tr('stock.status.' + status);

  return <div className="extra-main stock">
    <div className="page-heading"><div><div className="eyebrow">{tr('stock.eyebrow')}</div><h1>{tr('nav.stock')}</h1><p>{tr('stock.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('stock.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('stock.demo')}</p></div>}
    {!demo && !missing && !canWrite && <div className="informative"><Info size={17} /><p>{tr('stock.readOnly')}</p></div>}
    {!missing && <div className="extra-layout">
      <section className="panel extra-panel">
        {soon.length > 0 && <div className="stock-soon">
          <h2><CalendarClock size={19} /> {tr('stock.soonTitle')}</h2>
          <ul>{soon.map(entry => <li key={entry.item.id}>
            <span><b>{entry.item.name}</b> · {amount(entry.qty, entry.item.unit)}{entry.item.place ? ' · ' + tr('stock.place.' + entry.item.place) : ''} <span className={`extra-pill stock-${entry.state === 'expired' ? 'out' : 'low'}`}>{expiryText(entry.on, entry.days)}</span></span>
            {writable && <button type="button" className="btn btn-soft" aria-label={tr('stock.finishedNamed', { name: entry.item.name, quantity: amount(entry.qty, entry.item.unit) })} onClick={() => finish(entry)}><Check size={15} /> {tr('stock.finished')}</button>}
          </li>)}</ul>
          <small className="muted">{tr('stock.useByNote')}</small>
        </div>}
        {proposal.length > 0 && <div className="stock-proposal">
          <h2><ShoppingBasket size={19} /> {tr('stock.toBuy')}</h2>
          <p className="muted">{tr(homeId ? 'stock.proposalHelp' : 'stock.proposalHelpPersonal')}</p>
          <ul>{proposal.map(({ item, status, inList }) => <li key={item.id}>
            <span><b>{item.name}</b> · {amount(item.usual_buy, item.unit)} <span className={`extra-pill stock-${status}`}>{statusLabel(status)}</span>{cheapest(item.name) && <small className="stock-cheapest">{cheapest(item.name)}</small>}</span>
            {homeId && canWrite && !demo && (inList ? <small className="muted">{tr('stock.inList')}</small>
              : <button className="btn btn-soft" aria-label={tr('stock.addToListNamed', { name: item.name })} onClick={() => addToShopping([{ item }])}><Plus size={15} /> {tr('stock.addToList')}</button>)}
          </li>)}</ul>
          <div className="extra-buttons">
            {homeId && canWrite && !demo && toBuy.length > 1 && <button className="btn btn-primary" onClick={() => addToShopping(toBuy)}>{tr('stock.addAll', { count: toBuy.length })}</button>}
            <button className="btn btn-soft" onClick={copyList}><Copy size={15} /> {tr('stock.copyList')}</button>
          </div>
        </div>}
        <h2>{tr('stock.list')}</h2>
        {writable && items.length > 0 && <button type="button" className="btn btn-soft" onClick={() => { setForm(blank()); showForm('stock-form'); }}><Plus size={15} /> {tr('stock.new')}</button>}
        {loading ? <p className="muted">{tr('general.loading')}</p> : !items.length ? <p className="muted">{tr('stock.empty')}</p> :
        <div className="extra-list">{sorted.slice(0, stockRows).map(item => {
          const status = stockStatus(item);
          return <div key={item.id} className={`extra-item stock-item stock-${status}`}>
            <div><b>{item.name} {status !== 'ok' && <span className={`extra-pill stock-${status}`}>{statusLabel(status)}</span>}</b>
              <small>{tr('stock.line', { quantity: amount(item.quantity, item.unit), threshold: amount(item.threshold, item.unit) })}{item.place ? ' · ' + tr('stock.place.' + item.place) : ''}{item.location ? ' · ' + item.location : ''}</small>
              {lotsOf(item).length > 0 && <small>{tr('stock.expiriesLine', { list: lotsOf(item).map(l => (l.qty === Number(item.quantity) ? day(l.on) : `${day(l.on)} (${number(l.qty)})`)).join(', ') })}</small>}</div>
            {writable && <div className="stock-actions">
              <button className="icon-button" aria-label={tr('stock.less', { name: item.name })} title={tr('stock.less', { name: item.name })} disabled={Number(item.quantity) <= 0} onClick={() => change(item, -1)}><Minus size={16} /></button>
              <strong aria-live="polite">{number(item.quantity)}</strong>
              <button className="icon-button" aria-label={tr('stock.more', { name: item.name })} title={tr('stock.more', { name: item.name })} onClick={() => change(item, 1)}><Plus size={16} /></button>
              <button className="icon-button" aria-label={tr('stock.editNamed', { name: item.name })} title={tr('stock.edit')} onClick={() => edit(item)}><Pencil size={15} /></button>
              <button className="icon-button danger" aria-label={tr('stock.deleteNamed', { name: item.name })} title={tr('stock.delete')} onClick={() => remove(item)}><Trash2 size={15} /></button>
            </div>}
          </div>;
        })}</div>}
        <ShowMore shown={Math.min(stockRows, sorted.length)} total={sorted.length} step={60} onMore={setStockRows} />
      </section>
      <section className="panel extra-panel">
        <h2><Package size={19} /> {tr(form.id ? 'stock.edit' : 'stock.new')}</h2>
        {!writable ? <p className="muted">{tr('stock.readOnlyShort')}</p> :
        <form id="stock-form" className="extra-form" onSubmit={save}>
          <Field label={tr('stock.name')}><input required minLength={2} maxLength={STOCK_LIMITS.name} value={form.name} placeholder={tr('stock.namePlaceholder')} onChange={e => set({ name: e.target.value })} /></Field>
          <div className="extra-row">
            <Field label={tr('stock.quantity')}><DecimalInput decimals={2} required min="0" max={STOCK_LIMITS.maxQuantity} value={form.quantity} onChange={e => set({ quantity: e.target.value })} /></Field>
            <Field label={tr('stock.unit')}><select value={form.unit} onChange={e => set({ unit: e.target.value })}>{STOCK_UNITS.map(unit => <option key={unit} value={unit}>{tr('stock.unit.' + unit)}</option>)}</select></Field>
          </div>
          <div className="extra-row">
            <Field label={tr('stock.threshold')}><DecimalInput decimals={2} required min="0" max={STOCK_LIMITS.maxQuantity} value={form.threshold} onChange={e => set({ threshold: e.target.value })} /></Field>
            <Field label={tr('stock.usualBuy')}><DecimalInput decimals={2} required min="0.01" max={STOCK_LIMITS.maxQuantity} value={form.usual_buy} onChange={e => set({ usual_buy: e.target.value })} /></Field>
          </div>
          <Field label={tr('stock.location')}><input maxLength={STOCK_LIMITS.location} value={form.location} placeholder={tr('stock.locationPlaceholder')} onChange={e => set({ location: e.target.value })} /></Field>
          {hasExpiry && <>
            <Field label={tr('stock.place')}><select value={form.place} onChange={e => set({ place: e.target.value })}><option value="">{tr('stock.place.none')}</option>{FOOD_PLACES.map(p => <option key={p} value={p}>{tr('stock.place.' + p)}</option>)}</select></Field>
            <fieldset className="stock-expiries"><legend>{tr('stock.expiry')}</legend>
              {form.lots.map((lot, i) => <div key={i} className="stock-expiry-row">
                <Field label={form.lots.length > 1 ? tr('stock.expiryDate', { row: i + 1 }) : tr('stock.expiryDateOnly')}><input type="date" min="2000-01-01" max="2100-12-31" value={lot.on} onChange={e => setLot(i, { on: e.target.value })} /></Field>
                <Field label={form.lots.length > 1 ? tr('stock.expiryQty', { row: i + 1 }) : tr('stock.expiryQtyOnly')}><DecimalInput decimals={2} min="0.01" max={STOCK_LIMITS.maxQuantity} value={lot.qty} placeholder={tr('stock.expiryQtyPlaceholder')} onChange={e => setLot(i, { qty: e.target.value })} /></Field>
                {form.lots.length > 1 && <button type="button" className="icon-button danger" aria-label={tr('stock.expiryRemove', { row: i + 1 })} title={tr('stock.expiryRemove', { row: i + 1 })} onClick={() => setForm(f => ({ ...f, lots: f.lots.filter((_, n) => n !== i) }))}><X size={15} /></button>}
              </div>)}
              {form.lots.length < FOOD_LIMITS.lots && form.lots.some(l => l.on) && <button type="button" className="btn btn-soft" onClick={() => setForm(f => ({ ...f, lots: [...f.lots, { on: '', qty: '' }] }))}><Plus size={14} /> {tr('stock.expiryAdd')}</button>}
              <small className="muted">{tr('stock.expiryHelp')}</small>
            </fieldset>
            {form.lots.some(l => l.on) && <Field label={tr('stock.remind')}><select value={form.remind} onChange={e => set({ remind: e.target.value })}><option value="">{tr('stock.remindNone')}</option>
              {[...new Set([...REMIND_CHOICES.map(String), ...(form.remind ? [form.remind] : [])])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{Number(n) === 0 ? tr('stock.remindSameDay') : tr('stock.remindDays', { count: Number(n) })}</option>)}</select></Field>}
          </>}
          <div className="extra-buttons">
            <button className="btn btn-primary" disabled={working}>{tr(form.id ? 'stock.update' : 'stock.save')}</button>
            {form.id && <button type="button" className="btn btn-soft" onClick={() => setForm(blank())}>{tr('stock.cancel')}</button>}
          </div>
        </form>}
      </section>
    </div>}
  </div>;
}

// I testi della sezione arrivano quando la si apre (lib/i18n-dicts/<lingua>.stock.json).
export default withSection('stock', StockSection);
