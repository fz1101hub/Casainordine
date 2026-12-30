'use client';
// Mutuo e prestiti (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v108), in «Rate e scadenze»: quanto resta,
// quanto della rata sono interessi, quando finisce e che cosa cambia versando qualcosa in anticipo. I conti sono in
// lib/mortgage.mjs e sono una stima: la pagina dice che fa fede il piano della banca.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Info, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { CHANGE_KINDS, EXTRA_EFFECTS, LOAN_KINDS, LOAN_LIMITS as L, loanSummary, normalizeChange, normalizeLoan, simulateExtra } from '../lib/mortgage.mjs';
import { numberFormat } from '../lib/formats.mjs';

const BLANK = { id: null, name: '', kind: 'mortgage', bank: '', principal: '', annual_rate: '', rate_type: 'fixed', months: '', first_on: '', notes: '' };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function MortgagesSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_mortgages' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [changes, setChanges] = useState([]), [open, setOpen] = useState(null), [form, setForm] = useState(null), [change, setChange] = useState(null), [what, setWhat] = useState('');
  const today = todayRome(), ids = rows.map(r => r.id).sort().join();
  useEffect(() => { setOpen(null); setForm(null); setChange(null); setChanges([]); setWhat(''); }, [homeId, user?.id]);
  const loadChanges = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_mortgage_extras').select('*', count ? { count: 'exact' } : undefined).in('mortgage_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setChanges(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadChanges(); }, [loadChanges]);
  const list = useMemo(() => rows.map(loan => { const mine = changes.filter(c => c.mortgage_id === loan.id).sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at || '').localeCompare(String(a.created_at || ''))); return { loan, mine, now: loanSummary(loan, mine, today) }; }).sort((a, b) => Number(a.now.done) - Number(b.now.done) || b.now.balance - a.now.balance || a.loan.name.localeCompare(b.loan.name)), [rows, changes, today]);

  const euro = cents => money(cents / 100), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), month = iso => date(iso, { month: 'long', year: 'numeric' }), percent = value => numberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value), rateText = value => `${numberFormat(locale, { maximumFractionDigits: 3 }).format(value)}%`;
  const set = patch => setForm(f => ({ ...f, ...patch })), setC = patch => setChange(c => ({ ...c, ...patch }));
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeLoan(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('mortgage.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { setForm(null); setOpen(row.id); onNotify(tr('mortgage.saved', { name: row.name })); }
  }); };
  const submitChange = (event, loan, mine) => { event.preventDefault(); saving(async () => {
    const result = normalizeChange(change, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!change.id && mine.length >= L.changes) { onNotify(tr('mortgage.error.changesLimit'), { error: true }); return; }
    if (demo) { const row = { ...result.value, id: change.id || newId(), mortgage_id: loan.id, created_at: new Date().toISOString() }; setChanges(all => [...all.filter(c => c.id !== row.id), row]); } else {
      const { data, error } = change.id ? await client.from('home_mortgage_extras').update(result.value).eq('id', change.id).select('*').single() : await client.from('home_mortgage_extras').insert({ ...result.value, mortgage_id: loan.id }).select('*').single();
      if (failed(error)) return;
      setChanges(all => [...all.filter(c => c.id !== data.id), data]);
    }
    setChange(null); onNotify(tr('mortgage.changeSaved'));
  }); };
  const drop = async loan => { if (await remove(loan, { title: loan.name, question: tr('mortgage.deleteConfirm', { name: loan.name }), message: tr('mortgage.deleted', { name: loan.name }), confirmLabel: tr('mortgage.delete') })) setForm(null); };
  const changeText = c => (c.kind === 'rate' ? tr('mortgage.change.rate', { rate: rateText(c.rate) }) : tr(c.kind === 'balance' ? 'mortgage.change.balance' : `mortgage.change.${c.effect}`, { amount: euro(c.amount_cents) }));
  const dropChange = c => saving(async () => {
    if (!demo && failed((await client.from('home_mortgage_extras').delete().eq('id', c.id)).error)) return;
    const before = changes, title = `${changeText(c)}, ${day(c.on_date)}`; setChanges(all => all.filter(x => x.id !== c.id));
    await notifyDeleted({ client, demo, table: 'home_mortgage_extras', id: c.id, title, message: tr('mortgage.deleted', { name: title }), tr, onNotify, reload: loadChanges, restore: () => setChanges(before) });
  });

  const loanForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'mortgage.editTitle' : 'mortgage.add')}</h3>
    <div className="extra-row"><Field label={tr('mortgage.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{LOAN_KINDS.map(k => <option key={k} value={k}>{tr('mortgage.kind.' + k)}</option>)}</select></Field><Field label={tr('mortgage.name')}><input required maxLength={L.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('mortgage.principal')}><DecimalInput required min="1" max={L.maxCents / 100} value={form.principal} onChange={e => set({ principal: e.target.value })} /></Field><Field label={tr('mortgage.rate')}><DecimalInput required decimals={3} min="0" max={L.maxRate} value={form.annual_rate} onChange={e => set({ annual_rate: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('mortgage.months')}><input type="number" inputMode="numeric" required min="1" max={L.months} step="1" value={form.months} onChange={e => set({ months: e.target.value })} /></Field><Field label={tr('mortgage.first')}><input type="date" required value={form.first_on} onChange={e => set({ first_on: e.target.value })} /></Field></div>
    <small className="muted">{tr('mortgage.startHelp')}</small>
    <div className="extra-row"><Field label={tr('mortgage.rateType')}><select value={form.rate_type} onChange={e => set({ rate_type: e.target.value })}><option value="fixed">{tr('mortgage.fixed')}</option><option value="variable">{tr('mortgage.variable')}</option></select></Field><Field label={tr('mortgage.bank')}><input maxLength={L.bank} value={form.bank} onChange={e => set({ bank: e.target.value })} /></Field></div>
    <Field label={tr('mortgage.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('mortgage.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('mortgage.cancel')}</button></div></form>;
  const changeForm = (loan, mine) => <form className="extra-form cards-form" onSubmit={e => submitChange(e, loan, mine)}><h4>{tr(change.id ? 'mortgage.changeEdit' : 'mortgage.changeAdd')}</h4>
    <div className="extra-row"><Field label={tr('mortgage.changeKind')}><select value={change.kind} onChange={e => setC({ kind: e.target.value })}>{CHANGE_KINDS.map(k => <option key={k} value={k}>{tr('mortgage.changeKind.' + k)}</option>)}</select></Field><Field label={tr('mortgage.changeDate')}><input type="date" required max={today} value={change.on_date} onChange={e => setC({ on_date: e.target.value })} /></Field></div>
    {change.kind === 'rate' ? <Field label={tr('mortgage.newRate')}><DecimalInput required decimals={3} min="0" max={L.maxRate} value={change.rate} onChange={e => setC({ rate: e.target.value })} /></Field> : <Field label={tr(change.kind === 'extra' ? 'mortgage.extraAmount' : 'mortgage.balanceAmount')}><DecimalInput required min={change.kind === 'extra' ? '0.01' : '0'} max={L.maxCents / 100} value={change.amount} onChange={e => setC({ amount: e.target.value })} /></Field>}
    {change.kind === 'extra' && <Field label={tr('mortgage.effect')}><select value={change.effect} onChange={e => setC({ effect: e.target.value })}>{EXTRA_EFFECTS.map(k => <option key={k} value={k}>{tr('mortgage.effect.' + k)}</option>)}</select></Field>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('mortgage.save')}</button><button type="button" className="btn btn-soft" onClick={() => setChange(null)}>{tr('mortgage.cancel')}</button></div></form>;
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const panel = ({ loan, mine, now }) => {
    const shown = open === loan.id, cents = Math.round(Number(String(what).replace(',', '.')) * 100), trial = shown && !now.done ? simulateExtra(loan, mine, cents, today) : null;
    return <li key={loan.id} className="cards-row mortgage"><div className="cards-head"><div><h3><button type="button" className="trip-toggle" aria-expanded={shown} onClick={() => { setForm(null); setChange(null); setWhat(''); setOpen(shown ? null : loan.id); }}>{loan.name} <ChevronDown size={16} aria-hidden="true" /></button></h3>
      <small>{[tr('mortgage.kind.' + loan.kind), loan.bank, `${tr('mortgage.' + loan.rate_type)} ${rateText(mine.find(c => c.kind === 'rate')?.rate ?? loan.annual_rate)}`].filter(Boolean).join(' · ')}</small></div>
      {writable && shown && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('mortgage.editNamed', { name: loan.name })} title={tr('mortgage.edit')} onClick={() => setForm({ ...BLANK, ...loan, principal: loan.principal_cents / 100 })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('mortgage.deleteNamed', { name: loan.name })} title={tr('mortgage.delete')} onClick={() => drop(loan)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === loan.id && loanForm()}
      <progress max={100} value={Math.round(now.share * 100)} aria-label={tr('mortgage.progress', { name: loan.name, percent: percent(now.share) })} />
      {now.done ? <p><b>{tr('mortgage.finished')}</b></p> : <dl className="fuel-stats">{stat(tr('mortgage.balance'), euro(now.balance), tr('mortgage.returned', { percent: percent(now.share) }))}
        {now.next && stat(tr('mortgage.next', { date: day(now.next.date) }), euro(now.next.total), tr('mortgage.split', { principal: euro(now.next.principal), interest: euro(now.next.interest) }))}
        {stat(tr('mortgage.end'), month(now.end), tr('mortgage.leftCount', { count: now.left }))}{stat(tr('mortgage.interestLeft'), euro(now.leftInterest), tr('mortgage.interestPaid', { amount: euro(now.paidInterest) }))}</dl>}
      {shown && <>{!now.done && now.next && <div className="mortgage-try"><h4>{tr('mortgage.tryTitle')}</h4><Field label={tr('mortgage.tryAmount')}><DecimalInput min="0.01" max={L.maxCents / 100} value={what} onChange={e => setWhat(e.target.value)} /></Field>
          <div role="status">{trial && <><p><b>{tr('mortgage.effect.shorter')}:</b> {tr('mortgage.tryShorter', { count: trial.shorter.months, end: month(!trial.shorter.end || trial.shorter.end < today ? today : trial.shorter.end), saved: euro(trial.shorter.saved) })}</p><p><b>{tr('mortgage.effect.lower')}:</b> {tr('mortgage.tryLower', { before: euro(trial.lower.before), after: euro(trial.lower.next), saved: euro(trial.lower.saved) })}</p></>}</div>
          <small className="muted">{tr('mortgage.tryHelp')}</small></div>}
        <h4>{tr('mortgage.changes')}</h4>{mine.length ? <ul className="price-history">{mine.map(c => { const title = `${changeText(c)}, ${day(c.on_date)}`; return <li key={c.id}><span>{day(c.on_date)} · {changeText(c)}</span>{writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('mortgage.editNamed', { name: title })} title={tr('mortgage.edit')} onClick={() => setChange({ id: c.id, loan: loan.id, kind: c.kind, on_date: c.on_date, amount: c.amount_cents === null ? '' : c.amount_cents / 100, effect: c.effect || 'shorter', rate: c.rate ?? '' })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('mortgage.deleteNamed', { name: title })} title={tr('mortgage.delete')} onClick={() => dropChange(c)}><Trash2 size={15} /></button></span>}</li>; })}</ul> : <p className="muted">{tr('mortgage.noChanges')}</p>}
        {writable && (change?.loan === loan.id ? changeForm(loan, mine) : <button type="button" className="btn btn-soft" onClick={() => setChange({ id: null, loan: loan.id, kind: 'extra', on_date: today, amount: '', effect: 'shorter', rate: '' })}><Plus size={15} /> {tr('mortgage.changeAdd')}</button>)}
        <details><summary>{tr('mortgage.years')}</summary><div className="table-scroll" tabIndex={0} role="group" aria-label={tr('mortgage.years')}><table className="mortgage-years"><thead><tr><th scope="col">{tr('mortgage.year')}</th><th scope="col">{tr('mortgage.col.principal')}</th><th scope="col">{tr('mortgage.col.interest')}</th><th scope="col">{tr('mortgage.col.balance')}</th></tr></thead><tbody>{now.years.map(y => <tr key={y.year} className={y.year === today.slice(0, 4) ? 'now' : ''}><th scope="row">{y.year}</th><td>{euro(y.principal)}</td><td>{euro(y.interest)}</td><td>{euro(y.balance)}</td></tr>)}</tbody></table></div>{loan.kind === 'mortgage' && <small className="muted">{tr('mortgage.taxNote')}</small>}</details>
        {loan.notes && <p className="trip-notes">{loan.notes}</p>}</>}</li>;
  };

  return <section className="panel extra-panel cards mortgages" aria-labelledby="mortgage-title"><h2 id="mortgage-title"><Landmark size={19} aria-hidden="true" /> {tr('mortgage.title')}</h2><p>{tr('mortgage.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('mortgage.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {list.length ? <ul className="cards-list">{list.map(panel)}</ul> : <p className="muted">{tr('mortgage.none')}</p>}
      {writable && (form && !form.id ? loanForm() : <button type="button" className="btn btn-primary" onClick={() => { setOpen(null); setForm(BLANK); }}><Plus size={16} /> {tr('mortgage.add')}</button>)}
      {list.length > 0 && <small className="muted">{tr('mortgage.estimate')}</small>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.mortgage.json).
export default withSection('mortgage', MortgagesSection);
