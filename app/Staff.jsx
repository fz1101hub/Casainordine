'use client';
// Colf, babysitter e badanti (scelta dell'utente del 24 dicembre 2026): chi lavora per la famiglia, le ore,
// gli stipendi e i contributi INPS versati; per ogni trimestre la scadenza (entro il 10 del mese dopo) e
// lo stato, e il riepilogo dell'anno da portare al CAF. L'app non calcola i contributi: si segnano quelli
// pagati. Gli avvisi li manda il lavoro giornaliero (lib/staff-alerts.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HandCoins, UserRound, Clock, Wallet, Landmark, Pencil, Trash2, Info } from 'lucide-react';
import { useLanguage, useSection, LoadProblem } from './LanguageProvider';
import { showForm } from './form-focus';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import DecimalInput from './DecimalInput';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { STAFF_ROLES, PAY_TYPES, STAFF_LIMITS, quarterOf, quarterKey, quarterSummary, yearSummary, nextInps, normalizeWorker, normalizeEntry } from '../lib/staff.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const blankWorker = () => ({ id: null, name: '', role: 'cleaner', pay_type: 'hourly', pay: '', weekly_hours: '', started_on: '', ended_on: '', inps_code: '', remind: true, notes: '' });
const pad = n => String(n).padStart(2, '0');

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function StaffSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, locale, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const [workers, setWorkers] = useState([]), [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const today = todayRome(), thisYear = Number(today.slice(0, 4));
  const [form, setForm] = useState(blankWorker()), [entry, setEntry] = useState(null), [year, setYear] = useState(thisYear);
  const writable = demo || canWrite;
  const day = iso => (iso ? date(iso, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const money = cents => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format((Number(cents) || 0) / 100);
  const number = value => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(value) || 0);
  const monthName = (y, m) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)));
  const periodLabel = period => (/^\d{4}-13$/.test(period) ? tr('staff.thirteenth', { year: period.slice(0, 4) })
    : /^\d{4}-Q\d$/.test(period) ? tr('staff.quarterLabel', { quarter: period.slice(-1), year: period.slice(0, 4) })
    : /^\d{4}-\d{2}$/.test(period || '') ? monthName(Number(period.slice(0, 4)), Number(period.slice(5))) : '');

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    const list = await scope(client.from('home_workers').select('*')).order('name').order('id').limit(STAFF_LIMITS.workers + 5);
    if (!fresh()) return;
    if (list.error) {
      setLoading(false);
      if (MISSING_TABLE.has(list.error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(list.error, trNow), { error: true }); }
      return;
    }
    const from = `${Number(todayRome().slice(0, 4)) - 1}-01-01`;
    const rows = await selectIn((part, count) => client.from('home_worker_entries').select('*', count ? { count: 'exact' } : undefined).in('worker_id', part)
      .gte('on_date', from).order('on_date', { ascending: false }).order('id'), (list.data || []).map(w => w.id));
    if (!fresh()) return;
    setLoading(false);
    if (rows.error) { notifyNow(friendlyError(rows.error, trNow), { error: true }); return; }
    setMissing(false); setWorkers(list.data || []); setEntries(rows.data || []);
  }, [client, demo, homeId, user?.id, beginLoad, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setWorkers([]); setEntries([]); setForm(blankWorker()); setEntry(null); load(); }, [load]);

  const entriesBy = useMemo(() => { const m = new Map(); for (const e of entries) { if (!m.has(e.worker_id)) m.set(e.worker_id, []); m.get(e.worker_id).push(e); } return m; }, [entries]);
  const payText = w => (w.pay_cents ? tr(w.pay_type === 'monthly' ? 'staff.perMonth' : 'staff.perHour', { amount: money(w.pay_cents) }) : '');

  async function saveWorker(event) {
    event.preventDefault();
    if (!writable) return;
    const result = normalizeWorker(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && workers.length >= STAFF_LIMITS.workers) { onNotify(tr('staff.error.limit'), { error: true }); return; }
    setWorking(true);
    try {
      if (form.id) {
        if (!demo) {
          const { error } = await client.from('home_workers').update(result.value).eq('id', form.id);
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        }
        setWorkers(list => list.map(w => (w.id === form.id ? { ...w, ...result.value } : w)));
        onNotify(tr('staff.updated', { name: result.value.name }));
      } else {
        let row;
        if (demo) row = { ...result.value, id: uid(), home_id: homeId || null };
        else {
          const { data, error } = await client.from('home_workers').insert({ ...result.value, user_id: user.id, home_id: homeId || null }).select('*').single();
          if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
          row = data;
        }
        setWorkers(list => [...list, row].sort((a, b) => a.name.localeCompare(b.name, locale)));
        onNotify(tr('staff.saved', { name: row.name }));
      }
      setForm(blankWorker());
    } finally { setWorking(false); }
  }

  async function removeWorker(worker) {
    if (!writable || !(await askConfirm(tr('staff.deleteConfirm', { name: worker.name }), { danger: true, confirmLabel: tr('staff.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_workers').delete().eq('id', worker.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    const mine = entries.filter(e => e.worker_id === worker.id);
    setWorkers(list => list.filter(w => w.id !== worker.id));
    setEntries(list => list.filter(e => e.worker_id !== worker.id));
    if (form.id === worker.id) setForm(blankWorker());
    await notifyDeleted({ client, demo, table: 'home_workers', id: worker.id, title: worker.name, message: tr('staff.deleted', { name: worker.name }), tr, onNotify, reload: load,
      restore: () => { setWorkers(list => [...list, worker].sort((a, b) => a.name.localeCompare(b.name, locale))); setEntries(list => [...mine, ...list]); } });
  }

  function openEntry(worker, kind) {
    const { year: y, quarter } = quarterOf(today);
    const due = nextInps(worker, entriesBy.get(worker.id) || [], today);
    const prevQuarter = quarter === 1 ? quarterKey(y - 1, 4) : quarterKey(y, quarter - 1);
    setEntry({ workerId: worker.id, kind, on_date: today, hours: '', amount: '', notes: '',
      period: kind === 'pay' ? `${y}-${pad(Number(today.slice(5, 7)))}` : kind === 'inps' ? (due ? quarterKey(due.year, due.quarter) : prevQuarter) : '' });
  }

  async function saveEntry(event) {
    event.preventDefault();
    const worker = workers.find(w => w.id === entry?.workerId);
    if (!writable || !worker) return;
    const result = normalizeEntry(entry);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    setWorking(true);
    try {
      let row;
      if (demo) row = { ...result.value, id: uid(), worker_id: worker.id };
      else {
        const { data, error } = await client.from('home_worker_entries').insert({ ...result.value, worker_id: worker.id, created_by: user.id }).select('*').single();
        if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
        row = data;
      }
      setEntries(list => [row, ...list]);
      setEntry(null);
      onNotify(row.kind === 'hours' ? tr('staff.hoursSaved', { name: worker.name, hours: number(row.hours), date: day(row.on_date) })
        : tr(row.kind === 'pay' ? 'staff.paySaved' : 'staff.inpsSaved', { name: worker.name, amount: money(row.amount_cents), period: periodLabel(row.period) }));
    } finally { setWorking(false); }
  }

  async function removeEntry(row, worker) {
    if (!writable || !(await askConfirm(tr('staff.deleteEntryConfirm', { what: entryTitle(row), name: worker.name }), { danger: true, confirmLabel: tr('staff.delete') }))) return;
    if (!demo) {
      const { error } = await client.from('home_worker_entries').delete().eq('id', row.id);
      if (error) { onNotify(friendlyError(error, tr), { error: true }); return; }
    }
    setEntries(list => list.filter(e => e.id !== row.id));
    await notifyDeleted({ client, demo, table: 'home_worker_entries', id: row.id, title: entryTitle(row), message: tr('staff.entryDeleted'), tr, onNotify, reload: load,
      restore: () => { setEntries(list => [row, ...list]); } });
  }

  const entryTitle = row => (row.kind === 'hours' ? tr('staff.entryHours', { hours: number(row.hours), date: day(row.on_date) })
    : tr(row.kind === 'pay' ? 'staff.entryPay' : 'staff.entryInps', { amount: money(row.amount_cents), period: periodLabel(row.period), date: day(row.on_date) }));
  const statusText = s => tr(`staff.status.${s.status}`, { date: day(s.deadline), paid: day(s.paidOn) });

  // Mesi e trimestri da scegliere: quest'anno e l'anno scorso.
  const monthChoices = useMemo(() => [thisYear, thisYear - 1].flatMap(y => [...Array.from({ length: 12 }, (_, i) => `${y}-${pad(12 - i)}`).filter(p => p <= today.slice(0, 7)), `${y}-13`]), [thisYear, today]);
  const quarterChoices = useMemo(() => [thisYear, thisYear - 1].flatMap(y => [4, 3, 2, 1].map(q => quarterKey(y, q))), [thisYear]);

  return <div className="extra-main staff">
    <div className="page-heading"><div><div className="eyebrow">{tr('staff.eyebrow')}</div><h1>{tr('nav.staff')}</h1><p>{tr('staff.help')}</p></div></div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('staff.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('staff.demo')}</p></div>}
    {!demo && !missing && !canWrite && <div className="informative"><Info size={17} /><p>{tr('staff.readOnly')}</p></div>}
    {!missing && <div className="extra-layout">
      <section className="panel extra-panel">
        <h2><UserRound size={19} /> {tr('staff.list')}</h2>
        {loading ? <p className="muted">{tr('general.loading')}</p> : !workers.length ? <p className="muted">{tr('staff.empty')}</p> : workers.map(worker => {
          const mine = entriesBy.get(worker.id) || [];
          const due = nextInps(worker, mine, today);
          const monthHours = mine.filter(e => e.kind === 'hours' && e.on_date.startsWith(today.slice(0, 7))).reduce((t, e) => t + Number(e.hours), 0);
          return <div className="staff-card" key={worker.id}>
            <div className="extra-item">
              <div><b>{worker.name} <span className="extra-pill">{tr('staff.role.' + worker.role)}</span></b>
                <small>{[payText(worker), worker.weekly_hours ? tr('staff.weekly', { hours: number(worker.weekly_hours) }) : '', worker.started_on ? tr('staff.since', { date: day(worker.started_on) }) : ''].filter(Boolean).join(' · ')}</small>
                {worker.ended_on && <small>{tr('staff.endedOn', { date: day(worker.ended_on) })}</small>}
                {worker.inps_code && <small>{tr('staff.inpsCodeShown', { code: worker.inps_code })}</small>}
                <small>{tr('staff.monthHours', { hours: number(monthHours), month: monthName(thisYear, Number(today.slice(5, 7))) })}</small>
                {due && <small className={`staff-due staff-${due.status}`}>{tr('staff.nextInps', { quarter: due.quarter, year: due.year })}: {statusText(due)}</small>}
                {!worker.remind && <small>{tr('staff.noReminder')}</small>}
              </div>
              {writable && <div className="extra-buttons">
                <button className="icon-button" aria-label={tr('staff.editAria', { name: worker.name })} title={tr('staff.edit')} onClick={() => { setForm({ ...blankWorker(), ...worker, pay: worker.pay_cents ? (worker.pay_cents / 100).toFixed(2) : '', weekly_hours: worker.weekly_hours ?? '', started_on: worker.started_on || '', ended_on: worker.ended_on || '' }); showForm('staff-form'); }}><Pencil size={16} /></button>
                <button className="icon-button danger" aria-label={tr('staff.deleteAria', { name: worker.name })} title={tr('staff.delete')} onClick={() => removeWorker(worker)}><Trash2 size={16} /></button>
              </div>}
            </div>
            {writable && <div className="extra-buttons staff-actions">
              <button className="btn btn-soft" aria-label={tr('staff.addHoursAria', { name: worker.name })} onClick={() => openEntry(worker, 'hours')}><Clock size={15} /> {tr('staff.addHours')}</button>
              <button className="btn btn-soft" aria-label={tr('staff.addPayAria', { name: worker.name })} onClick={() => openEntry(worker, 'pay')}><Wallet size={15} /> {tr('staff.addPay')}</button>
              <button className="btn btn-soft" aria-label={tr('staff.addInpsAria', { name: worker.name })} onClick={() => openEntry(worker, 'inps')}><Landmark size={15} /> {tr('staff.addInps')}</button>
            </div>}
            {entry?.workerId === worker.id && <form className="extra-form staff-entry" onSubmit={saveEntry}>
              <h3>{tr(`staff.entryForm.${entry.kind}`, { name: worker.name })}</h3>
              {entry.kind === 'pay' && <Field label={tr('staff.month')}><select value={entry.period} onChange={e => setEntry(x => ({ ...x, period: e.target.value }))}>
                {monthChoices.map(p => <option key={p} value={p}>{periodLabel(p)}</option>)}</select></Field>}
              {entry.kind === 'inps' && <Field label={tr('staff.quarter')}><select value={entry.period} onChange={e => setEntry(x => ({ ...x, period: e.target.value }))}>
                {quarterChoices.map(p => <option key={p} value={p}>{periodLabel(p)}</option>)}</select></Field>}
              <div className="extra-row">
                <Field label={tr(entry.kind === 'hours' ? 'staff.workDate' : 'staff.paidOn')}><input type="date" required max={today} value={entry.on_date} onChange={e => setEntry(x => ({ ...x, on_date: e.target.value }))} /></Field>
                {entry.kind === 'hours' ? <Field label={tr('staff.hours')}><DecimalInput required decimals={2} min="0.25" max={STAFF_LIMITS.maxDayHours} value={entry.hours} onChange={e => setEntry(x => ({ ...x, hours: e.target.value }))} /></Field>
                  : <Field label={tr('staff.amount')}><DecimalInput required decimals={2} min="0.01" max={STAFF_LIMITS.maxCents / 100} value={entry.amount} onChange={e => setEntry(x => ({ ...x, amount: e.target.value }))} /></Field>}
              </div>
              {entry.kind === 'inps' && <small className="muted">{tr('staff.inpsHelp')}</small>}
              <Field label={tr('staff.entryNotes')}><input maxLength={STAFF_LIMITS.entryNotes} value={entry.notes} onChange={e => setEntry(x => ({ ...x, notes: e.target.value }))} /></Field>
              <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('staff.saveEntry')}</button>
                <button type="button" className="btn btn-soft" onClick={() => setEntry(null)}>{tr('staff.cancel')}</button></div>
            </form>}
            {mine.length > 0 && <details className="staff-recent"><summary>{tr('staff.recent', { count: Math.min(mine.length, 8) })}</summary>
              <ul>{mine.slice(0, 8).map(row => <li key={row.id}><span>{entryTitle(row)}{row.notes ? ` · ${row.notes}` : ''}</span>
                {writable && <button className="icon-button danger" aria-label={tr('staff.deleteEntryAria', { what: entryTitle(row) })} title={tr('staff.delete')} onClick={() => removeEntry(row, worker)}><Trash2 size={15} /></button>}</li>)}</ul>
            </details>}
          </div>;
        })}
      </section>

      <section className="panel extra-panel">
        <h2><HandCoins size={19} /> {tr(form.id ? 'staff.editTitle' : 'staff.add')}</h2>
        {!writable ? <p className="muted">{tr('staff.readOnlyForm')}</p> : <form id="staff-form" className="extra-form" onSubmit={saveWorker}>
          <div className="extra-row">
            <Field label={tr('staff.name')}><input required minLength={2} maxLength={STAFF_LIMITS.name} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
            <Field label={tr('staff.roleLabel')}><select value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>{STAFF_ROLES.map(r => <option key={r} value={r}>{tr('staff.role.' + r)}</option>)}</select></Field>
          </div>
          <div className="extra-row">
            <Field label={tr('staff.payTypeLabel')}><select value={form.pay_type} onChange={e => setForm(f => ({ ...f, pay_type: e.target.value }))}>{PAY_TYPES.map(p => <option key={p} value={p}>{tr('staff.payType.' + p)}</option>)}</select></Field>
            <Field label={tr(form.pay_type === 'monthly' ? 'staff.payMonthly' : 'staff.payHourly')}><DecimalInput decimals={2} min="0.01" max={STAFF_LIMITS.maxCents / 100} value={form.pay} onChange={e => setForm(f => ({ ...f, pay: e.target.value }))} /></Field>
          </div>
          <div className="extra-row">
            <Field label={tr('staff.weeklyHours')}><DecimalInput decimals={2} min="0.25" max={STAFF_LIMITS.maxWeekly} value={form.weekly_hours} onChange={e => setForm(f => ({ ...f, weekly_hours: e.target.value }))} /></Field>
            <Field label={tr('staff.inpsCode')}><input maxLength={STAFF_LIMITS.code} value={form.inps_code} onChange={e => setForm(f => ({ ...f, inps_code: e.target.value }))} /></Field>
          </div>
          <div className="extra-row">
            <Field label={tr('staff.startedOn')}><input type="date" value={form.started_on} onChange={e => setForm(f => ({ ...f, started_on: e.target.value }))} /></Field>
            <Field label={tr('staff.endedOnLabel')}><input type="date" value={form.ended_on} onChange={e => setForm(f => ({ ...f, ended_on: e.target.value }))} /></Field>
          </div>
          <Field label={tr('staff.notes')}><textarea rows={2} maxLength={STAFF_LIMITS.notes} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></Field>
          <label className="extra-toggle"><input type="checkbox" checked={form.remind !== false} onChange={e => setForm(f => ({ ...f, remind: e.target.checked }))} />{tr('staff.remind')}</label>
          <small className="muted">{tr('staff.privacy')}</small>
          <div className="extra-buttons">
            <button className="btn btn-primary" disabled={working}>{tr(form.id ? 'staff.saveChanges' : 'staff.save')}</button>
            {form.id && <button type="button" className="btn btn-soft" onClick={() => setForm(blankWorker())}>{tr('staff.cancel')}</button>}
          </div>
        </form>}
      </section>

      {workers.length > 0 && <section className="panel extra-panel staff-summary">
        <div className="staff-summary-head"><h2><Landmark size={19} /> {tr('staff.summary', { year })}</h2>
          <Field label={tr('staff.year')}><select value={String(year)} onChange={e => setYear(Number(e.target.value))}>{[thisYear, thisYear - 1].map(y => <option key={y} value={y}>{y}</option>)}</select></Field></div>
        {workers.map(worker => {
          const mine = entriesBy.get(worker.id) || [];
          const total = yearSummary(worker, mine, year);
          return <div key={worker.id} className="staff-year">
            <h3>{worker.name}</h3>
            <table className="staff-table"><caption className="sr-only">{tr('staff.tableCaption', { name: worker.name, year })}</caption>
              <thead><tr><th scope="col">{tr('staff.col.quarter')}</th><th scope="col">{tr('staff.col.hours')}</th><th scope="col">{tr('staff.col.pay')}</th><th scope="col">{tr('staff.col.inps')}</th></tr></thead>
              <tbody>{[1, 2, 3, 4].map(q => { const s = quarterSummary(worker, mine, year, q, today); return <tr key={q}>
                <th scope="row">{tr('staff.quarterShort', { quarter: q })}</th><td>{number(s.hours)}</td><td>{money(s.payCents)}</td>
                <td>{s.inpsCents ? money(s.inpsCents) + ' · ' : ''}<span className={`staff-due staff-${s.status}`}>{statusText(s)}</span></td></tr>; })}</tbody>
              <tfoot><tr><th scope="row">{tr('staff.col.total')}</th><td>{number(total.hours)}</td><td>{money(total.payCents)}{total.thirteenthCents ? ` (${tr('staff.withThirteenth', { amount: money(total.thirteenthCents) })})` : ''}</td><td>{money(total.inpsCents)}</td></tr></tfoot>
            </table>
            {total.inpsPaidInYearCents !== total.inpsCents && <small className="muted">{tr('staff.paidInYear', { amount: money(total.inpsPaidInYearCents), year })}</small>}
          </div>;
        })}
        <p className="muted">{tr('staff.taxNote')}</p>
      </section>}
    </div>}
  </div>;
}

// I testi della sezione arrivano quando la si apre (lib/i18n-dicts/<lingua>.staff.json).
export default function Staff(props) {
  const { t } = useLanguage();
  const ready = useSection('staff');
  return ready ? <StaffSection {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
