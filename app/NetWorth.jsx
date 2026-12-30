'use client';
// Conti e patrimonio (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v117), in «Risparmi e paghetta»: quanto c'è in
// tutto fra conti, risparmi e beni, tolti mutuo e debiti, mese per mese. I valori si scrivono a mano: nessun collegamento
// con la banca. I conti sono in lib/networth.mjs.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleOff, Info, Landmark, Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { loadSpending } from '../lib/spending-sources.mjs';
import { spendingEntries } from '../lib/year-report.mjs';
import { ACCOUNT_KINDS, WORTH_LIMITS as L, isStale, monthlyOuts, monthsCovered, netWorth, normalizeAccount, normalizeValue, worthChange, worthHistory } from '../lib/networth.mjs';
import { numberFormat } from '../lib/formats.mjs';

const BLANK = { id: null, name: '', kind: 'bank', who: '', notes: '', amount: '', red: false };
const NONE = Object.freeze({ mortgages: [], mortgageExtras: [], outs: [] });
const typed = cents => (cents === null || cents === undefined ? '' : Math.abs(Number(cents)) / 100);
const signed = entry => (entry.amount === '' ? '' : entry.red ? -Number(entry.amount) : entry.amount);
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function NetWorthSection({ client, demo, user, homeId, canWrite, bills = [], onNotify = () => {}, onNavigate = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_accounts' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest(), beginMoney = useLatestRequest(), today = todayRome(), ids = rows.map(r => r.id).sort().join();
  const [values, setValues] = useState([]), [found, setFound] = useState(NONE), [form, setForm] = useState(null), [all, setAll] = useState(null), [open, setOpen] = useState(null);
  const close = () => { setForm(null); setAll(null); };
  useEffect(() => { setValues([]); setFound(NONE); setForm(null); setAll(null); setOpen(null); }, [homeId, user?.id]);
  const loadValues = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_account_values').select('*', count ? { count: 'exact' } : undefined).in('account_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setValues(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadValues(); }, [loadValues]);
  // Mutui e uscite degli ultimi sei mesi finiti: servono per i debiti e per dire quanti mesi coprono i soldi disponibili.
  const paidKey = bills.filter(b => b.paid_at).length;
  useEffect(() => {
    const fresh = beginMoney(); if (demo || !client || !user?.id) return;
    const last = addDaysISO(`${todayRome().slice(0, 7)}-01`, -1), first = `${addDaysISO(`${last.slice(0, 7)}-01`, -150).slice(0, 7)}-01`, scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    loadSpending(client, { scope, homeId, from: first, to: last }).then(({ sources }) => {
      if (fresh()) setFound({ mortgages: sources.mortgages || [], mortgageExtras: sources.mortgageExtras || [], outs: monthlyOuts(spendingEntries({ ...sources, bills }, { from: first, to: last }), first, last) });
    }, () => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- le bollette contano solo quando ne cambia una pagata
  }, [client, demo, homeId, user?.id, paidKey, beginMoney]);

  const data = useMemo(() => ({ accounts: rows, values, mortgages: found.mortgages, mortgageExtras: found.mortgageExtras }), [rows, values, found]);
  const now = useMemo(() => netWorth(data, today), [data, today]), history = useMemo(() => worthHistory(data, today), [data, today]), month = useMemo(() => worthChange(data, today, 1), [data, today]), covered = monthsCovered(now.liquid, found.outs);
  const euro = cents => money(Number(cents) / 100), more = cents => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${euro(Math.abs(cents))}`, day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' }), monthName = m => date(`${m}-01`, { month: 'long', year: 'numeric' }), number = n => numberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const top = Math.max(1, ...history.map(m => Math.abs(m.net))), closed = rows.filter(a => a.closed_on), stale = now.rows.filter(r => isStale(r, today));

  // Un valore per giorno: se oggi c'è già si corregge quello.
  async function writeValue(accountId, value) {
    const same = values.find(v => v.account_id === accountId && v.on_date === value.on_date);
    if (demo) { const row = { ...(same || { id: newId(), account_id: accountId }), ...value }; setValues(old => [...old.filter(v => v.id !== row.id), row]); return true; }
    const { data: row, error } = same ? await client.from('home_account_values').update({ value_cents: value.value_cents }).eq('id', same.id).select('*').single() : await client.from('home_account_values').insert({ ...value, account_id: accountId }).select('*').single();
    if (failed(error)) return false; setValues(old => [...old.filter(v => v.id !== row.id), row]); return true;
  }
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeAccount(form), amount = form.amount === '' ? null : normalizeValue(signed(form), today, { today, kind: form.kind });
    if (result.error || amount?.error) { onNotify(tr(result.error || amount.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('worth.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (!row) return;
    if (amount && !(await writeValue(row.id, amount.value))) return;
    setForm(null); onNotify(tr('worth.saved', { name: row.name }));
  }); };
  const submitAll = event => { event.preventDefault(); saving(async () => {
    const list = now.rows.map(({ account: a }) => ({ a, entry: all.entries[a.id] })).filter(x => x.entry && x.entry.amount !== '').map(x => ({ ...x, result: normalizeValue(signed(x.entry), all.date, { today, kind: x.a.kind }) })), wrong = list.find(x => x.result.error);
    if (!list.length || wrong) { onNotify(tr(wrong ? wrong.result.error : 'worth.error.amount'), { error: true }); return; }
    for (const x of list) if (!(await writeValue(x.a.id, x.result.value))) return;
    setAll(null); onNotify(tr('worth.updated', { count: list.length }));
  }); };
  const drop = a => remove(a, { title: a.name, question: tr('worth.deleteConfirm', { name: a.name }), message: tr('worth.deleted', { name: a.name }), confirmLabel: tr('worth.delete') });
  const dropValue = v => saving(async () => {
    if (!demo && failed((await client.from('home_account_values').delete().eq('id', v.id)).error)) return;
    const before = values, title = day(v.on_date); setValues(old => old.filter(x => x.id !== v.id));
    await notifyDeleted({ client, demo, table: 'home_account_values', id: v.id, title, message: tr('worth.deleted', { name: title }), tr, onNotify, reload: loadValues, restore: () => setValues(before) });
  });
  const end = (a, on) => saving(async () => { if (await save(a.id, { closed_on: on })) onNotify(tr(on ? 'worth.closedDone' : 'worth.reopened', { name: a.name }), { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: a.name }), run: () => saving(() => save(a.id, { closed_on: a.closed_on || null })) } }); });

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('worth.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('worth.cancel')}</button></div>;
  const amountLabel = kind => tr(kind === 'debt' ? 'worth.owed' : ['property', 'vehicle', 'other'].includes(kind) ? 'worth.value' : 'worth.amount');
  const red = (checked, onChange, name) => <label className="extra-toggle"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /> {name ? tr('worth.redNamed', { name }) : tr('worth.red')}</label>;
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const accountForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'worth.editTitle' : 'worth.add')}</h3>
    <div className="extra-row"><Field label={tr('worth.name')}><input required maxLength={L.name} value={form.name} placeholder={tr('worth.nameExample')} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('worth.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value, red: false })}>{ACCOUNT_KINDS.map(k => <option key={k} value={k}>{tr('worth.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={amountLabel(form.kind)}><DecimalInput required={!form.id} min="0" max={L.maxCents / 100} value={form.amount} onChange={e => set({ amount: e.target.value })} /></Field><Field label={tr('worth.who')}><input maxLength={L.who} value={form.who} onChange={e => set({ who: e.target.value })} /></Field></div>
    {form.kind === 'bank' && red(form.red, value => set({ red: value }))}
    <Field label={tr('worth.notes')}><input maxLength={L.notes} value={form.notes} placeholder={tr('worth.notesExample')} onChange={e => set({ notes: e.target.value })} /></Field>{buttons}</form>;
  const row = ({ account: a, value }) => { const past = values.filter(v => v.account_id === a.id).sort((x, y) => y.on_date.localeCompare(x.on_date)), shown = open === a.id;
    return <li key={a.id}><span><span><b>{a.name}</b> · {value ? <b>{a.kind === 'debt' ? '−' : ''}{euro(value.value_cents)}</b> : tr('worth.noValue')}</span><small>{[tr('worth.kind.' + a.kind) === a.name ? '' : tr('worth.kind.' + a.kind), a.who, value && tr('worth.asOf', { date: day(value.on_date) }), a.closed_on && tr('worth.closedOn', { date: day(a.closed_on) })].filter(Boolean).join(' · ')}</small>{a.notes && <small>{a.notes}</small>}{!a.closed_on && value && isStale({ account: a, value }, today) && <small className="size-old">{tr('worth.stale')}</small>}
      {past.length > 1 && <button type="button" className="text-link worth-past" aria-expanded={shown} aria-label={tr('worth.pastNamed', { name: a.name })} onClick={() => setOpen(shown ? null : a.id)}>{tr('worth.past')}</button>}</span>
      {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('worth.editNamed', { name: a.name })} title={tr('worth.edit')} onClick={() => { close(); setForm({ ...BLANK, ...a, amount: value ? typed(value.value_cents) : '', red: Number(value?.value_cents) < 0 }); }}><Pencil size={15} /></button>
        <button type="button" className="icon-button" disabled={working} aria-label={tr(a.closed_on ? 'worth.reopenNamed' : 'worth.closeNamed', { name: a.name })} title={tr(a.closed_on ? 'worth.reopen' : 'worth.close')} onClick={() => end(a, a.closed_on ? null : today)}>{a.closed_on ? <RotateCcw size={15} /> : <CircleOff size={15} />}</button>
        <button type="button" className="icon-button danger" aria-label={tr('worth.deleteNamed', { name: a.name })} title={tr('worth.delete')} onClick={() => drop(a)}><Trash2 size={15} /></button></span>}
      {shown && <ul className="worth-values">{past.map(v => <li key={v.id}><span>{day(v.on_date)}: {euro(v.value_cents)}</span>{writable && <button type="button" className="icon-button danger" aria-label={tr('worth.deleteValue', { name: a.name, date: day(v.on_date) })} title={tr('worth.delete')} onClick={() => dropValue(v)}><Trash2 size={14} /></button>}</li>)}</ul>}{form?.id === a.id && accountForm()}</li>; };
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const have = now.rows.filter(r => r.account.kind !== 'debt'), owe = now.rows.filter(r => r.account.kind === 'debt');

  return <section className="panel extra-panel cards worth" aria-labelledby="worth-title"><h2 id="worth-title"><Landmark size={19} aria-hidden="true" /> {tr('worth.title')}</h2><p>{tr('worth.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('worth.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {homeId && <p className="muted">{tr('worth.shared')}</p>}
      {now.known && <><dl className="fuel-stats">{stat(tr('worth.net'), euro(now.net), month && month.cents !== 0 ? tr('worth.since', { change: more(month.cents), date: day(month.since) }) : '')}
          {stat(tr('worth.liquid'), euro(now.liquid), covered ? tr('worth.covered', { time: number(covered.months), average: euro(covered.average) }) : tr('worth.liquidNote'))}
          {now.debts > 0 && stat(tr('worth.debts'), euro(now.debts), tr('worth.debtsNote', { amount: euro(now.assets) }))}</dl>
        {history.length > 1 && <><h3>{tr('worth.months')}</h3><ol className="year-chart worth-chart" style={{ gridTemplateColumns: `repeat(${history.length},minmax(0,1fr))` }}>{history.map(m => <li key={m.month} className={m.net < 0 ? 'minus' : m.month === today.slice(0, 7) ? 'top' : ''}><span className="year-chart-plot" aria-hidden="true"><span style={{ height: `${Math.max(2, Math.abs(m.net) / top * 100)}%` }} /></span>
            <span className="year-chart-label" aria-hidden="true"><span className="year-wide">{date(`${m.month}-01`, { month: 'short' })}</span><span className="year-narrow">{date(`${m.month}-01`, { month: 'narrow' })}</span></span><span className="year-sr">{tr('worth.monthAria', { month: monthName(m.month), amount: euro(m.net) })}</span></li>)}</ol>
          <details className="year-details"><summary>{tr('worth.table')}</summary><table className="year-table"><tbody>{[...history].reverse().map(m => <tr key={m.month}><th scope="row">{monthName(m.month)}</th><td>{euro(m.net)}</td></tr>)}</tbody></table></details></>}</>}
      {stale.length > 0 && now.known && writable && !all && <p className="garden-warning">{tr('worth.staleAll', { count: stale.length })}</p>}
      {writable && (all ? <form className="extra-form cards-form" onSubmit={submitAll}><h3>{tr('worth.updateAll')}</h3><p className="muted">{tr('worth.updateHelp')}</p><Field label={tr('worth.date')}><input type="date" required max={today} value={all.date} onChange={e => setAll({ ...all, date: e.target.value })} /></Field>
          {now.rows.map(({ account: a }) => { const entry = all.entries[a.id], change = patch => setAll(x => ({ ...x, entries: { ...x.entries, [a.id]: { ...x.entries[a.id], ...patch } } })); return <div key={a.id}><Field label={`${a.name}${a.kind === 'debt' ? ` (${tr('worth.owed')})` : ''}`}><DecimalInput min="0" max={L.maxCents / 100} value={entry.amount} onChange={e => change({ amount: e.target.value })} /></Field>{a.kind === 'bank' && red(entry.red, value => change({ red: value }), a.name)}</div>; })}{buttons}</form>
        : form && !form.id ? accountForm() : <div className="extra-buttons cards-actions">{now.rows.length > 0 && <button type="button" className="btn btn-primary" onClick={() => { close(); setAll({ date: today, entries: Object.fromEntries(now.rows.map(({ account: a, value }) => [a.id, { amount: value ? typed(value.value_cents) : '', red: Number(value?.value_cents) < 0 }])) }); }}><RefreshCw size={16} /> {tr('worth.updateAll')}</button>}<button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => { close(); setForm({ ...BLANK }); }}><Plus size={16} /> {tr('worth.add')}</button></div>)}
      {have.length > 0 ? <><h3>{tr('worth.have')}</h3><ul className="price-history">{have.map(row)}</ul></> : <p className="muted">{tr('worth.none')}</p>}
      {(owe.length > 0 || now.loans.length > 0) && <><h3>{tr('worth.owe')}</h3><ul className="price-history">{owe.map(row)}{now.loans.map(({ loan, left }) => <li key={loan.id}><span><span><b>{loan.name}</b> · <b>−{euro(left)}</b></span><small>{tr('worth.fromLoans', { page: tr('nav.installments') })}</small></span><span className="extra-buttons"><button type="button" className="btn btn-soft" aria-label={tr('worth.openLoan', { name: loan.name })} onClick={() => onNavigate('installments')}>{tr('worth.open')}</button></span></li>)}</ul></>}
      {closed.length > 0 && <details className="cards-closed"><summary>{tr('worth.closed', { count: closed.length })}</summary><ul className="price-history">{closed.map(a => row({ account: a, value: values.filter(v => v.account_id === a.id).sort((x, y) => y.on_date.localeCompare(x.on_date))[0] || null }))}</ul></details>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.worth.json).
export default withSection('worth', NetWorthSection);
