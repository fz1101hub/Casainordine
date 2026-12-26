'use client';
// Abbonamenti (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v107), in «Contratti e abbonamenti»: quanto
// costano in un anno, quando si rinnovano, entro quando disdire e quali si usano poco. «Disdetto» non cancella niente:
// resta scritto quanto non si spende più. I conti sono in lib/subscriptions.mjs.
import { useMemo, useState } from 'react';
import { CircleOff, ExternalLink, Info, Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { todayRome } from '../lib/dates.mjs';
import { SUB_CATEGORIES, SUB_EVERY, SUB_LIMITS as L, SUB_NOTICE, SUB_REMIND, SUB_USAGE, daysTo, nextCharge, normalizeSubscription, renewalFrom, subscriptionSummary, yearlyCents } from '../lib/subscriptions.mjs';

const BLANK = { id: null, name: '', category: 'video', price: '', every_months: 1, renews_on: '', trial_until: '', notice_days: 1, remind_days: '', usage: 'often', who: '', payment: '', link: '', notes: '' }, SOON = 14;
const withValue = (list, value) => (list.includes(Number(value)) || value === '' ? list : [...list, Number(value)].sort((a, b) => a - b));
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function SubscriptionsSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_subscriptions' });
  const [form, setForm] = useState(null);
  const today = todayRome(), summary = useMemo(() => subscriptionSummary(rows, today), [rows, today]);
  const euro = cents => money(cents / 100), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), set = patch => setForm(f => ({ ...f, ...patch }));
  const every = months => (SUB_EVERY.includes(Number(months)) ? tr('subs.every.' + months) : tr('subs.everyMonths', { count: Number(months) }));
  const open = s => setForm(s ? { ...BLANK, ...s, price: s.price_cents / 100, renews_on: renewalFrom(s, today) || s.renews_on, trial_until: s.trial_until || '', remind_days: s.remind_days ?? '' } : BLANK);
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeSubscription(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('subs.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('subs.saved', { name: result.value.name })); }
  }); };
  const cancel = (s, on) => saving(async () => {
    if (!(await save(s.id, { cancelled_on: on }))) return;
    onNotify(on ? tr('subs.cancelledDone', { name: s.name, amount: euro(yearlyCents(s)) }) : tr('subs.resumed', { name: s.name }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: s.name }), run: () => saving(() => save(s.id, { cancelled_on: s.cancelled_on || null })) } });
  });
  const drop = s => remove(s, { title: s.name, question: tr('subs.deleteConfirm', { name: s.name }), message: tr('subs.deleted', { name: s.name }), confirmLabel: tr('subs.delete') });
  const subForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'subs.editTitle' : 'subs.add')}</h3>
    <div className="extra-row"><Field label={tr('subs.name')}><input required maxLength={L.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('subs.category')}><select value={form.category} onChange={e => set({ category: e.target.value })}>{SUB_CATEGORIES.map(k => <option key={k} value={k}>{tr('subs.category.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('subs.price')}><DecimalInput required min="0" max={L.maxCents / 100} value={form.price} onChange={e => set({ price: e.target.value })} /></Field><Field label={tr('subs.every')}><select value={form.every_months} onChange={e => set({ every_months: Number(e.target.value) })}>{withValue(SUB_EVERY, form.every_months).map(m => <option key={m} value={m}>{every(m)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('subs.renews')}><input type="date" required value={form.renews_on} onChange={e => set({ renews_on: e.target.value })} /></Field><Field label={tr('subs.trial')}><input type="date" value={form.trial_until} onChange={e => set({ trial_until: e.target.value, ...(form.renews_on ? {} : { renews_on: e.target.value }) })} /></Field></div>
    <div className="extra-row"><Field label={tr('subs.notice')}><select value={form.notice_days} onChange={e => set({ notice_days: Number(e.target.value) })}>{withValue(SUB_NOTICE, form.notice_days).map(n => <option key={n} value={n}>{n === 0 ? tr('subs.noticeNone') : tr('subs.noticeDays', { count: n })}</option>)}</select></Field>
      <Field label={tr('subs.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">{tr('subs.remindNone')}</option>{withValue(SUB_REMIND, form.remind_days).map(n => <option key={n} value={n}>{tr('subs.remindDays', { count: n })}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('subs.usage')}><select value={form.usage} onChange={e => set({ usage: e.target.value })}>{SUB_USAGE.map(u => <option key={u} value={u}>{tr('subs.usage.' + u)}</option>)}</select></Field><Field label={tr('subs.who')}><input maxLength={L.who} value={form.who} onChange={e => set({ who: e.target.value })} /></Field></div>
    <Field label={tr('subs.payment')}><input maxLength={L.payment} autoComplete="off" value={form.payment} placeholder={tr('subs.paymentPlaceholder')} onChange={e => set({ payment: e.target.value })} /></Field>
    <Field label={tr('subs.link')}><input type="url" maxLength={L.link} value={form.link} onChange={e => set({ link: e.target.value })} /></Field>
    <Field label={tr('subs.notes')}><input maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('subs.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('subs.cancel')}</button></div></form>;
  const row = s => { const next = nextCharge(s, today), near = next && daysTo(today, next.deadline) <= SOON, ended = Boolean(s.cancelled_on), raised = !ended && s.old_price_cents !== null && s.old_price_cents !== undefined && s.price_cents > s.old_price_cents; return <li key={s.id} className="cards-row"><div className="cards-head"><div><b>{s.name}</b>
      <small>{[`${euro(s.price_cents)} ${every(s.every_months)}`, Number(s.every_months) !== 12 ? tr('subs.perYear', { amount: euro(yearlyCents(s)) }) : '', tr('subs.category.' + s.category), s.who].filter(Boolean).join(' · ')}</small>
      {ended ? <small>{tr('subs.cancelledOn', { date: day(s.cancelled_on) })}</small> : next && <small><span className={near ? 'extra-pill cards-soon' : ''}>{tr(next.what === 'trial' ? 'subs.trialEnds' : 'subs.renewsOn', { date: day(next.date) })}</span>{next.deadline !== next.date && next.deadline >= today ? ` · ${tr('subs.deadline', { date: day(next.deadline) })}` : ''}</small>}
      {raised && <small>{tr('subs.raised', { before: euro(s.old_price_cents), date: day(s.price_changed_on) })}</small>}
      {!ended && s.usage !== 'often' && <small>{tr('subs.used.' + s.usage)}</small>}{s.payment && <small>{tr('subs.paidWith', { payment: s.payment })}</small>}{s.notes && <small>{s.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('subs.editNamed', { name: s.name })} title={tr('subs.edit')} onClick={() => open(s)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('subs.deleteNamed', { name: s.name })} title={tr('subs.delete')} onClick={() => drop(s)}><Trash2 size={16} /></button></div>}</div>
      {(writable || (s.link && !ended)) && <div className="extra-buttons cards-actions">{s.link && !ended && <a className="btn btn-soft" href={s.link} target="_blank" rel="noopener noreferrer" aria-label={tr('subs.openLinkNamed', { name: s.name })}><ExternalLink size={15} /> {tr('subs.openLink')}</a>}
        {writable && (ended ? <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('subs.resumeNamed', { name: s.name })} onClick={() => cancel(s, null)}><RotateCcw size={15} /> {tr('subs.resume')}</button> : <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('subs.markCancelledNamed', { name: s.name })} onClick={() => cancel(s, today)}><CircleOff size={15} /> {tr('subs.markCancelled')}</button>)}</div>}
      {form?.id === s.id && subForm()}</li>; };
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;

  return <section className="panel extra-panel cards subs" aria-labelledby="subs-title"><h2 id="subs-title"><RefreshCw size={19} aria-hidden="true" /> {tr('subs.title')}</h2><p>{tr('subs.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('subs.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {summary.active.length > 0 && <dl className="fuel-stats">{stat(tr('subs.total'), euro(summary.yearly), tr('subs.totalNote', { amount: euro(summary.monthly) }))}
        {summary.categories.length > 1 && stat(tr('subs.top'), tr('subs.category.' + summary.categories[0].id), tr('subs.inYear', { amount: euro(summary.categories[0].cents) }))}
        {summary.saved > 0 && stat(tr('subs.savedTitle'), euro(summary.saved), tr('subs.savedNote'))}</dl>}
      {summary.rare.length > 0 && <div className="subs-rare"><b>{tr('subs.rareTitle', { amount: euro(summary.rareCents) })}</b><p>{tr('subs.rareHelp', { list: summary.rare.map(s => s.name).join(', ') })}</p></div>}
      {writable && (form && !form.id ? subForm() : <button type="button" className="btn btn-primary" onClick={() => open(null)}><Plus size={16} /> {tr('subs.add')}</button>)}
      {summary.active.length ? <ul className="cards-list">{summary.active.map(row)}</ul> : <p className="muted">{tr('subs.none')}</p>}
      {summary.cancelled.length > 0 && <details className="cards-closed"><summary>{tr('subs.closed', { count: summary.cancelled.length })}</summary><ul className="cards-list">{summary.cancelled.map(row)}</ul></details>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.subs.json).
export default withSection('subs', SubscriptionsSection);
