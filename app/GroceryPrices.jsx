'use client';
// Prezzi della spesa (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v105), sotto la lista: dove costa meno un
// prodotto, al chilo, al litro o al pezzo, com'è cambiato e quanto verrebbe la lista di adesso in ogni negozio. Le voci
// della lista ricevono «Meno caro da…» con onHints. I calcoli sono in lib/grocery-prices.mjs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { useStableCallback } from './use-stable';
import DecimalInput from './DecimalInput';
import { todayRome } from '../lib/dates.mjs';
import { fold } from '../lib/search-text.mjs';
import { PACK_UNITS, PRICE_LIMITS as L, knownNames, listEstimate, normalizePricePoint, packOf, priceGroups, unitPrice } from '../lib/grocery-prices.mjs';
import { numberFormat } from '../lib/formats.mjs';

const SHOWN = 12, SEARCH_FROM = 8, HISTORY = 12;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function GroceryPricesSection({ client, demo, user, homeId, canWrite, shopping = [], onHints = () => {}, onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_price_points' });
  const [form, setForm] = useState(null), [query, setQuery] = useState(''), [all, setAll] = useState(false), productField = useRef(null);
  const today = todayRome(), groups = useMemo(() => priceGroups(rows, today), [rows, today]), estimate = useMemo(() => listEstimate(shopping, groups), [shopping, groups]);
  const shops = useMemo(() => knownNames(rows, 'shop'), [rows]), products = useMemo(() => [...new Set([...shopping.filter(s => !s.checked).map(s => s.title), ...knownNames(rows, 'product')])].slice(0, 300), [rows, shopping]);
  const euro = value => numberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: value < 0.1 ? 3 : 2 }).format(value), per = (value, unit) => `${euro(value)}/${tr('prices.unit.' + unit)}`, day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const percent = value => numberFormat(locale, { style: 'percent', signDisplay: 'exceptZero' }).format(value / 100), pack = p => { const x = packOf(p); return `${numberFormat(locale, { maximumFractionDigits: 3 }).format(x.amount)} ${tr('prices.unit.' + x.unit)}`; };
  // Il suggerimento accanto a ogni voce da comprare, solo quando ci sono almeno due negozi da confrontare.
  const hints = useMemo(() => Object.fromEntries(estimate.items.filter(i => i.group?.shops.length > 1).map(i => [i.id, tr('prices.hint', { shop: i.group.best.shop, price: per(i.group.best.price, i.group.unit) })])), [estimate, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const share = useStableCallback(onHints); useEffect(() => { share(hints); }, [hints, share]); useEffect(() => () => share({}), [share]);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const start = patch => setForm({ id: null, product: '', shop: shops[0] || '', price: '', amount: 1, unit: 'pz', promo: false, seen_on: today, ...patch });
  // Scrivendo un prodotto già segnato la confezione si propone uguale all'ultima.
  const setProduct = value => { const known = !form.id && rows.length ? groups.find(g => fold(g.name).trim() === fold(value).trim()) : null; set({ product: value, ...(known ? packOf(known.points[0]) : {}) }); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizePricePoint(form, { today, points: rows });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.rows) { onNotify(tr('prices.error.limit'), { error: true }); return; }
    if (!(await save(form.id, result.value))) return;
    onNotify(tr('prices.saved', { product: result.value.product }));
    // Al supermercato se ne segnano parecchi di fila: il modulo resta aperto con lo stesso negozio e lo stesso giorno.
    if (form.id) setForm(null); else { start({ shop: result.value.shop, seen_on: result.value.seen_on }); productField.current?.focus(); }
  }); };
  const drop = p => { const title = `${p.product}, ${p.shop}`; return remove(p, { title, question: tr('prices.deleteConfirm', { title, date: day(p.seen_on) }), message: tr('prices.deleted', { title }), confirmLabel: tr('prices.delete') }); };
  const edit = p => { const x = packOf(p); setForm({ id: p.id, product: p.product, shop: p.shop, price: p.price_cents / 100, amount: x.amount, unit: x.unit, promo: p.promo, seen_on: p.seen_on }); };
  const preview = () => { const { value } = normalizePricePoint({ ...form, product: form.product || '-', shop: form.shop || '-' }, { today }); return value && (value.amount !== 1 || value.unit !== 'pz') ? tr('prices.preview', { price: per(unitPrice(value), value.unit) }) : ''; };
  const priceForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'prices.editTitle' : 'prices.add')}</h3>
    <div className="extra-row"><Field label={tr('prices.product')}><input ref={productField} required list="price-products" maxLength={L.product} value={form.product} onChange={e => setProduct(e.target.value)} /></Field><Field label={tr('prices.shop')}><input required list="price-shops" maxLength={L.shop} value={form.shop} onChange={e => set({ shop: e.target.value })} /></Field></div>
    <datalist id="price-products">{products.map(p => <option key={p} value={p} />)}</datalist><datalist id="price-shops">{shops.map(s => <option key={s} value={s} />)}</datalist>
    <Field label={tr('prices.price')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={form.price} onChange={e => set({ price: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('prices.amount')}><DecimalInput required decimals={3} min="0.001" max={L.maxAmount} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr('prices.unitLabel')}><select value={form.unit} onChange={e => set({ unit: e.target.value })}>{Object.keys(PACK_UNITS).map(u => <option key={u} value={u}>{tr('prices.unitName.' + u)}</option>)}</select></Field></div>
    <Field label={tr('prices.seenOn')}><input type="date" required max={today} value={form.seen_on} onChange={e => set({ seen_on: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.promo} onChange={e => set({ promo: e.target.checked })} /> {tr('prices.promoLabel')}</label>
    {preview() && <p className="price-preview" role="status">{preview()}</p>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('prices.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('prices.close')}</button></div></form>;
  const found = query.trim() ? groups.filter(g => fold(g.name).includes(fold(query.trim())) || g.points.some(p => fold(p.shop).includes(fold(query.trim())))) : groups, list = all || query.trim() ? found : found.slice(0, SHOWN);
  const rivals = estimate.shops.filter(s => s.complete), gain = rivals.length > 1 ? Math.round((rivals[rivals.length - 1].total - rivals[0].total) * 100) / 100 : 0;

  return <section className="panel hub-panel cards prices" aria-labelledby="prices-title"><h2 id="prices-title"><Tag size={20} aria-hidden="true" /> {tr('prices.title')}</h2><p>{tr('prices.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('prices.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {estimate.priced > 0 && <div className="price-list-estimate"><h3>{tr('prices.listTitle')}</h3><p>{estimate.priced === estimate.total ? tr('prices.listAll') : tr('prices.listCount', { total: estimate.total, priced: estimate.priced })}</p>
        <ul>{estimate.shops.slice(0, 5).map(s => <li key={s.shop}><span>{s.shop}{!s.complete && <small>{tr('prices.listPartial', { priced: s.count, total: estimate.priced })}</small>}</span><strong>{money(s.total)}</strong></li>)}</ul>
        {gain > 0 && <p><b>{tr('prices.listGain', { shop: rivals[0].shop, amount: money(gain), other: rivals[rivals.length - 1].shop })}</b></p>}
        {estimate.shops.length > 1 && <p className="muted">{tr('prices.listBest', { amount: money(estimate.best) })}</p>}</div>}
      {writable && (form && !form.id ? priceForm() : <button type="button" className="btn btn-primary" onClick={() => start()}><Plus size={16} /> {tr('prices.add')}</button>)}
      {groups.length > SEARCH_FROM && <Field label={tr('prices.search')}><input type="search" value={query} onChange={e => setQuery(e.target.value)} /></Field>}
      {groups.length ? <ul className="cards-list price-groups">{list.map(g => <li key={g.key} className="cards-row"><b>{g.name}</b>
        <small>{g.best ? tr(g.shops.length > 1 ? 'prices.bestOf' : 'prices.only', { shop: g.best.shop, price: per(g.best.price, g.unit) }) : tr('prices.onlyPromo')}{g.saving > 0 ? ` · ${tr('prices.saving', { percent: g.saving })}` : ''}</small>
        <details><summary>{tr('prices.details', { count: g.points.length })}</summary>
          {g.shops.length > 0 && <ol className="price-shops">{g.shops.map(s => <li key={s.shop}><span>{s.shop}<small>{[day(s.point.seen_on), s.promo ? tr('prices.promo') : '', s.stale ? tr('prices.stale') : '', s.change ? tr('prices.change', { change: percent(s.change.percent), date: day(s.change.since) }) : ''].filter(Boolean).join(' · ')}</small></span><strong>{per(s.price, g.unit)}</strong></li>)}</ol>}
          <h4>{tr('prices.history')}</h4><ul className="price-history">{g.points.slice(0, HISTORY).map(p => { const title = `${p.product}, ${p.shop}, ${day(p.seen_on)}`; return <li key={p.id}><span>{[day(p.seen_on), p.shop, `${money(p.price_cents / 100)} (${pack(p)})`, p.promo ? tr('prices.promo') : ''].filter(Boolean).join(' · ')}</span>
            {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('prices.editNamed', { title })} title={tr('prices.edit')} onClick={() => edit(p)}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('prices.deleteNamed', { title })} title={tr('prices.delete')} onClick={() => drop(p)}><Trash2 size={15} /></button></span>}{form?.id === p.id && priceForm()}</li>; })}</ul></details></li>)}</ul> : <p className="muted">{tr('prices.none')}</p>}
      {groups.length > 0 && !found.length && <p className="muted">{tr('prices.noResults')}</p>}
      {!all && !query.trim() && groups.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('prices.showAll', { count: groups.length })}</button>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.prices.json).
export default withSection('prices', GroceryPricesSection);
