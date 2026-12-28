'use client';
// Le spese dei figli da dividere fra le due case (app/Custody.jsx): chi ha pagato, la parte dell'altro, il conto fra i due.
import { useState } from 'react';
import { Check, Pencil, Plus, Receipt, Share2, Trash2 } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import DecimalInput from './DecimalInput';
import { COST_KINDS, CUSTODY_LIMITS as L, balance, costParts, homeName, normalizeCost } from '../lib/custody.mjs';

const COST = { id: null, title: '', kind: 'school', amount: '', on_date: '', paid_by: 'a', share_a: '' }, SHOWN = 6;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export default function CustodyMoney({ plan: c, found, today, writable, working, saving, insert, update, drop, share, onNotify }) {
  const { t: tr, date, money } = useLanguage(), [cost, setCost] = useState(null), [all, setAll] = useState(false), set = patch => setCost(x => ({ ...x, ...patch }));
  const euro = cents => money(Number(cents) / 100), full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), byDate = (a, b) => b.on_date.localeCompare(a.on_date), sum = balance(found.costs, c), open = [...sum.open].sort(byDate), closed = found.costs.filter(x => x.custody_id === c.id && x.settled_on).sort(byDate);
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeCost(cost, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (await (cost.id ? update('costs', [cost.id], result.value) : insert('costs', [result.value]))) { setCost(null); onNotify(tr('custody.costSaved', { name: result.value.title })); }
  }); };
  const settle = (list, on) => saving(async () => { if (!(await update('costs', list.map(x => x.id), { settled_on: on }))) return;
    onNotify(tr(on ? 'custody.settled' : 'custody.reopened', { count: list.length }), on ? { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: tr('custody.costs') }), run: () => settle(list, null) } } : undefined); });
  const costForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(cost.id ? 'custody.editCost' : 'custody.addCost')}</h3>
    <div className="extra-row"><Field label={tr('custody.costTitle')}><input required maxLength={L.title} value={cost.title} placeholder={tr('custody.costExample')} onChange={e => set({ title: e.target.value })} /></Field><Field label={tr('custody.costKind')}><select value={cost.kind} onChange={e => set({ kind: e.target.value })}>{COST_KINDS.map(k => <option key={k} value={k}>{tr('custody.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('custody.amount')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={cost.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr('custody.costDay')}><input type="date" required max={today} value={cost.on_date} onChange={e => set({ on_date: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('custody.paidBy')}><select value={cost.paid_by} onChange={e => set({ paid_by: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field><Field label={tr('custody.shareHere', { home: c.home_a, usual: c.share_a })}><input type="number" min={0} max={100} value={cost.share_a} placeholder={String(c.share_a)} onChange={e => set({ share_a: e.target.value })} /></Field></div>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.save')}</button><button type="button" className="btn btn-soft" onClick={() => setCost(null)}>{tr('custody.cancel')}</button></div></form>;
  const row = x => { const part = costParts(x, c), other = x.paid_by === 'a' ? 'b' : 'a'; return <li key={x.id}><span><span><b>{x.title}</b> · {euro(x.amount_cents)} · {full(x.on_date)}</span><small>{tr('custody.costLine', { payer: homeName(c, x.paid_by), other: homeName(c, other), amount: euro(part[other]) })}{x.settled_on ? ` · ${tr('custody.settledOn', { date: full(x.settled_on) })}` : ''}</small></span>
    {writable && <span className="extra-buttons">{x.settled_on ? <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('custody.reopenNamed', { name: x.title })} onClick={() => settle([x], null)}>{tr('custody.reopen')}</button> : <button type="button" className="icon-button" aria-label={tr('custody.editNamed', { name: x.title })} title={tr('custody.edit')} onClick={() => setCost({ ...COST, ...x, amount: x.amount_cents / 100, share_a: x.share_a ?? '' })}><Pencil size={15} /></button>}
      <button type="button" className="icon-button danger" aria-label={tr('custody.deleteNamed', { name: x.title })} title={tr('custody.delete')} onClick={() => drop('costs', x, x.title)}><Trash2 size={15} /></button></span>}{cost?.id === x.id && costForm()}</li>; };
  const owes = sum.cents > 0 ? tr('custody.owes', { from: homeName(c, sum.from), to: homeName(c, sum.to), amount: euro(sum.cents) }) : '';
  return <section className="panel extra-panel" aria-labelledby="custody-costs"><h2 id="custody-costs"><Receipt size={19} aria-hidden="true" /> {tr('custody.costs')}</h2><p>{owes ? <b>{owes}</b> : tr(open.length ? 'custody.even' : 'custody.noCosts')}</p>
    {open.length > 0 && <ul className="price-history">{open.map(row)}</ul>}
    {writable && (cost && !cost.id ? costForm() : <div className="extra-buttons cards-actions"><button type="button" className="btn btn-soft" onClick={() => setCost({ ...COST, on_date: today, paid_by: c.here || 'a' })}><Plus size={15} /> {tr('custody.addCost')}</button>{open.length > 0 && <button type="button" className="btn btn-soft" disabled={working} onClick={() => settle(open, today)}><Check size={15} /> {tr('custody.settleAll')}</button>}</div>)}
    {open.length > 0 && <button type="button" className="btn btn-soft" aria-label={tr('custody.shareCostsNamed', { name: c.children })} onClick={() => share(tr('custody.costsOf', { name: c.children }), [...open.map(x => `${full(x.on_date)} · ${x.title}: ${euro(x.amount_cents)} (${homeName(c, x.paid_by)})`), owes || tr('custody.even')])}><Share2 size={15} /> {tr('custody.shareCosts')}</button>}
    {closed.length > 0 && <details className="cards-closed"><summary>{tr('custody.closed', { count: closed.length })}</summary><ul className="price-history">{(all ? closed : closed.slice(0, SHOWN)).map(row)}</ul>{closed.length > SHOWN && !all && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('custody.showAll')}</button>}</details>}</section>;
}
