'use client';
// Bonus e agevolazioni (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v128): poche domande sulla famiglia, i bonus che
// vale la pena di controllare con i documenti e la fonte, e quelli che si seguono: da chiedere, chiesti, in arrivo. L'elenco e le
// regole sono in lib/benefits.mjs. L'app non calcola se spettano. Le risposte restano su questo dispositivo.
import { useEffect, useMemo, useState } from 'react';
import { BadgeEuro, CalendarClock, Check, CircleSlash, ExternalLink, FileCheck2, Info, Pencil, Plus, RefreshCw, Send, Trash2, Wallet } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { BENEFITS, BENEFITS_CHECKED, BENEFIT_EVERY, BENEFIT_LIMITS as L, ISEE_STEPS, QUESTIONS, STATUSES, answered, asIncome, benefitGroups, nextYear, normalizeBenefit, suggest, yearly } from '../lib/benefits.mjs';

const BLANK = { id: null, kind: 'other', title: '', who: '', status: 'todo', amount: '', every_months: 1, asked_on: '', next_on: '', ends_on: '', reference: '', url: '', notes: '', remind: true };
const HTTPS = 'https://', BY_KEY = new Map(BENEFITS.map(b => [b.key, b]));
const storeKey = space => `cio-benefits-${space}`;
const read = key => { try { const value = JSON.parse(localStorage.getItem(key) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* senza memoria le risposte valgono finché la pagina è aperta */ } };
const safeUrl = url => (/^https:\/\//i.test(url || '') ? url : '');
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function BenefitsSection({ client, demo, user, homeId, canWrite, onNotify = () => {}, onProcedure = null }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_benefits' });
  const [answers, setAnswers] = useState({}), [family, setFamily] = useState(true), [form, setForm] = useState(null), space = homeId || user?.id || 'demo', today = todayRome();
  // Le domande sono aperte finché non si è risposto; dopo la prima risposta non si chiudono da sole.
  useEffect(() => { const said = read(storeKey(space)); setAnswers(said); setFamily(!answered(said)); setForm(null); }, [space]);
  const answer = patch => setAnswers(old => { const next = { ...old, ...patch }; keep(storeKey(space), next); return next; });
  const groups = useMemo(() => benefitGroups(rows), [rows]), known = useMemo(() => new Set(rows.map(r => r.kind)), [rows]);
  const ideas = useMemo(() => suggest(answers, today).filter(b => !known.has(b.key)), [answers, today, known]), needsIsee = ideas.some(b => b.needsIsee);
  const euro = cents => money(Number(cents) / 100), day = iso => date(iso, { day: 'numeric', month: 'long', year: 'numeric' }), name = b => tr('benefits.name.' + b.key);
  const isee = value => (value === 999999 ? tr('benefits.iseeOver', { amount: money(50000) }) : tr('benefits.iseeUpTo', { amount: money(value) }));
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const full = () => { if (rows.length < L.perSpace) return false; onNotify(tr('benefits.error.limit'), { error: true }); return true; };
  const open = (r, patch = {}) => setForm(r ? { ...BLANK, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])), amount: r.amount_cents ? r.amount_cents / 100 : '', remind: r.remind !== false, ...patch } : { ...BLANK });
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeBenefit(form); if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && full()) return;
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('benefits.saved', { name: result.value.title })); }
  }); };
  // Da un'idea: si segue, oppure si toglie dall'elenco perché non riguarda la famiglia.
  const follow = (b, status) => saving(async () => {
    if (full()) return; const { value } = normalizeBenefit({ kind: b.key, title: name(b), status, next_on: status === 'todo' ? b.due : null, url: b.url });
    if (await save(null, value)) onNotify(tr(status === 'todo' ? 'benefits.followed' : 'benefits.skipped', { name: value.title }));
  });
  // Un cambio con «Annulla»: rimette i valori di prima.
  const change = (r, value, message) => saving(async () => { if (!(await save(r.id, value))) return;
    onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: r.title }), run: () => saving(() => save(r.id, Object.fromEntries(Object.keys(value).map(k => [k, r[k] ?? null])))) } }); });
  const toIncome = r => saving(async () => {
    const value = asIncome(r, today); if (!value) return;
    if (!demo && failed((await client.from('home_incomes').insert({ ...value, user_id: user.id, home_id: homeId || null })).error)) return;
    if (await save(r.id, { in_income: true })) onNotify(tr('benefits.incomeDone', { name: r.title }));
  });
  const drop = r => remove(r, { title: r.title, message: tr('benefits.deleted', { name: r.title }) });

  const editForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'benefits.editTitle' : 'benefits.add')}</h3>
    <div className="extra-row"><Field label={tr('benefits.name')}><input required maxLength={L.title} value={form.title} onChange={e => set({ title: e.target.value })} /></Field><Field label={tr('benefits.who')}><input maxLength={L.who} value={form.who} onChange={e => set({ who: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('benefits.status')}><select value={form.status} onChange={e => set({ status: e.target.value })}>{STATUSES.map(s => <option key={s} value={s}>{tr('benefits.status.' + s)}</option>)}</select></Field><Field label={tr('benefits.nextOn')}><input type="date" value={form.next_on} onChange={e => set({ next_on: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('benefits.amount')}><DecimalInput min="0.01" max={L.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr('benefits.every')}><select value={form.every_months} onChange={e => set({ every_months: Number(e.target.value) })}>{BENEFIT_EVERY.map(n => <option key={n} value={n}>{tr('benefits.every.' + n)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('benefits.askedOn')}><input type="date" max={today} value={form.asked_on} onChange={e => set({ asked_on: e.target.value })} /></Field><Field label={tr('benefits.endsOn')}><input type="date" value={form.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('benefits.reference')}><input maxLength={L.reference} autoComplete="off" value={form.reference} onChange={e => set({ reference: e.target.value })} /></Field><Field label={tr('benefits.url')}><input type="url" maxLength={L.url} placeholder={HTTPS} value={form.url} onChange={e => set({ url: e.target.value })} /></Field></div>
    <Field label={tr('benefits.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('benefits.remind', { limit: L.remindDays })}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('benefits.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('benefits.cancel')}</button></div></form>;
  const link = (url, title) => safeUrl(url) && <a className="btn btn-soft" href={safeUrl(url)} target="_blank" rel="noreferrer" aria-label={tr('benefits.sourceNamed', { name: title })}><ExternalLink size={15} aria-hidden="true" /> {tr('benefits.source')}</a>;
  const row = r => { const soon = r.next_on && (r.status === 'todo' || r.status === 'active') && r.next_on <= addDaysISO(today, L.remindDays), about = BY_KEY.get(r.kind);
    return <li key={r.id} className="cards-row"><div className="cards-head"><div><h3>{r.title}</h3><small>{[tr('benefits.status.' + r.status), r.who, r.asked_on && r.status !== 'todo' && tr('benefits.askedLine', { date: day(r.asked_on) }), r.reference && tr('benefits.referenceLine', { code: r.reference })].filter(Boolean).join(' · ')}</small>{r.notes && <small>{r.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('benefits.editNamed', { name: r.title })} title={tr('benefits.edit')} onClick={() => open(r)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('benefits.deleteNamed', { name: r.title })} title={tr('benefits.delete')} onClick={() => drop(r)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === r.id && editForm()}
      {r.amount_cents > 0 && r.status !== 'no' && <p><b>{euro(r.amount_cents)}</b> {tr('benefits.every.' + r.every_months).toLocaleLowerCase()}{r.ends_on && <small> {tr('benefits.endsLine', { date: day(r.ends_on) })}</small>}</p>}
      {r.next_on && (r.status === 'todo' || r.status === 'active') && <p className={soon ? 'garden-warning' : ''}><CalendarClock size={15} aria-hidden="true" /> <span>{tr(r.next_on < today ? 'benefits.wasDue' : r.status === 'todo' ? 'benefits.askBy' : 'benefits.renewBy', { date: day(r.next_on) })}</span></p>}
      {r.status === 'todo' && about && <p className="muted">{tr('benefits.papers.' + r.kind)}</p>}
      <div className="extra-buttons cards-actions">{writable && r.status === 'todo' && <button type="button" className="btn btn-primary" disabled={working} aria-label={tr('benefits.askedNamed', { name: r.title })} onClick={() => change(r, { status: 'asked', asked_on: today }, tr('benefits.askedDone', { name: r.title }))}><Send size={15} aria-hidden="true" /> {tr('benefits.asked')}</button>}
        {writable && (r.status === 'asked' || (r.status === 'todo' && about?.auto)) && <button type="button" className={`btn ${r.status === 'asked' ? 'btn-primary' : 'btn-soft'}`} aria-label={tr('benefits.arrivesNamed', { name: r.title })} onClick={() => open(r, { status: 'active' })}><Check size={15} aria-hidden="true" /> {tr('benefits.arrives')}</button>}
        {writable && r.status === 'active' && r.next_on && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('benefits.renewedNamed', { name: r.title })} onClick={() => change(r, { next_on: nextYear(r.next_on) }, tr('benefits.renewedDone', { name: r.title, date: day(nextYear(r.next_on)) }))}><RefreshCw size={15} aria-hidden="true" /> {tr('benefits.renewed')}</button>}
        {writable && r.status === 'active' && r.amount_cents > 0 && !r.in_income && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('benefits.incomeNamed', { name: r.title })} onClick={() => toIncome(r)}><Wallet size={15} aria-hidden="true" /> {tr('benefits.income')}</button>}
        {writable && (r.status === 'asked' || r.status === 'todo') && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('benefits.noNamed', { name: r.title })} onClick={() => change(r, { status: 'no' }, tr('benefits.noDone', { name: r.title }))}><CircleSlash size={15} aria-hidden="true" /> {tr('benefits.no')}</button>}
        {writable && r.status === 'no' && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('benefits.againNamed', { name: r.title })} onClick={() => change(r, { status: 'todo' }, tr('benefits.followed', { name: r.title }))}>{tr('benefits.again')}</button>}
        {link(r.url, r.title)}</div></li>; };
  const idea = b => <li key={b.key} className="cards-row"><div className="cards-head"><div><h3>{name(b)}</h3><small>{tr(b.auto ? 'benefits.auto' : 'benefits.onRequest')}{b.due ? ` · ${tr(b.wants ? 'benefits.iseeBy' : 'benefits.by', { date: day(b.due) })}` : ''}</small></div></div>
    <p>{tr('benefits.about.' + b.key)}</p><p className="muted">{tr('benefits.papers.' + b.key)}</p>
    <div className="extra-buttons cards-actions">{writable && <><button type="button" className="btn btn-primary" disabled={working} aria-label={tr('benefits.followNamed', { name: name(b) })} onClick={() => follow(b, 'todo')}><Plus size={15} aria-hidden="true" /> {tr('benefits.follow')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={tr('benefits.skipNamed', { name: name(b) })} onClick={() => follow(b, 'no')}>{tr('benefits.skip')}</button></>}{link(b.url, name(b))}</div></li>;
  const live = [...groups.todo, ...groups.asked, ...groups.active], year = yearly(rows);

  return <section className="panel extra-panel cards benefits" aria-labelledby="benefits-title"><h2 id="benefits-title"><BadgeEuro size={19} aria-hidden="true" /> {tr('benefits.title')}</h2><p>{tr('benefits.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('benefits.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {live.length > 0 && <><h3>{tr('benefits.mine')}</h3>{year > 0 && <p>{tr('benefits.year', { amount: euro(year) })}</p>}<ul className="cards-list">{live.map(row)}</ul></>}
      {writable && (form && !form.id ? editForm() : <button type="button" className="btn btn-soft" onClick={() => open(null)}><Plus size={16} aria-hidden="true" /> {tr('benefits.add')}</button>)}
      <details className="benefits-family" open={family} onToggle={e => setFamily(e.currentTarget.open)}><summary>{tr('benefits.family')}</summary><p className="muted">{tr('benefits.familyHelp')}</p>
        <fieldset><legend>{tr('benefits.questions')}</legend>{QUESTIONS.map(q => <label key={q} className="extra-toggle"><input type="checkbox" checked={Boolean(answers[q])} onChange={e => answer({ [q]: e.target.checked })} /> {tr('benefits.q.' + q)}</label>)}</fieldset>
        <div className="extra-row"><Field label={tr('benefits.born')}><input type="date" max={today} value={answers.born || ''} onChange={e => answer({ born: e.target.value })} /></Field><Field label={tr('benefits.isee')}><select value={answers.isee || ''} onChange={e => answer({ isee: Number(e.target.value) || '' })}><option value="">{tr('benefits.iseeUnknown')}</option>{ISEE_STEPS.map(v => <option key={v} value={v}>{isee(v)}</option>)}</select></Field></div></details>
      {answered(answers) ? <><h3>{tr('benefits.ideas')}</h3>
        {needsIsee && <div className="informative"><Info size={17} aria-hidden="true" /><div><p>{tr('benefits.needsIsee')}</p>{writable && onProcedure && <button type="button" className="btn btn-soft" onClick={() => onProcedure({ kind: 'isee', who: '' })}><FileCheck2 size={15} aria-hidden="true" /> {tr('benefits.openIsee')}</button>}</div></div>}
        {ideas.length > 0 ? <ul className="cards-list">{ideas.map(idea)}</ul> : <p className="muted">{tr('benefits.noIdeas')}</p>}</> : <p className="muted">{tr('benefits.answerFirst')}</p>}
      {groups.no.length > 0 && <details className="cards-closed"><summary>{tr('benefits.closed', { count: groups.no.length })}</summary><ul className="cards-list">{groups.no.map(row)}</ul></details>}
      <p className="muted">{tr('benefits.checked', { date: day(BENEFITS_CHECKED) })}</p></>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.benefits.json).
export default withSection('benefits', BenefitsSection);
