'use client';
// Acquisti, pacchi e resi (scelta dell'utente del 26 dicembre 2026, giro 15; migrate_v99): che cosa deve arrivare,
// fino a quando si può rendere e i rimborsi che si aspettano. Lo stato si ricava dalle date (lib/purchases.mjs);
// l'avviso lo manda lib/purchase-alerts.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Info, PackageCheck, Pencil, Plus, RotateCcw, ShieldCheck, Shirt, Trash2, Truck, Undo2, Wallet } from 'lucide-react';
import { useLanguage, LoadProblem, useSection, withSection } from './LanguageProvider';
import { useSizes } from './use-sizes';
import { peopleSizes, sizesFor } from '../lib/sizes.mjs';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { addYears, LEGAL_WARRANTY_YEARS } from '../lib/capture.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { PURCHASE_LIMITS, arrivedPatch, daysTo, isLate, normalizePurchase, normalizeReturn, purchaseDate, purchaseGroups, purchaseState, refundOf, refundTotal, reopenPatch, trackingLink } from '../lib/purchases.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']), CLOSED_SHOWN = 30;
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const amountText = cents => (cents ? cents / 100 : '');

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function PurchasesSection({ client, demo, user, homeId, canWrite, onNotify = () => {}, onWarranty }) {
  const { t: tr, date, money } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [list, setList] = useState([]), [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [form, setForm] = useState(null), [back, setBack] = useState(null), [allClosed, setAllClosed] = useState(false);
  const today = todayRome(), writable = demo || canWrite, euro = value => money((Number(value) || 0) / 100);
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await selectAll(count => { const q = client.from('home_purchases').select('*', count ? { count: 'exact' } : undefined); return (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).order('id'); });
    if (!fresh()) return;
    setLoading(false);
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    setMissing(false); setList(data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setList([]); setForm(null); setBack(null); load(); }, [load]);

  const groups = useMemo(() => purchaseGroups(list, today), [list, today]), waitingMoney = refundTotal(list, today);
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };
  const put = row => setList(all => (all.some(x => x.id === row.id) ? all.map(x => (x.id === row.id ? row : x)) : [...all, row]));
  async function saving(work) { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  async function write(id, value) {
    if (demo) return { data: { kept_on: null, returned_on: null, refund_cents: null, refund_by: null, refunded_on: null, ...(id ? list.find(r => r.id === id) : { id: uid() }), ...value } };
    return id ? client.from('home_purchases').update(value).eq('id', id).select('*').single() : client.from('home_purchases').insert({ ...value, user_id: user.id, home_id: homeId || null }).select('*').single();
  }
  const savePurchase = event => { event.preventDefault(); saving(async () => {
    const result = normalizePurchase(form, { today, old: list.find(p => p.id === form.id) || null });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && list.length >= PURCHASE_LIMITS.perSpace) { onNotify(tr('purchases.error.limit'), { error: true }); return; }
    const { data: row, error } = await write(form.id, result.value);
    if (failed(error)) return;
    put(row); setForm(null); onNotify(tr('purchases.saved', { title: row.title }));
  }); };
  // Un passo avanti con «Annulla», che rimette le stesse date di prima.
  const step = (p, patch, key, params) => saving(async () => {
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, p[k] ?? null])), { data: row, error } = await write(p.id, patch);
    if (failed(error)) return;
    put(row); setBack(null);
    onNotify(tr(key, { title: p.title, ...params }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: p.title }), run: () => saving(async () => { const again = await write(p.id, before); if (!failed(again.error)) { put(again.data); onNotify(tr('purchases.undone', { title: p.title })); } }) } });
  });
  const arrived = p => { const patch = arrivedPatch(p, today); step(p, patch, patch.return_by ? 'purchases.arrivedReturn' : 'purchases.arrivedDone', patch.return_by ? { date: day(patch.return_by) } : {}); };
  const sendBack = (event, p) => { event.preventDefault();
    const result = normalizeReturn(back, p, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    step(p, result.value, p.arrived_on ? 'purchases.returnedDone' : 'purchases.cancelledDone', { date: day(result.value.refund_by) });
  };
  async function remove(p) {
    if (!writable || !(await askConfirm(tr('purchases.deleteConfirm', { title: p.title }), { danger: true, confirmLabel: tr('purchases.delete') }))) return;
    if (!demo && failed((await client.from('home_purchases').delete().eq('id', p.id)).error)) return;
    const before = list;
    setList(all => all.filter(x => x.id !== p.id)); setForm(null);
    await notifyDeleted({ client, demo, table: 'home_purchases', id: p.id, title: p.title, message: tr('purchases.deleted', { title: p.title }), tr, onNotify, reload: load, restore: () => setList(before) });
  }

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const edit = p => { setBack(null); setForm({ id: p.id, title: p.title, shop: p.shop || '', amount: amountText(p.amount_cents), online: p.online !== false, bought_on: p.bought_on, tracking: p.tracking || '', arrives_on: p.arrives_on || '', arrived_on: p.arrived_on || '', return_by: p.return_by || '', remind: p.remind !== false, notes: p.notes || '' }); };
  const add = () => { setBack(null); setForm({ id: null, title: '', shop: '', amount: '', online: true, bought_on: today, tracking: '', arrives_on: '', arrived_on: '', return_by: '', remind: true, notes: '' }); };
  const known = useSizes({ client, demo, user, homeId, on: Boolean(form) }), sizeTexts = useSection(known.length ? 'sizes' : null);
  // Le taglie di chi è nominato in quello che si sta scrivendo («Scarpe per Luca»).
  const wears = form && sizeTexts ? peopleSizes(sizesFor(known, form.title), today) : [];
  const purchaseForm = () => <form className="extra-form cards-form" onSubmit={savePurchase}><h3>{tr(form.id ? 'purchases.editTitle' : 'purchases.add')}</h3>
    <Field label={tr('purchases.title')}><input required minLength={2} maxLength={PURCHASE_LIMITS.title} value={form.title} placeholder={tr('purchases.titlePlaceholder')} onChange={e => set({ title: e.target.value })} /></Field>
    {wears.length > 0 && <div className="informative purchase-sizes"><Shirt size={17} /><div>{wears.map(p => <p key={p.who}><b>{tr('sizes.of', { name: p.who })}</b>: {p.rows.map(r => `${tr('sizes.kind.' + r.kind).toLowerCase()} ${r.size}`).join(', ')}.{p.check ? ` ${tr('sizes.check')}` : ''}</p>)}</div></div>}
    <div className="extra-row"><Field label={tr('purchases.shop')}><input maxLength={PURCHASE_LIMITS.shop} value={form.shop} onChange={e => set({ shop: e.target.value })} /></Field>
      <Field label={tr('purchases.amount')}><DecimalInput min="0.01" max={PURCHASE_LIMITS.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={form.online} onChange={e => set({ online: e.target.checked })} /> {tr('purchases.online')}</label>
    <div className="extra-row"><Field label={tr('purchases.bought')}><input type="date" required max={today} value={form.bought_on} onChange={e => set({ bought_on: e.target.value })} /></Field>
      <Field label={tr('purchases.arrives')}><input type="date" min={form.bought_on || undefined} value={form.arrives_on} onChange={e => set({ arrives_on: e.target.value })} /></Field></div>
    <Field label={tr('purchases.tracking')}><input maxLength={PURCHASE_LIMITS.tracking} autoComplete="off" autoCapitalize="none" spellCheck={false} value={form.tracking} onChange={e => set({ tracking: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('purchases.arrivedOn')}><input type="date" min={form.bought_on || undefined} max={today} value={form.arrived_on} onChange={e => set({ arrived_on: e.target.value })} /></Field>
      <Field label={tr('purchases.returnBy')}><input type="date" min={form.arrived_on || form.bought_on || undefined} value={form.return_by} onChange={e => set({ return_by: e.target.value })} /></Field></div>
    <small className="muted">{tr(form.online ? 'purchases.returnHelp' : 'purchases.shopHelp')}</small>
    <Field label={tr('purchases.notes')}><input maxLength={PURCHASE_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('purchases.remind')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('purchases.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('purchases.cancel')}</button></div></form>;

  // Quanto manca, o da quanto è in ritardo.
  const when = p => {
    const state = purchaseState(p, today), on = purchaseDate(p, today);
    if (state === 'closed') return p.refunded_on ? tr('purchases.refundedOn', { date: day(p.refunded_on) }) : p.kept_on ? tr('purchases.keptOn', { date: day(p.kept_on) }) : tr('purchases.arrivedAt', { date: day(p.arrived_on) });
    if (!on) return tr('purchases.noDate');
    const days = daysTo(today, on);
    if (state === 'open') return days === 0 ? tr('purchases.returnToday') : tr('purchases.returnIn', { count: days, date: day(on) });
    if (days < 0) return tr(state === 'waiting' ? 'purchases.lateArrival' : 'purchases.lateRefund', { date: day(on) });
    return tr(state === 'waiting' ? 'purchases.expectedOn' : 'purchases.refundBy', { date: day(on) });
  };
  const button = (p, key, Icon, run, primary) => <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-soft'}`} disabled={working} aria-label={tr(`purchases.${key}Named`, { title: p.title })} onClick={run}><Icon size={15} /> {tr(`purchases.${key}`)}</button>;
  const row = p => {
    const state = purchaseState(p, today), on = purchaseDate(p, today), hot = isLate(p, today) || (state === 'open' && daysTo(today, on) <= PURCHASE_LIMITS.soonDays), link = trackingLink(p.tracking);
    return <li key={p.id} className="cards-row"><div className="cards-head"><div><b>{p.title}</b>
      <small>{[p.shop, p.amount_cents ? euro(p.amount_cents) : '', tr('purchases.boughtOn', { date: day(p.bought_on) })].filter(Boolean).join(' · ')}</small>
      <small><span className={hot ? 'extra-pill cards-soon' : ''}>{when(p)}</span></small>
      {state === 'refund' && refundOf(p) && <span className="cards-balance">{tr('purchases.refundOf', { amount: euro(refundOf(p)) })}</span>}
      {p.tracking && state === 'waiting' && (link ? <small><a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> {tr('purchases.track')}</a></small> : <small>{tr('purchases.trackingCode', { code: p.tracking })}</small>)}
      {p.notes && <small>{p.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('purchases.editNamed', { title: p.title })} title={tr('purchases.edit')} onClick={() => edit(p)}><Pencil size={16} /></button>
        <button type="button" className="icon-button danger" aria-label={tr('purchases.deleteNamed', { title: p.title })} title={tr('purchases.delete')} onClick={() => remove(p)}><Trash2 size={16} /></button></div>}</div>
      {writable && back?.id !== p.id && <div className="extra-buttons cards-actions">
        {state === 'waiting' && button(p, 'arrived', PackageCheck, () => arrived(p), true)}
        {state === 'open' && button(p, 'keep', Check, () => step(p, { kept_on: today }, 'purchases.keptDone'), true)}
        {state === 'refund' && button(p, 'refunded', Wallet, () => step(p, { refunded_on: today }, 'purchases.refundedDone'), true)}
        {(state === 'waiting' || state === 'open' || (state === 'closed' && !p.refunded_on)) && button(p, p.arrived_on ? 'giveBack' : 'cancelOrder', Undo2, () => { setForm(null); setBack({ id: p.id, returned_on: today, amount: amountText(p.amount_cents) }); })}
        {p.arrived_on && !p.returned_on && onWarranty && !demo && button(p, 'warranty', ShieldCheck, () => onWarranty({ name: p.title, purchased_on: p.bought_on, warranty_until: addYears(p.arrived_on, LEGAL_WARRANTY_YEARS) }))}
        {(p.refunded_on || p.returned_on || p.kept_on) && button(p, 'reopen', RotateCcw, () => step(p, reopenPatch(p), 'purchases.reopened'))}</div>}
      {back?.id === p.id && <form className="extra-form cards-form" onSubmit={e => sendBack(e, p)}><div className="extra-row"><Field label={tr(p.arrived_on ? 'purchases.returnedOn' : 'purchases.cancelledOn')}><input type="date" required min={p.bought_on} max={today} value={back.returned_on} onChange={e => setBack(b => ({ ...b, returned_on: e.target.value }))} /></Field>
        <Field label={tr('purchases.refundAmount')}><DecimalInput min="0.01" max={PURCHASE_LIMITS.maxCents / 100} value={back.amount} onChange={e => setBack(b => ({ ...b, amount: e.target.value }))} /></Field></div><small className="muted">{tr('purchases.refundHelp')}</small>
        <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('purchases.save')}</button><button type="button" className="btn btn-soft" onClick={() => setBack(null)}>{tr('purchases.cancel')}</button></div></form>}
      {form?.id === p.id && purchaseForm()}</li>;
  };
  const closed = allClosed ? groups.closed : groups.closed.slice(0, CLOSED_SHOWN);

  return <div className="extra-main cards purchases">
    <div className="page-heading"><div><div className="eyebrow">{tr('purchases.eyebrow')}</div><h1>{tr('nav.purchases')}</h1><p>{tr('purchases.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('purchases.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('purchases.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <div className="extra-layout">
      <section className="panel extra-panel" aria-labelledby="purchases-waiting"><h2 id="purchases-waiting"><Truck size={19} /> {tr('purchases.waiting')}</h2>
        {groups.waiting.length ? <ul className="cards-list">{groups.waiting.map(row)}</ul> : <p className="muted">{tr('purchases.noWaiting')}</p>}
        {writable && (form && !form.id ? purchaseForm() : <button type="button" className="btn btn-soft" onClick={add}><Plus size={15} /> {tr('purchases.add')}</button>)}</section>
      <section className="panel extra-panel" aria-labelledby="purchases-open"><h2 id="purchases-open"><Undo2 size={19} /> {tr('purchases.open')}</h2>
        {groups.open.length ? <ul className="cards-list">{groups.open.map(row)}</ul> : <p className="muted">{tr('purchases.noOpen')}</p>}
        {groups.refund.length > 0 && <><h3 className="purchases-refund"><Wallet size={17} /> {tr('purchases.refund')}{waitingMoney > 0 && <span> · {euro(waitingMoney)}</span>}</h3><ul className="cards-list">{groups.refund.map(row)}</ul></>}
        {groups.closed.length > 0 && <details className="cards-closed"><summary>{tr('purchases.closed', { count: groups.closed.length })}</summary><ul className="cards-list">{closed.map(row)}</ul>
          {closed.length < groups.closed.length && <button type="button" className="btn btn-soft" onClick={() => setAllClosed(true)}>{tr('purchases.showClosed', { count: groups.closed.length - closed.length })}</button>}</details>}</section>
    </div>)}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.purchases.json).
export default withSection('purchases', PurchasesSection);
