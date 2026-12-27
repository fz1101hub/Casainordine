'use client';
// Entrate e bilancio del mese (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v111), in «Budget e spese»: che
// cosa entra, che cosa è già uscito, che cosa manca da pagare e quanto resta, mese per mese. I conti sono in
// lib/income.mjs; le uscite sono le stesse del Resoconto dell'anno e della Previsione.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Pencil, Plus, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { useLanguage, LoadProblem, useSection, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { loadSpending } from '../lib/spending-sources.mjs';
import { forecastLabel } from '../lib/spending-forecast.mjs';
import { INCOME_EVERY, INCOME_KINDS, INCOME_LIMITS as L, addMonth, balanceHistory, monthBalance, monthEnd, normalizeIncome, normalizeReal, rentsToAdd } from '../lib/income.mjs';

const BLANK = { id: null, name: '', kind: 'salary', who: '', amount: '', every_months: 1, starts_on: '', ends_on: '', notes: '' };
const SHOWN = 8;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function IncomeSection({ client, demo, user, homeId, canWrite, bills = [], utilities = [], onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage(), yearTexts = useSection('year');
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_incomes' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), beginSpending = useLatestRequest();
  const today = todayRome(), now = today.slice(0, 7), ids = rows.map(r => r.id).sort().join();
  const [entries, setEntries] = useState([]), [spending, setSpending] = useState(null), [leases, setLeases] = useState([]), [month, setMonth] = useState(now), [form, setForm] = useState(null), [real, setReal] = useState(null), [all, setAll] = useState(false);
  useEffect(() => { setEntries([]); setForm(null); setReal(null); setAll(false); setMonth(todayRome().slice(0, 7)); }, [homeId, user?.id]);
  const loadEntries = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_income_entries').select('*', count ? { count: 'exact' } : undefined).in('income_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setEntries(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadEntries(); }, [loadEntries]);
  // Le uscite dai sei mesi prima del mese scelto; le rate in calendario fino a quel mese.
  useEffect(() => {
    const fresh = beginSpending(); if (demo || !client || !user?.id) { setSpending({}); return; }
    setSpending(old => (old && old.space === (homeId || '') ? old : null));
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)), current = todayRome().slice(0, 7), first = [addMonth(month, 1 - L.back), current].sort()[0], last = [month, current].sort()[1];
    loadSpending(client, { scope, homeId, from: `${first}-01`, to: monthEnd(last), due: { from: `${current}-01`, to: monthEnd(last) } }).then(({ sources, error }) => {
      if (!fresh()) return; if (error) notifyNow(friendlyError(error, trNow), { error: true }); setSpending({ ...sources, space: homeId || '' });
    }, () => { if (fresh()) setSpending({ space: homeId || '' }); });
  }, [client, demo, homeId, user?.id, month, beginSpending, notifyNow, trNow]);
  useEffect(() => {
    setLeases([]); if (demo || !client || !user?.id) return undefined; let live = true; const q = client.from('home_leases').select('id,property_label,rent,start_on,end_on,status').eq('user_id', user.id).eq('status', 'active');
    (homeId ? q.eq('home_id', homeId) : q.is('home_id', null)).limit(20).then(({ data }) => { if (live) setLeases(data || []); }, () => {}); return () => { live = false; };
  }, [client, demo, homeId, user?.id]);

  const data = useMemo(() => ({ incomes: rows, entries, sources: spending || {}, bills, utilities }), [rows, entries, spending, bills, utilities]);
  const balance = useMemo(() => monthBalance(data, month, today), [data, month, today]), history = useMemo(() => balanceHistory(data, month > now ? now : month, today), [data, month, now, today]), rents = useMemo(() => rentsToAdd(leases, rows, today), [leases, rows, today]);
  const euro = cents => money(cents / 100), monthName = (m, short) => date(`${m}-01`, short ? { month: 'short' } : { month: 'long', year: 'numeric' }), day = iso => date(iso, { day: 'numeric', month: 'short' }), full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const everyText = n => (n ? tr('income.every.' + n) : tr('income.once')), set = patch => setForm(f => ({ ...f, ...patch }));
  const go = k => { setMonth(m => addMonth(m, k)); setReal(null); setAll(false); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeIncome(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('income.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { setForm(null); onNotify(tr('income.saved', { name: row.name })); }
  }); };
  const submitReal = (event, line) => { event.preventDefault(); saving(async () => {
    const result = normalizeReal(real.amount);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    let row = { ...(line.entry || { id: `demo-${line.income.id}-${month}`, income_id: line.income.id, month: `${month}-01` }), amount_cents: result.value };
    if (!demo) {
      const { data: saved, error } = line.entry ? await client.from('home_income_entries').update({ amount_cents: result.value }).eq('id', line.entry.id).select('*').single() : await client.from('home_income_entries').insert({ income_id: line.income.id, month: `${month}-01`, amount_cents: result.value }).select('*').single();
      if (failed(error)) { loadEntries(); return; } row = saved;
    }
    setEntries(old => [...old.filter(e => e.id !== row.id), row]); setReal(null); onNotify(tr('income.realSaved', { name: line.income.name, amount: euro(row.amount_cents) }));
  }); };
  // Si torna all'importo previsto.
  const dropReal = line => saving(async () => {
    if (!demo && failed((await client.from('home_income_entries').delete().eq('id', line.entry.id)).error)) return;
    const before = entries; setEntries(old => old.filter(e => e.id !== line.entry.id)); setReal(null);
    await notifyDeleted({ client, demo, table: 'home_income_entries', id: line.entry.id, title: line.income.name, message: tr('income.realDropped', { name: line.income.name }), tr, onNotify, reload: loadEntries, restore: () => setEntries(before) });
  });
  const drop = income => remove(income, { title: income.name, question: tr('income.deleteConfirm', { name: income.name }), message: tr('income.deleted', { name: income.name }), confirmLabel: tr('income.delete') });
  const edit = income => setForm({ ...BLANK, ...income, amount: income.amount_cents / 100, ends_on: income.ends_on || '' });

  const incomeForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'income.editTitle' : 'income.add')}</h3>
    <div className="extra-row"><Field label={tr('income.name')}><input required maxLength={L.name} value={form.name} placeholder={tr('income.nameExample')} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('income.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{INCOME_KINDS.map(k => <option key={k} value={k}>{tr('income.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('income.amount')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr('income.who')}><input maxLength={L.who} value={form.who} onChange={e => set({ who: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('income.when')}><select value={form.every_months} onChange={e => set({ every_months: Number(e.target.value) })}>{INCOME_EVERY.map(n => <option key={n} value={n}>{everyText(n)}</option>)}</select></Field><Field label={tr(form.every_months ? 'income.starts' : 'income.day')}><input type="date" required min="2000-01-01" value={form.starts_on} onChange={e => set({ starts_on: e.target.value })} /></Field></div>
    {form.every_months > 0 && <Field label={tr('income.ends')}><input type="date" min={form.starts_on || '2000-01-01'} value={form.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field>}
    <Field label={tr('income.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    {form.id && <p className="muted">{tr('income.changeNote')}</p>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('income.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('income.cancel')}</button></div></form>;
  const stat = (label, value, note, tone) => <div className={`fuel-stat${tone ? ` ${tone}` : ''}`}><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const line = x => <li key={x.income.id}><span>{day(x.date)} · {x.income.name}{x.income.who ? ` (${x.income.who})` : ''} · <b>{euro(x.cents)}</b>{x.real && x.cents !== Number(x.income.amount_cents) ? ` · ${tr('income.expected', { amount: euro(x.income.amount_cents) })}` : ''}</span>
    {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('income.realNamed', { name: x.income.name, month: monthName(month) })} title={tr('income.real')} onClick={() => setReal({ id: x.income.id, amount: x.cents / 100 })}><Pencil size={15} /></button></span>}
    {real?.id === x.income.id && <form className="extra-form cards-form" onSubmit={e => submitReal(e, x)}><Field label={tr('income.realAmount', { month: monthName(month) })}><DecimalInput required min="0" max={L.maxCents / 100} value={real.amount} onChange={e => setReal({ ...real, amount: e.target.value })} /></Field><p className="muted">{tr('income.realHelp')}</p>
      <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('income.save')}</button>{x.entry && <button type="button" className="btn btn-soft" onClick={() => dropReal(x)}>{tr('income.realDrop')}</button>}<button type="button" className="btn btn-soft" onClick={() => setReal(null)}>{tr('income.cancel')}</button></div></form>}</li>;
  const height = value => ({ height: `${value > 0 && history.max ? Math.max(2, (value / history.max) * 100) : 0}%` });
  const ready = !loading && spending && yearTexts, has = rows.length > 0 || balance.in > 0;

  return <section className="panel extra-panel cards income" aria-labelledby="income-title"><h2 id="income-title"><Wallet size={19} aria-hidden="true" /> {tr('income.title')}</h2><p>{tr('income.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('income.migration')}</p></div>}
    {!missing && (!ready ? <p className="muted" role="status">{tr('general.loading')}</p> : <>
      {has && <><div className="income-month"><button type="button" className="icon-button" aria-label={tr('income.previous')} title={tr('income.previous')} onClick={() => go(-1)}><ChevronLeft size={18} /></button><h3 aria-live="polite">{monthName(month)}</h3><button type="button" className="icon-button" aria-label={tr('income.next')} title={tr('income.next')} disabled={month >= addMonth(now, L.ahead)} onClick={() => go(1)}><ChevronRight size={18} /></button>{month !== now && <button type="button" className="btn btn-soft" onClick={() => { setMonth(now); setReal(null); }}>{tr('income.thisMonth')}</button>}</div>
        <dl className="fuel-stats">{stat(tr('income.in'), euro(balance.in), balance.solar > 0 ? tr('income.solar', { amount: euro(balance.solar) }) : '')}{stat(tr('income.out'), euro(balance.out), balance.state === 'current' ? tr('income.outNote', { spent: euro(balance.spent), due: euro(balance.due) }) : balance.state === 'future' ? tr('income.outFuture') : '')}{stat(tr(balance.left < 0 ? 'income.short' : 'income.left'), euro(Math.abs(balance.left)), balance.in > 0 && balance.left > 0 ? tr('income.share', { percent: Math.round((balance.left / balance.in) * 100) }) : '', balance.left < 0 ? 'income-short' : 'income-left')}</dl>
        {balance.incomes.length ? <><h4>{tr('income.inTitle')}</h4><ul className="price-history">{balance.incomes.map(line)}</ul></> : <p className="muted">{tr('income.noneMonth')}</p>}
        {balance.areas.length > 0 && <><h4>{tr('income.outTitle')}</h4><ul className="price-history">{balance.areas.map(a => <li key={a.area}><span>{tr('year.area.' + a.area)}</span><b>{euro(a.cents)}</b></li>)}</ul></>}
        {balance.toPay.length > 0 && <><h4>{tr(balance.state === 'current' ? 'income.dueTitle' : 'income.dueFuture')}</h4><ul className="price-history">{(all ? balance.toPay : balance.toPay.slice(0, SHOWN)).map((x, i) => <li key={i}><span>{x.date ? `${day(x.date)} · ` : ''}{forecastLabel(x, tr)}{x.late ? <em className="income-late"> · {tr('income.late')}</em> : x.estimate ? ` · ${tr('income.estimate')}` : ''}</span><b>{euro(x.cents)}</b></li>)}</ul>{!all && balance.toPay.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('income.showAll', { count: balance.toPay.length })}</button>}</>}
        <p className="muted">{tr('income.countNote')}</p>
        {history.rows.some(r => r.in > 0) && <><h4><TrendingUp size={16} aria-hidden="true" /> {tr('income.history')}</h4>{history.average !== null && <p>{tr(history.average < 0 ? 'income.averageShort' : 'income.average', { amount: euro(Math.abs(history.average)), count: history.months })}</p>}
          <ul className="forecast-legend"><li><span className="forecast-swatch income-bar-in" aria-hidden="true" />{tr('income.in')}</li><li><span className="forecast-swatch income-bar-out" aria-hidden="true" />{tr('income.out')}</li></ul>
          <div className="income-chart" aria-hidden="true">{history.rows.map(r => <div key={r.month}><span className="income-plot"><span className="income-bar-in" style={height(r.in)} /><span className="income-bar-out" style={height(r.out)} /></span><small>{monthName(r.month, true)}</small></div>)}</div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={tr('income.history')}><table className="year-table"><thead><tr><th scope="col">{tr('income.month')}</th><th scope="col">{tr('income.in')}</th><th scope="col">{tr('income.out')}</th><th scope="col">{tr('income.leftShort')}</th></tr></thead><tbody>{history.rows.map(r => <tr key={r.month}><th scope="row">{monthName(r.month)}</th><td>{euro(r.in)}</td><td>{euro(r.out)}</td><td>{euro(r.left)}</td></tr>)}</tbody></table></div></>}</>}
      <h3>{tr('income.list')}</h3>
      {rows.length ? <ul className="price-history">{[...rows].sort((a, b) => b.amount_cents - a.amount_cents || a.name.localeCompare(b.name)).map(r => <li key={r.id}><span>{r.name}{r.who ? ` (${r.who})` : ''} · {euro(r.amount_cents)} · {everyText(r.every_months)}, {r.every_months ? tr('income.from', { date: full(r.starts_on) }) : full(r.starts_on)}{r.ends_on ? ` ${tr('income.to', { date: full(r.ends_on) })}` : ''}{r.notes ? ` · ${r.notes}` : ''}</span>
        {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('income.editNamed', { name: r.name })} title={tr('income.edit')} onClick={() => edit(r)}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('income.deleteNamed', { name: r.name })} title={tr('income.delete')} onClick={() => drop(r)}><Trash2 size={15} /></button></span>}{form?.id === r.id && incomeForm()}</li>)}</ul> : <p className="muted">{tr('income.none')}</p>}
      {homeId && <p className="muted">{tr('income.privacy')}</p>}
      {writable && rents.map(r => <p key={r.id} className="informative"><span>{tr('income.rentFound', { name: r.name, amount: money(r.amount) })}</span> <button type="button" className="btn btn-soft" onClick={() => setForm({ ...BLANK, name: r.name, kind: 'rent', amount: r.amount, starts_on: r.starts_on, ends_on: r.ends_on })}>{tr('income.rentAdd')}</button></p>)}
      {writable && (form && !form.id ? incomeForm() : <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm({ ...BLANK })}><Plus size={16} /> {tr('income.add')}</button>)}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.income.json).
export default withSection('income', IncomeSection);
