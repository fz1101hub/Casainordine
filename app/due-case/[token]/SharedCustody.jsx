'use client';
// Il calendario dei figli come lo vede l'altro genitore, dal link (app/due-case/[token]/page.jsx): usa le stesse parti dell'app, dalla sua
// parte. Quello che scrive va al server (app/api/custody/[token]), che risponde con la pagina aggiornata.
import { useState } from 'react';
import { Check, HandCoins, Plus, Receipt, X } from 'lucide-react';
import { useLanguage, withSection } from '../../LanguageProvider';
import CustodyMonth from '../../CustodyMonth';
import { Log, Requests } from '../../CustodyDeals';
import DecimalInput from '../../DecimalInput';
import { todayRome } from '../../../lib/dates.mjs';
import { COST_KINDS, CUSTODY_LIMITS as L, balance, costParts, homeName } from '../../../lib/custody.mjs';
import { costStage, other, supportIn, supportMonths } from '../../../lib/custody-deals.mjs';
import { linkPlan } from '../../../lib/custody-link.mjs';

const NO_SCHOOL = Object.freeze({ students: [], studentSlots: [], studentEvents: [] }), NO_WORK = Object.freeze({ shifts: [], days: [] });
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function Money({ plan: c, found, today, writable, working, post }) {
  const { t: tr, date, money } = useLanguage(), here = c.here, [form, setForm] = useState(null), [reply, setReply] = useState(null), set = patch => setForm(f => ({ ...f, ...patch }));
  const euro = cents => money(Number(cents) / 100), full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), monthName = m => date(`${m}-01`, { month: 'long', year: 'numeric' }), sum = balance(found.costs, c), open = [...sum.open].sort((a, b) => b.on_date.localeCompare(a.on_date)), planned = found.costs.filter(x => x.planned && !x.settled_on).sort((a, b) => a.on_date.localeCompare(b.on_date)), support = supportIn(found.support, today.slice(0, 7)), months = supportMonths(found.support, found.payments, today).slice(0, 6);
  const submit = async event => { event.preventDefault(); if (await post('cost', form, 'custody.link.sentCost')) setForm(null); };
  const decide = async (x, yes, text = '') => { if (await post('answer_cost', { id: x.id, yes, text }, yes ? 'custody.answered.yes' : 'custody.answered.no')) setReply(null); };
  const stage = x => { const now = costStage(x, c, today); return tr(now.stage === 'asked' ? (now.late ? 'custody.stage.askedLate' : 'custody.stage.asked') : `custody.stage.${now.stage}`, { date: now.by ? full(now.by) : '' }); };
  const line = x => { const away = other(x.paid_by), now = costStage(x, c, today); return [tr('custody.costLine', { payer: homeName(c, x.paid_by), other: homeName(c, away), amount: euro(costParts(x, c)[away]) }), now.stage === 'sent' && tr(now.late ? 'custody.refundLate' : 'custody.refundBy', { date: full(now.by) })].filter(Boolean).join(' · '); };
  return <><section className="panel" aria-labelledby="shared-costs"><h2 id="shared-costs"><Receipt size={19} aria-hidden="true" /> {tr('custody.costs')}</h2><p>{sum.cents > 0 ? <b>{tr('custody.owes', { from: homeName(c, sum.from), to: homeName(c, sum.to), amount: euro(sum.cents) })}</b> : tr(open.length ? 'custody.even' : 'custody.noCosts')}</p>
    {open.length > 0 && <ul className="price-history">{open.map(x => <li key={x.id}><span><span><b>{x.title}</b> · {euro(x.amount_cents)} · {full(x.on_date)}</span><small>{line(x)}</small></span></li>)}</ul>}
    {planned.length > 0 && <><h3>{tr('custody.toAgree')}</h3><ul className="price-history">{planned.map(x => { const asks = x.paid_by !== here && x.agreed === 'asked'; return <li key={x.id} className={asks ? 'custody-open' : ''}><span><span><b>{x.title}</b> · {tr('custody.about', { amount: euro(x.amount_cents) })} · {full(x.on_date)}</span><small>{[stage(x), asks && tr('custody.link.yourPart', { amount: euro(costParts(x, c)[here]) }), x.answer && tr('custody.answerShown', { text: x.answer })].filter(Boolean).join(' · ')}</small></span>
      {writable && asks && <span className="extra-buttons"><button type="button" className="btn btn-primary" disabled={working} aria-label={`${tr('custody.yes')}: ${x.title}`} onClick={() => decide(x, true)}><Check size={15} /> {tr('custody.yes')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr('custody.no')}: ${x.title}`} onClick={() => setReply({ id: x.id, text: '' })}><X size={15} /> {tr('custody.no')}</button></span>}
      {reply?.id === x.id && <form className="extra-form cards-form" onSubmit={e => { e.preventDefault(); decide(x, false, reply.text); }}><Field label={tr('custody.whyNo')}><input maxLength={300} value={reply.text} onChange={e => setReply({ ...reply, text: e.target.value })} /></Field><div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.link.sendNo')}</button><button type="button" className="btn btn-soft" onClick={() => setReply(null)}>{tr('custody.cancel')}</button></div></form>}</li>; })}</ul></>}
    {writable && (form ? <form className="extra-form cards-form" onSubmit={submit}><h3>{tr('custody.addCost')}</h3><div className="extra-row"><Field label={tr('custody.costTitle')}><input required maxLength={L.title} value={form.title} placeholder={tr('custody.costExample')} onChange={e => set({ title: e.target.value })} /></Field><Field label={tr('custody.costKind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{COST_KINDS.map(k => <option key={k} value={k}>{tr('custody.kind.' + k)}</option>)}</select></Field></div>
      <label className="extra-toggle"><input type="checkbox" checked={form.planned} onChange={e => set({ planned: e.target.checked })} /> {tr('custody.planned')}</label>
      <div className="extra-row"><Field label={tr(form.planned ? 'custody.amountGuess' : 'custody.amount')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr(form.planned ? 'custody.costWhen' : 'custody.costDay')}><input type="date" required max={form.planned ? undefined : today} value={form.on_date} onChange={e => set({ on_date: e.target.value })} /></Field></div>
      <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.link.send')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('custody.cancel')}</button></div></form> : <button type="button" className="btn btn-soft" onClick={() => setForm({ title: '', kind: 'school', amount: '', on_date: today, planned: false })}><Plus size={15} /> {tr('custody.addCost')}</button>)}</section>
    {(support || months.length > 0) && <section className="panel" aria-labelledby="shared-support"><h2 id="shared-support"><HandCoins size={19} aria-hidden="true" /> {tr('custody.support')}</h2>{support && <p><b>{tr('custody.supportNow', { from: homeName(c, support.payer), to: homeName(c, other(support.payer)), amount: euro(support.amount_cents), day: support.due_day })}</b></p>}
      <ul className="price-history">{months.map(m => <li key={m.month}><span><b>{monthName(m.month)}</b><small>{m.state === 'paid' ? tr('custody.month.paid', { date: full(m.payments.map(p => p.paid_on).sort().at(-1)) }) : tr('custody.month.' + m.state, { date: full(m.date), amount: euro(m.missing) })}</small></span></li>)}</ul></section>}</>;
}

function SharedCustody({ token, initial }) {
  const { t: tr, date } = useLanguage(), today = todayRome(), [data, setData] = useState(initial), [month, setMonth] = useState(today.slice(0, 7)), [working, setWorking] = useState(false), [note, setNote] = useState(null), [gone, setGone] = useState(false), plan = linkPlan(data), found = { days: data.days, items: data.items, periods: data.periods, requests: data.requests, costs: data.costs, support: data.support, payments: data.payments, log: data.log };
  const onNotify = (text, options = {}) => setNote({ text, error: Boolean(options.error) });
  // Restituisce true se è andata; la pagina prende i dati nuovi dalla risposta.
  const post = async (what, form, done) => {
    if (working) return false; setWorking(true);
    try {
      const response = await fetch(`/api/custody/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ what, form }) }), result = await response.json().catch(() => ({}));
      if (!response.ok || !result.plan) { const key = /^custody\.(error|link)\.[A-Za-z]+$/.test(result.error || '') ? result.error : 'custody.link.failed'; if (key === 'custody.link.gone') setGone(true); onNotify(tr(key), { error: true }); return false; }
      setData(result); if (done) onNotify(tr(done)); return true;
    } catch { onNotify(tr('custody.link.failed'), { error: true }); return false; } finally { setWorking(false); }
  };
  const saving = work => work(), writable = data.can_write && !gone;
  const common = { plan, found, school: NO_SCHOOL, work: NO_WORK, today, month, onMonth: setMonth, working, saving, onNotify, guest: true, writeNights: async () => true, erase: async () => false, drop: () => {}, share: async (title, lines) => { const text = [title, ...lines].join('\n'); try { if (navigator.share) { await navigator.share({ text }); return true; } await navigator.clipboard.writeText(text); onNotify(tr('custody.copied')); return true; } catch (error) { if (error?.name !== 'AbortError') onNotify(tr('custody.notCopied'), { error: true }); return false; } } };
  const insert = async (key, [value]) => ((await (key === 'requests' ? post('ask', value) : post('log', value))) ? [value] : null), update = async (key, [id], value) => post(value.state === 'gone' ? 'withdraw' : 'answer', { id, yes: value.state === 'yes', text: value.answer });
  return <main className="guest-page custody shared-custody">
    <header><p className="eyebrow">{tr('custody.link.heading')}</p><h1>{plan.children}</h1><p>{tr('custody.link.intro', { home: homeName(plan, plan.here), other: homeName(plan, other(plan.here)) })}</p></header>
    {note && <p className={`shared-note${note.error ? ' shared-error' : ''}`} role={note.error ? 'alert' : 'status'}>{note.text}</p>}
    <CustodyMonth {...common} writable={false} />
    <Requests {...common} writable={writable} insert={insert} update={update} />
    {data.show_money && <Money {...common} writable={writable} post={post} />}
    {data.show_log && <Log {...common} writable={writable} insert={insert} update={update} />}
    <footer><p className="muted">{tr('custody.link.privacy')}</p><p className="muted">{tr('custody.link.until', { date: date(String(data.expires_at).slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' }) })}</p></footer>
  </main>;
}

// I testi del calendario arrivano nella lingua del dispositivo, come nell'app.
export default withSection('custody', SharedCustody);
