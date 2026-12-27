'use client';
// Assicurazioni e sinistri (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v112), in «Contratti e abbonamenti»:
// che cosa copre ogni polizza, quanto costa, quando scade, e a che punto sono i danni denunciati. I conti sono in
// lib/policies.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleOff, FileWarning, Info, Mail, Pencil, Phone, Plus, RefreshCw, RotateCcw, Trash2, TriangleAlert, Umbrella } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { telLink } from '../lib/contacts.mjs';
import { CLAIM_STATUS, PAY_MONTHS, POLICY_KINDS, POLICY_LIMITS as L, POLICY_NOTICE, POLICY_REMIND, claimState, normalizeClaim, normalizePolicy, policySummary, renewal, yearlyPremium } from '../lib/policies.mjs';

const BLANK = { id: null, name: '', kind: 'home', company: '', number: '', covered: '', limit: '', deductible: '', premium: '', pay_months: 12, expires_on: '', auto_renew: false, notice_days: 30, remind_days: 30, contact: '', claim_phone: '', claim_email: '', notes: '' };
const CLAIM = { id: null, what: '', happened_on: '', status: 'todo', reported_on: '', number: '', next_step: '', next_on: '', asked: '', paid: '', closed_on: '', contact: '', notes: '' };
const withValue = (list, value) => (value === '' || value === null || list.includes(Number(value)) ? list : [...list, Number(value)].sort((a, b) => a - b));
const typed = cents => (cents === null || cents === undefined ? '' : Number(cents) / 100);
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function PoliciesSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_policies' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [claims, setClaims] = useState([]), [form, setForm] = useState(null), [claim, setClaim] = useState(null), [renew, setRenew] = useState(null);
  const today = todayRome(), ids = rows.map(r => r.id).sort().join(), summary = useMemo(() => policySummary(rows, today), [rows, today]);
  useEffect(() => { setClaims([]); setForm(null); setClaim(null); setRenew(null); }, [homeId, user?.id]);
  const loadClaims = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_claims').select('*', count ? { count: 'exact' } : undefined).in('policy_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setClaims(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadClaims(); }, [loadClaims]);

  const euro = cents => money(Number(cents) / 100), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), set = patch => setForm(f => ({ ...f, ...patch })), setC = patch => setClaim(c => ({ ...c, ...patch }));
  const open = p => { setClaim(null); setRenew(null); setForm(p ? { ...BLANK, ...p, limit: typed(p.limit_cents), deductible: typed(p.deductible_cents), premium: typed(p.premium_cents), remind_days: p.remind_days ?? '' } : BLANK); };
  const openClaim = (p, c) => { setForm(null); setRenew(null); setClaim(c ? { ...CLAIM, ...c, asked: typed(c.asked_cents), paid: typed(c.paid_cents), reported_on: c.reported_on || '', next_on: c.next_on || '', closed_on: c.closed_on || '' } : { ...CLAIM, policy_id: p.id, happened_on: today }); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizePolicy(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('policy.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('policy.saved', { name: result.value.name })); }
  }); };
  const submitRenew = (event, p) => { event.preventDefault(); saving(async () => {
    const result = normalizePolicy({ ...p, limit: typed(p.limit_cents), deductible: typed(p.deductible_cents), premium: renew.premium, expires_on: renew.expires_on });
    if (result.error || renew.expires_on <= p.expires_on) { onNotify(tr(result.error || 'policy.error.renew'), { error: true }); return; }
    if (await save(p.id, { expires_on: result.value.expires_on, premium_cents: result.value.premium_cents })) { setRenew(null); onNotify(tr('policy.renewed', { name: p.name, date: day(renew.expires_on) })); }
  }); };
  const end = (p, on) => saving(async () => {
    if (!(await save(p.id, { ended_on: on }))) return;
    onNotify(tr(on ? 'policy.endedDone' : 'policy.reopened', { name: p.name }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: p.name }), run: () => saving(() => save(p.id, { ended_on: p.ended_on || null })) } });
  });
  const submitClaim = (event, p, mine) => { event.preventDefault(); saving(async () => {
    const result = normalizeClaim(claim, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!claim.id && mine.length >= L.claims) { onNotify(tr('policy.error.claimsLimit'), { error: true }); return; }
    let row;
    if (demo) row = { ...result.value, id: claim.id || newId(), policy_id: p.id, created_at: new Date().toISOString() }; else {
      const { data, error } = claim.id ? await client.from('home_claims').update(result.value).eq('id', claim.id).select('*').single() : await client.from('home_claims').insert({ ...result.value, policy_id: p.id }).select('*').single();
      if (failed(error)) return; row = data;
    }
    setClaims(old => [...old.filter(c => c.id !== row.id), row]); setClaim(null); onNotify(tr('policy.claimSaved', { what: row.what }));
  }); };
  const drop = p => remove(p, { title: p.name, question: tr('policy.deleteConfirm', { name: p.name }), message: tr('policy.deleted', { name: p.name }), confirmLabel: tr('policy.delete') });
  const dropClaim = c => saving(async () => {
    if (!demo && failed((await client.from('home_claims').delete().eq('id', c.id)).error)) return;
    const before = claims; setClaims(old => old.filter(x => x.id !== c.id));
    await notifyDeleted({ client, demo, table: 'home_claims', id: c.id, title: c.what, message: tr('policy.deleted', { name: c.what }), tr, onNotify, reload: loadClaims, restore: () => setClaims(before) });
  });

  const buttons = close => <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('policy.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('policy.cancel')}</button></div>;
  const policyForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'policy.editTitle' : 'policy.add')}</h3>
    <div className="extra-row"><Field label={tr('policy.name')}><input required maxLength={L.name} value={form.name} placeholder={tr('policy.nameExample')} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('policy.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{POLICY_KINDS.map(k => <option key={k} value={k}>{tr('policy.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('policy.company')}><input maxLength={L.company} value={form.company} onChange={e => set({ company: e.target.value })} /></Field><Field label={tr('policy.number')}><input maxLength={L.number} autoComplete="off" value={form.number} onChange={e => set({ number: e.target.value })} /></Field></div>
    <Field label={tr('policy.covered')}><textarea rows={2} maxLength={L.covered} value={form.covered} placeholder={tr('policy.coveredExample')} onChange={e => set({ covered: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('policy.limitField')}><DecimalInput min="0" max={L.maxLimit / 100} value={form.limit} onChange={e => set({ limit: e.target.value })} /></Field><Field label={tr('policy.deductibleField')}><DecimalInput min="0" max={L.maxCents / 100} value={form.deductible} onChange={e => set({ deductible: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('policy.premiumField')}><DecimalInput min="0" max={L.maxPremium / 100} value={form.premium} onChange={e => set({ premium: e.target.value })} /></Field><Field label={tr('policy.pay')}><select value={form.pay_months} onChange={e => set({ pay_months: Number(e.target.value) })}>{PAY_MONTHS.map(m => <option key={m} value={m}>{tr('policy.pay.' + m)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('policy.expires')}><input type="date" required value={form.expires_on} onChange={e => set({ expires_on: e.target.value })} /></Field><Field label={tr('policy.remind')}><select value={form.remind_days} onChange={e => set({ remind_days: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">{tr('policy.remindNone')}</option>{withValue(POLICY_REMIND, form.remind_days).map(n => <option key={n} value={n}>{tr('policy.remindDays', { count: n })}</option>)}</select></Field></div>
    {form.kind === 'car' ? <p className="muted">{tr('policy.carNote')}</p> : <><label className="extra-toggle"><input type="checkbox" checked={form.auto_renew} onChange={e => set({ auto_renew: e.target.checked })} /> {tr('policy.auto')}</label>
      {form.auto_renew && <Field label={tr('policy.notice')}><select value={form.notice_days} onChange={e => set({ notice_days: Number(e.target.value) })}>{withValue(POLICY_NOTICE, form.notice_days).map(n => <option key={n} value={n}>{n ? tr('policy.noticeDays', { count: n }) : tr('policy.noticeNone')}</option>)}</select></Field>}</>}
    <div className="extra-row"><Field label={tr('policy.claimPhone')}><input type="tel" maxLength={L.phone} value={form.claim_phone} onChange={e => set({ claim_phone: e.target.value })} /></Field><Field label={tr('policy.claimEmail')}><input type="email" maxLength={L.email} value={form.claim_email} onChange={e => set({ claim_email: e.target.value })} /></Field></div>
    <Field label={tr('policy.contact')}><input maxLength={L.contact} value={form.contact} onChange={e => set({ contact: e.target.value })} /></Field>
    <Field label={tr('policy.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>{buttons(() => setForm(null))}</form>;
  const claimForm = (p, mine) => { const closed = ['paid', 'refused'].includes(claim.status); return <form className="extra-form cards-form" onSubmit={e => submitClaim(e, p, mine)}><h4>{tr(claim.id ? 'policy.claimEdit' : 'policy.claimAdd')}</h4>
    {!claim.id && <ul className="year-list"><li>{tr('policy.tip.report')}</li><li>{tr('policy.tip.photos')}</li><li>{tr(p.kind === 'car' ? 'policy.tip.car' : 'policy.tip.repair')}</li></ul>}
    <Field label={tr('policy.what')}><input required maxLength={L.what} value={claim.what} placeholder={tr('policy.whatExample')} onChange={e => setC({ what: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('policy.happened')}><input type="date" required max={today} value={claim.happened_on} onChange={e => setC({ happened_on: e.target.value })} /></Field><Field label={tr('policy.status')}><select value={claim.status} onChange={e => setC({ status: e.target.value, ...(claim.status === 'todo' && !claim.reported_on && e.target.value !== 'todo' ? { reported_on: today } : {}) })}>{CLAIM_STATUS.map(s => <option key={s} value={s}>{tr('policy.status.' + s)}</option>)}</select></Field></div>
    {claim.status !== 'todo' && <div className="extra-row"><Field label={tr('policy.reported')}><input type="date" max={today} value={claim.reported_on} onChange={e => setC({ reported_on: e.target.value })} /></Field><Field label={tr('policy.claimNumber')}><input maxLength={L.number} value={claim.number} onChange={e => setC({ number: e.target.value })} /></Field></div>}
    {!closed && <div className="extra-row"><Field label={tr('policy.step')}><input maxLength={L.step} value={claim.next_step} placeholder={tr('policy.stepExample')} onChange={e => setC({ next_step: e.target.value })} /></Field><Field label={tr('policy.stepOn')}><input type="date" value={claim.next_on} onChange={e => setC({ next_on: e.target.value })} /></Field></div>}
    <div className="extra-row"><Field label={tr('policy.asked')}><DecimalInput min="0" max={L.maxCents / 100} value={claim.asked} onChange={e => setC({ asked: e.target.value })} /></Field>{claim.status === 'paid' && <Field label={tr('policy.paid')}><DecimalInput min="0" max={L.maxCents / 100} value={claim.paid} onChange={e => setC({ paid: e.target.value })} /></Field>}</div>
    <Field label={tr('policy.claimContact')}><input maxLength={L.claimContact} value={claim.contact} onChange={e => setC({ contact: e.target.value })} /></Field>
    <Field label={tr('policy.notes')}><textarea rows={2} maxLength={L.notes} value={claim.notes} onChange={e => setC({ notes: e.target.value })} /></Field>{buttons(() => setClaim(null))}</form>; };
  const claimRow = (p, c, mine) => { const now = claimState(c, today); return <li key={c.id}><span><span><b>{c.what}</b> · {day(c.happened_on)} · {tr('policy.status.' + c.status)}{c.number ? ` · ${tr('policy.numberLine', { number: c.number })}` : ''}</span>
      {c.status === 'todo' && <small className={now.late ? 'income-late' : ''}>{tr(now.late ? 'policy.reportLate' : 'policy.reportBy', { date: day(now.reportBy) })}</small>}
      {now.open && (c.next_step || c.next_on) && <small>{[c.next_step || tr('policy.stepDefault'), c.next_on && day(c.next_on)].filter(Boolean).join(' · ')}</small>}
      {now.open && c.status !== 'todo' && now.waiting > 0 && <small>{tr('policy.waiting', { count: now.waiting })}</small>}
      {c.status === 'paid' && c.paid_cents !== null && <small>{c.asked_cents > c.paid_cents ? tr('policy.paidOf', { paid: euro(c.paid_cents), asked: euro(c.asked_cents) }) : tr('policy.paidLine', { paid: euro(c.paid_cents) })}</small>}{c.status !== 'paid' && c.asked_cents > 0 && <small>{tr('policy.askedLine', { amount: euro(c.asked_cents) })}</small>}
      {c.contact && <small>{c.contact}</small>}{c.notes && <small>{c.notes}</small>}</span>
    {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('policy.editNamed', { name: c.what })} title={tr('policy.edit')} onClick={() => openClaim(p, c)}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('policy.deleteNamed', { name: c.what })} title={tr('policy.delete')} onClick={() => dropClaim(c)}><Trash2 size={15} /></button></span>}{claim?.id === c.id && claimForm(p, mine)}</li>; };
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const row = (p, now) => { const mine = claims.filter(c => c.policy_id === p.id).sort((a, b) => Number(claimState(b, today).open) - Number(claimState(a, today).open) || b.happened_on.localeCompare(a.happened_on)), changed = p.old_premium_cents > 0 && p.old_premium_cents !== p.premium_cents ? Math.round((p.premium_cents / p.old_premium_cents - 1) * 100) : 0, tel = telLink(p.claim_phone);
    return <li key={p.id} className="cards-row"><div className="cards-head"><div><h3>{p.name}</h3><small>{[tr('policy.kind.' + p.kind) === p.name ? '' : tr('policy.kind.' + p.kind), p.company, p.number && tr('policy.numberLine', { number: p.number })].filter(Boolean).join(' · ')}</small>{p.covered && <small>{p.covered}</small>}{p.ended_on && <small>{tr('policy.endedOn', { date: day(p.ended_on) })}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('policy.editNamed', { name: p.name })} title={tr('policy.edit')} onClick={() => open(p)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('policy.deleteNamed', { name: p.name })} title={tr('policy.delete')} onClick={() => drop(p)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === p.id && policyForm()}
      {now && ['grace', 'expired'].includes(now.state) && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> {tr(now.state === 'grace' ? 'policy.grace' : p.kind === 'car' ? 'policy.expiredCar' : 'policy.expired', { date: day(now.covered || now.expires) })}</p>}
      {now?.state === 'soon' && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> {now.deadline ? tr('policy.soonNotice', { date: day(now.deadline) }) : now.days === 0 ? tr('policy.soonToday') : tr('policy.soon', { count: now.days })}</p>}
      <dl className="fuel-stats">{now && stat(tr(p.auto_renew ? 'policy.renewsLabel' : 'policy.expiresLabel'), day(now.expires), now.deadline && now.deadline >= today ? tr('policy.noticeBy', { date: day(now.deadline) }) : '')}
        {p.premium_cents > 0 && stat(tr('policy.premium'), euro(yearlyPremium(p)), [Number(p.pay_months) !== 12 ? tr('policy.each', { amount: euro(p.premium_cents), every: tr('policy.pay.' + p.pay_months) }) : '', changed ? tr(changed > 0 ? 'policy.up' : 'policy.down', { percent: Math.abs(changed) }) : ''].filter(Boolean).join(' · '))}
        {p.limit_cents > 0 && stat(tr('policy.limit'), euro(p.limit_cents), tr('policy.limitNote'))}{p.deductible_cents !== null && p.deductible_cents !== undefined && stat(tr('policy.deductible'), euro(p.deductible_cents), tr('policy.deductibleNote'))}</dl>
      {(p.claim_phone || p.claim_email || p.contact || p.notes) && <p className="policy-contact">{tel && <a href={tel} aria-label={tr('policy.callNamed', { name: p.name, phone: p.claim_phone })}><Phone size={14} aria-hidden="true" /> {p.claim_phone}</a>}{p.claim_email && <a href={`mailto:${p.claim_email}`}><Mail size={14} aria-hidden="true" /> {p.claim_email}</a>}{p.contact && <span>{p.contact}</span>}{p.notes && <span className="muted">{p.notes}</span>}</p>}
      {mine.length > 0 && <><h4>{tr('policy.claims')}</h4><ul className="price-history">{mine.map(c => claimRow(p, c, mine))}</ul></>}
      {writable && (claim && !claim.id && claim.policy_id === p.id ? claimForm(p, mine) : renew?.id === p.id ? <form className="extra-form cards-form" onSubmit={e => submitRenew(e, p)}><h4>{tr('policy.renewTitle')}</h4><div className="extra-row"><Field label={tr('policy.renewUntil')}><input type="date" required value={renew.expires_on} onChange={e => setRenew({ ...renew, expires_on: e.target.value })} /></Field><Field label={tr('policy.premiumField')}><DecimalInput min="0" max={L.maxPremium / 100} value={renew.premium} onChange={e => setRenew({ ...renew, premium: e.target.value })} /></Field></div>{buttons(() => setRenew(null))}</form>
        : <div className="extra-buttons cards-actions">{!p.ended_on && <button type="button" className="btn btn-soft" aria-label={tr('policy.claimAddNamed', { name: p.name })} onClick={() => openClaim(p, null)}><FileWarning size={15} /> {tr('policy.claimAdd')}</button>}
          {p.ended_on ? <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('policy.reopenNamed', { name: p.name })} onClick={() => end(p, null)}><RotateCcw size={15} /> {tr('policy.reopen')}</button> : <>{!p.auto_renew && <button type="button" className={`btn ${now.state === 'ok' ? 'btn-soft' : 'btn-primary'}`} aria-label={tr('policy.renewNamed', { name: p.name })} onClick={() => { setForm(null); setClaim(null); setRenew({ id: p.id, ...renewal(p, today) }); }}><RefreshCw size={15} /> {tr('policy.renew')}</button>}
            <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('policy.endNamed', { name: p.name })} onClick={() => end(p, today)}><CircleOff size={15} /> {tr('policy.end')}</button></>}</div>)}</li>; };

  return <section className="panel extra-panel cards policies" aria-labelledby="policy-title"><h2 id="policy-title"><Umbrella size={19} aria-hidden="true" /> {tr('policy.title')}</h2><p>{tr('policy.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('policy.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {summary.yearly > 0 && <p>{tr('policy.total', { amount: euro(summary.yearly) })}</p>}
      {writable && (form && !form.id ? policyForm() : <button type="button" className={`btn ${summary.active.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => open(null)}><Plus size={16} /> {tr('policy.add')}</button>)}
      {summary.active.length ? <ul className="cards-list">{summary.active.map(x => row(x.policy, x.now))}</ul> : <p className="muted">{tr('policy.none')}</p>}
      {summary.ended.length > 0 && <details className="cards-closed"><summary>{tr('policy.closed', { count: summary.ended.length })}</summary><ul className="cards-list">{summary.ended.map(p => row(p, null))}</ul></details>}
      <p className="muted">{tr('policy.lawNote')}</p></>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.policy.json).
export default withSection('policy', PoliciesSection);
