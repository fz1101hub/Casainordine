'use client';
// Gli accordi fra le due case (app/Custody.jsx): le proposte di cambio con la risposta e il quaderno. I conti sono in
// lib/custody-deals.mjs; il mantenimento e le spese sono in CustodyMoney.jsx.
import { useState } from 'react';
import { ArrowLeftRight, Check, EyeOff, NotebookPen, Pencil, Plus, Share2, Trash2, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { addDaysISO } from '../lib/dates.mjs';
import { homeName } from '../lib/custody.mjs';
import { DEAL_LIMITS as D, LOG_KINDS, normalizeLog, normalizeRequest, other, requestNights, sortLog, sortRequests } from '../lib/custody-deals.mjs';

const SHOWN = 6;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

export function Requests({ plan: c, found, today, writable, working, saving, insert, update, drop, writeNights, share, onNotify, draft, onDraft, guest = false }) {
  const { t: tr, date } = useLanguage(), here = c.here || 'a', [form, setForm] = useState(null), [reply, setReply] = useState(null), [all, setAll] = useState(false), set = patch => setForm(f => ({ ...f, ...patch }));
  const day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short' }), range = (from, to) => (from === to ? day(from) : `${day(from)} – ${day(to)}`), rows = sortRequests(found.requests, c, today), waiting = rows.filter(r => r.state === 'open' && !r.late), past = rows.filter(r => !waiting.includes(r));
  const what = r => [tr('custody.requestNights', { when: range(r.from_on, r.to_on), home: homeName(c, r.place) }), r.back_from && tr('custody.requestBack', { when: range(r.back_from, r.back_to), home: homeName(c, other(r.place)) })].filter(Boolean).join(' ');
  // Un suggerimento arrivato dai turni di lavoro apre il modulo già compilato.
  const shown = form || (draft && { asked_by: here, message: '', ...draft }), close = () => { setForm(null); onDraft?.(null); };
  const send = r => share(tr('custody.requestTitle', { name: c.children }), [what(r), r.message, tr('custody.requestAsk')].filter(Boolean));
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeRequest(shown, { custody: c, days: found.days, today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (found.requests.filter(r => r.custody_id === c.id).length >= D.requests) { onNotify(tr('custody.error.requestLimit'), { error: true }); return; }
    const made = await insert('requests', [{ ...result.value, state: 'open' }]); if (made) { close(); onNotify(tr(guest ? 'custody.link.sentRequest' : 'custody.requestSaved')); }
  }); };
  const answer = (r, state, text = '') => saving(async () => {
    if (state === 'yes') { const nights = requestNights(c, found.days, r); for (const place of ['a', 'b']) { const dates = nights.filter(n => n.place === place).map(n => n.on_date); if (dates.length && !(await writeNights(c, dates, place, r.message.slice(0, 80) || tr('custody.requestNote'), true))) return; } }
    if (await update('requests', [r.id], { state, answer: text.trim().slice(0, D.message), answered_on: today })) { setReply(null); onNotify(tr('custody.answered.' + state)); }
  });
  const edit = patch => { if (!form) setForm({ ...shown, ...patch }); else set(patch); };
  const requestForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr('custody.addRequest')}</h3>
    <div className="extra-row">{!guest && <Field label={tr('custody.askedBy')}><select value={shown.asked_by} onChange={e => edit({ asked_by: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field>}<Field label={tr('custody.requestWhere')}><select value={shown.place} onChange={e => edit({ place: e.target.value })}>{['a', 'b'].map(p => <option key={p} value={p}>{homeName(c, p)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('custody.periodFrom')}><input type="date" required min={today} value={shown.from_on} onChange={e => edit({ from_on: e.target.value })} /></Field><Field label={tr('custody.periodTo')}><input type="date" min={shown.from_on || today} max={shown.from_on ? addDaysISO(shown.from_on, D.range - 1) : undefined} value={shown.to_on} onChange={e => edit({ to_on: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={Boolean(shown.back)} onChange={e => edit({ back: e.target.checked })} /> {tr('custody.requestInExchange', { home: homeName(c, other(shown.place)) })}</label>
    {shown.back && <div className="extra-row"><Field label={tr('custody.backFrom')}><input type="date" required min={today} value={shown.back_from || ''} onChange={e => edit({ back_from: e.target.value })} /></Field><Field label={tr('custody.backTo')}><input type="date" min={shown.back_from || today} value={shown.back_to || ''} onChange={e => edit({ back_to: e.target.value })} /></Field></div>}
    <Field label={tr('custody.message')}><input maxLength={D.message} value={shown.message} placeholder={tr('custody.messageExample')} onChange={e => edit({ message: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr(guest ? 'custody.link.send' : 'custody.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('custody.cancel')}</button></div></form>;
  const row = r => { const open = r.state === 'open' && !r.late, ours = r.asked_by === here, name = range(r.from_on, r.to_on); return <li key={r.id} className={open ? 'custody-open' : ''}><span><span><b>{tr(open ? (ours ? 'custody.youAsked' : 'custody.theyAsk') : r.late ? 'custody.stateLate' : 'custody.state.' + r.state, { home: homeName(c, r.asked_by) })}</b> {what(r)}</span><small>{[r.message, r.answer && tr('custody.answerShown', { text: r.answer })].filter(Boolean).join(' · ')}</small></span>
    {writable && (open || !guest) && <span className="extra-buttons">{open && <>{!(guest && ours) && <><button type="button" className="btn btn-primary" disabled={working} aria-label={`${tr(ours ? 'custody.saidYes' : 'custody.yes')}: ${name}`} onClick={() => answer(r, 'yes')}><Check size={15} /> {tr(ours ? 'custody.saidYes' : 'custody.yes')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={`${tr(ours ? 'custody.saidNo' : 'custody.no')}: ${name}`} onClick={() => setReply({ id: r.id, text: '' })}><X size={15} /> {tr(ours ? 'custody.saidNo' : 'custody.no')}</button></>}{ours && <><button type="button" className="icon-button" aria-label={tr('custody.sendNamed', { when: name })} title={tr('custody.send')} onClick={() => send(r)}><Share2 size={15} /></button><button type="button" className="btn btn-soft" disabled={working} aria-label={tr('custody.withdrawNamed', { when: name })} onClick={() => answer(r, 'gone')}>{tr('custody.withdraw')}</button></>}</>}{!open && <button type="button" className="icon-button danger" aria-label={tr('custody.deleteNamed', { name })} title={tr('custody.delete')} onClick={() => drop('requests', { id: r.id }, name)}><Trash2 size={15} /></button>}</span>}
    {reply?.id === r.id && <form className="extra-form cards-form" onSubmit={e => { e.preventDefault(); answer(r, 'no', reply.text); }}><Field label={tr('custody.whyNo')}><input maxLength={D.message} value={reply.text} onChange={e => setReply({ ...reply, text: e.target.value })} /></Field><div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr(guest ? 'custody.link.sendNo' : 'custody.sayNo')}</button><button type="button" className="btn btn-soft" onClick={() => setReply(null)}>{tr('custody.cancel')}</button></div></form>}</li>; };
  return <section className="panel extra-panel" aria-labelledby="custody-requests"><h2 id="custody-requests"><ArrowLeftRight size={19} aria-hidden="true" /> {tr('custody.requests')}</h2>
    {waiting.length > 0 ? <ul className="price-history">{waiting.map(row)}</ul> : !shown && <p className="muted">{tr('custody.noRequests')}</p>}
    {writable && (shown ? requestForm() : <button type="button" className="btn btn-soft" onClick={() => setForm({ asked_by: here, place: other(here), from_on: '', to_on: '', back: false, back_from: '', back_to: '', message: '' })}><Plus size={15} /> {tr('custody.addRequest')}</button>)}
    {past.length > 0 && <details className="cards-closed"><summary>{tr('custody.pastRequests', { count: past.length })}</summary><ul className="price-history">{(all ? past : past.slice(0, SHOWN)).map(row)}</ul>{past.length > SHOWN && !all && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('custody.showAllRequests')}</button>}</details>}</section>;
}

export function Log({ plan: c, found, today, writable, working, saving, insert, update, drop, share, onNotify, guest = false }) {
  const { t: tr, date } = useLanguage(), here = c.here || 'a', [form, setForm] = useState(null), [all, setAll] = useState(false), set = patch => setForm(f => ({ ...f, ...patch })), rows = sortLog(found.log, c), day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'short' });
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeLog(form, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= D.log) { onNotify(tr('custody.error.logLimit'), { error: true }); return; }
    if (await (form.id ? update('log', [form.id], result.value) : insert('log', [{ ...result.value, author: here }]))) { setForm(null); onNotify(tr('custody.logSaved')); }
  }); };
  const logForm = () => <form className="extra-form cards-form" onSubmit={submit}><div className="extra-row"><Field label={tr('custody.logKind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{LOG_KINDS.map(k => <option key={k} value={k}>{tr('custody.log.' + k)}</option>)}</select></Field><Field label={tr('custody.logDay')}><input type="date" required max={today} value={form.on_date} onChange={e => set({ on_date: e.target.value })} /></Field></div>
    <Field label={tr('custody.logText')}><textarea rows={3} required maxLength={D.body} value={form.body} placeholder={tr('custody.logExample')} onChange={e => set({ body: e.target.value })} /></Field>
    {!guest && <label className="extra-toggle"><input type="checkbox" checked={form.shared} onChange={e => set({ shared: e.target.checked })} /> {tr('custody.logShared', { home: homeName(c, other(here)) })}</label>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('custody.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('custody.cancel')}</button></div></form>;
  return <section className="panel extra-panel" aria-labelledby="custody-log"><h2 id="custody-log"><NotebookPen size={19} aria-hidden="true" /> {tr('custody.log')}</h2><p className="muted">{tr('custody.logHelp')}</p>
    {writable && (form && !form.id ? logForm() : <button type="button" className="btn btn-soft" onClick={() => setForm({ id: null, kind: 'health', on_date: today, body: '', shared: true })}><Plus size={15} /> {tr('custody.addLog')}</button>)}
    {rows.length > 0 && <ul className="price-history">{(all ? rows : rows.slice(0, SHOWN)).map(l => { const name = `${tr('custody.log.' + l.kind)}, ${day(l.on_date)}`; return <li key={l.id}><span><span><b>{name}</b> · {homeName(c, l.author)}{!l.shared && <> <EyeOff size={14} aria-hidden="true" /> {tr('custody.logPrivate')}</>}</span><span className="custody-text">{l.body}</span></span>
      {writable && !guest && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('custody.sendLogNamed', { name })} title={tr('custody.send')} onClick={() => share(`${c.children}, ${name}`, [l.body])}><Share2 size={15} /></button>{l.author === here && <button type="button" className="icon-button" aria-label={tr('custody.editNamed', { name })} title={tr('custody.edit')} onClick={() => setForm({ ...l })}><Pencil size={15} /></button>}<button type="button" className="icon-button danger" aria-label={tr('custody.deleteNamed', { name })} title={tr('custody.delete')} onClick={() => drop('log', l, name)}><Trash2 size={15} /></button></span>}{form?.id === l.id && logForm()}</li>; })}</ul>}
    {rows.length > SHOWN && !all && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('custody.showAllLog')}</button>}</section>;
}
