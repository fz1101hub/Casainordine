'use client';
// Pellet, legna, GPL e gasolio (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v110), in «Energia di casa»:
// si segnano le consegne e ogni tanto quanto ne resta; la pagina dice quanto se ne consuma al giorno, quando finisce e se
// il prezzo è salito. I conti sono in lib/heating.mjs, l'avviso in lib/heating-alerts.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Flame, Info, Pencil, Phone, Plus, Ruler, Trash2, TriangleAlert, Truck } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { telLink } from '../lib/contacts.mjs';
import { FUEL_UNIT, HEATING_FUELS, HEATING_LIMITS as L, HEATING_UNITS, heatingSummary, moveOrder, normalizeMove, normalizeStock } from '../lib/heating.mjs';
import { numberFormat } from '../lib/formats.mjs';

const BLANK = { id: null, name: '', fuel: 'pellet', unit: 'bag', low_level: '', supplier: '', phone: '', remind: true, notes: '' }, SHOWN = 8;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function HeatingSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_heating_stocks' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [moves, setMoves] = useState([]), [form, setForm] = useState(null), [move, setMove] = useState(null), [all, setAll] = useState(null);
  const today = todayRome(), ids = rows.map(r => r.id).sort().join();
  useEffect(() => { setForm(null); setMove(null); setMoves([]); setAll(null); }, [homeId, user?.id]);
  const loadMoves = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_heating_moves').select('*', count ? { count: 'exact' } : undefined).in('stock_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setMoves(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadMoves(); }, [loadMoves]);
  const list = useMemo(() => [...rows].sort((a, b) => a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id))).map(stock => { const mine = moves.filter(m => m.stock_id === stock.id).sort((a, b) => moveOrder(b, a)); return { stock, mine, now: heatingSummary(stock, mine, today) }; }), [rows, moves, today]);

  const euro = cents => money(cents / 100), n = value => numberFormat(locale, { maximumFractionDigits: 1 }).format(value), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const amount = (value, unit) => `${n(value)} ${tr(`heating.${Number(value) === 1 ? 'unitOne' : 'unit'}.${unit}`)}`, set = patch => setForm(f => ({ ...f, ...patch })), setM = patch => setMove(m => ({ ...m, ...patch }));
  const fuelName = fuel => tr('heating.fuel.' + fuel);
  // Il tipo porta la sua unità e, se non se n'è scritto un altro, il suo nome.
  const pickFuel = fuel => setForm(f => ({ ...f, fuel, ...(f.id ? {} : { unit: FUEL_UNIT[fuel] }), name: !f.name || f.name === fuelName(f.fuel) ? (fuel === 'other' ? '' : fuelName(fuel)) : f.name }));
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeStock(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('heating.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { setForm(null); onNotify(tr('heating.saved', { name: row.name })); }
  }); };
  const submitMove = (event, stock) => { event.preventDefault(); saving(async () => {
    const result = normalizeMove(move, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    let row;
    if (demo) row = { ...result.value, id: move.id || newId(), stock_id: stock.id, created_at: new Date().toISOString() }; else {
      const { data, error } = move.id ? await client.from('home_heating_moves').update(result.value).eq('id', move.id).select('*').single() : await client.from('home_heating_moves').insert({ ...result.value, stock_id: stock.id }).select('*').single();
      if (failed(error)) return; row = data;
    }
    setMoves(old => [...old.filter(m => m.id !== row.id), row]); setMove(null); onNotify(tr(row.kind === 'level' ? 'heating.levelSaved' : 'heating.deliverySaved'));
  }); };
  const moveText = (m, unit) => (m.kind === 'level' ? tr('heating.levelLine', { amount: amount(m.quantity, unit) }) : tr('heating.deliveryLine', { amount: amount(m.quantity, unit) }) + (Number(m.total_cents) > 0 ? ` · ${euro(m.total_cents)} (${tr('heating.each', { price: euro(m.total_cents / m.quantity), unit: tr('heating.unitOne.' + unit) })})` : ''));
  const drop = stock => remove(stock, { title: stock.name, question: tr('heating.deleteConfirm', { name: stock.name }), message: tr('heating.deleted', { name: stock.name }), confirmLabel: tr('heating.delete') });
  const dropMove = (m, title) => saving(async () => {
    if (!demo && failed((await client.from('home_heating_moves').delete().eq('id', m.id)).error)) return;
    const before = moves; setMoves(old => old.filter(x => x.id !== m.id));
    await notifyDeleted({ client, demo, table: 'home_heating_moves', id: m.id, title, message: tr('heating.deleted', { name: title }), tr, onNotify, reload: loadMoves, restore: () => setMoves(before) });
  });

  const stockForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'heating.editTitle' : 'heating.add')}</h3>
    <div className="extra-row"><Field label={tr('heating.fuel')}><select value={form.fuel} onChange={e => pickFuel(e.target.value)}>{HEATING_FUELS.map(f => <option key={f} value={f}>{fuelName(f)}</option>)}</select></Field><Field label={tr('heating.name')}><input required maxLength={L.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('heating.unit')}><select value={form.unit} onChange={e => set({ unit: e.target.value })}>{HEATING_UNITS.map(u => <option key={u} value={u}>{tr('heating.unitName.' + u)}</option>)}</select></Field><Field label={tr('heating.low')}><DecimalInput decimals={1} min="0" max={L.maxQuantity} value={form.low_level} onChange={e => set({ low_level: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('heating.supplier')}><input maxLength={L.supplier} value={form.supplier} onChange={e => set({ supplier: e.target.value })} /></Field><Field label={tr('heating.phone')}><input type="tel" maxLength={L.phone} value={form.phone} onChange={e => set({ phone: e.target.value })} /></Field></div>
    <Field label={tr('heating.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('heating.remind')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('heating.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('heating.cancel')}</button></div></form>;
  const moveForm = stock => <form className="extra-form cards-form" onSubmit={e => submitMove(e, stock)}><h4>{tr(move.kind === 'level' ? 'heating.count' : 'heating.delivery')}</h4>
    <div className="extra-row"><Field label={tr(move.kind === 'level' ? 'heating.countAmount' : 'heating.deliveryAmount', { unit: tr('heating.unit.' + stock.unit) })}><DecimalInput required decimals={1} min={move.kind === 'level' ? '0' : '0.1'} max={L.maxQuantity} value={move.quantity} onChange={e => setM({ quantity: e.target.value })} /></Field><Field label={tr('heating.date')}><input type="date" required max={today} value={move.on_date} onChange={e => setM({ on_date: e.target.value })} /></Field></div>
    {move.kind === 'delivery' && <Field label={tr('heating.total')}><DecimalInput min="0" max={L.maxCents / 100} value={move.total} onChange={e => setM({ total: e.target.value })} /></Field>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('heating.save')}</button><button type="button" className="btn btn-soft" onClick={() => setMove(null)}>{tr('heating.cancel')}</button></div></form>;
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const panel = ({ stock, mine, now }) => { const soon = now.low || (now.lowOn && now.lowOn <= addDaysISO(today, L.soonDays)), start = kind => setMove({ id: null, stock: stock.id, kind, quantity: '', on_date: today, total: '' }); return <li key={stock.id} className="cards-row heating-stock"><div className="cards-head"><div><h3>{stock.name}</h3><small>{[stock.name === fuelName(stock.fuel) ? '' : fuelName(stock.fuel), stock.supplier].filter(Boolean).join(' · ')}</small>{stock.notes && <small>{stock.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('heating.editNamed', { name: stock.name })} title={tr('heating.edit')} onClick={() => setForm({ ...BLANK, ...stock, low_level: Number(stock.low_level) || '' })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('heating.deleteNamed', { name: stock.name })} title={tr('heating.delete')} onClick={() => drop(stock)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === stock.id && stockForm()}
      {soon && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> {tr('heating.reorder')}{telLink(stock.phone) && <> <a href={telLink(stock.phone)} aria-label={tr('heating.callNamed', { name: stock.supplier || stock.name, phone: stock.phone })}><Phone size={14} aria-hidden="true" /> {stock.phone}</a></>}</p>}
      {now.left !== null && <dl className="fuel-stats">{stat(tr('heating.left'), `${now.estimated ? tr('heating.about') : ''}${amount(now.left, stock.unit)}`, tr(now.counted ? 'heating.countedOn' : 'heating.deliveredOn', { date: day(now.asOf) }))}
        {now.perDay && stat(tr('heating.perDay'), amount(Math.round(now.perDay * 10) / 10, stock.unit), stock.fuel === 'lpg' ? '' : tr('heating.season'))}
        {now.emptyOn && stat(tr('heating.empty'), now.left ? day(now.emptyOn) : tr('heating.finished'), tr('heating.emptyNote'))}
        {now.year.cents > 0 && stat(tr('heating.year'), euro(now.year.cents), amount(now.year.quantity, stock.unit))}
        {now.price && stat(tr('heating.price', { unit: tr('heating.unitOne.' + stock.unit) }), euro(now.price.cents), now.change ? tr(now.change > 0 ? 'heating.priceUp' : 'heating.priceDown', { percent: Math.abs(now.change) }) : '')}</dl>}
      {now.left !== null && !now.perDay && <p className="muted">{tr('heating.needCount')}</p>}
      {writable && (move?.stock === stock.id && !move.id ? moveForm(stock) : <div className="extra-buttons cards-actions"><button type="button" className="btn btn-primary" onClick={() => start('level')}><Ruler size={15} /> {tr('heating.count')}</button><button type="button" className="btn btn-soft" onClick={() => start('delivery')}><Truck size={15} /> {tr('heating.delivery')}</button></div>)}
      {mine.length ? <ul className="price-history">{(all === stock.id ? mine : mine.slice(0, SHOWN)).map(m => { const title = `${moveText(m, stock.unit)}, ${day(m.on_date)}`; return <li key={m.id}><span>{day(m.on_date)} · {moveText(m, stock.unit)}</span>{writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('heating.editNamed', { name: title })} title={tr('heating.edit')} onClick={() => setMove({ id: m.id, stock: stock.id, kind: m.kind, quantity: m.quantity, on_date: m.on_date, total: m.total_cents === null || m.total_cents === undefined ? '' : m.total_cents / 100 })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('heating.deleteNamed', { name: title })} title={tr('heating.delete')} onClick={() => dropMove(m, title)}><Trash2 size={15} /></button></span>}{move?.id === m.id && moveForm(stock)}</li>; })}</ul> : <p className="muted">{tr('heating.start')}</p>}
      {all !== stock.id && mine.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(stock.id)}>{tr('heating.showAll', { count: mine.length })}</button>}</li>; };

  return <section className="panel extra-panel cards heating" aria-labelledby="heating-title"><h2 id="heating-title"><Flame size={19} aria-hidden="true" /> {tr('heating.title')}</h2><p>{tr('heating.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('heating.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {list.length ? <ul className="cards-list">{list.map(panel)}</ul> : <p className="muted">{tr('heating.none')}</p>}
      {writable && (form && !form.id ? stockForm() : <button type="button" className={`btn ${list.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm({ ...BLANK, name: fuelName('pellet') })}><Plus size={16} /> {tr('heating.add')}</button>)}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.heating.json).
export default withSection('heating', HeatingSection);
