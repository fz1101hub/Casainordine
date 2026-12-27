'use client';
// Turni di lavoro e chi va a prendere i figli (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v113), dentro
// «Scuola e attività dei figli»: la settimana di lavoro di ognuno e i momenti in cui chi doveva accompagnare o prendere un
// figlio è al lavoro, con chi è libero. I conti sono in lib/shifts.mjs; la settimana e i figli li passa app/School.jsx.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseBusiness, Check, ChevronLeft, ChevronRight, Info, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { friendlyError } from '../lib/friendly-error.mjs';
import { addDaysISO, todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { mondayOf } from '../lib/school.mjs';
import { MARGINS, SHIFT_LIMITS as L, isWeekly, normalizeDays, normalizeShift, shiftConflicts, shiftWeek, slotParts } from '../lib/shifts.mjs';

const FREE = { from: '', to: '' }, WEEKS = [1, 2, 3, 4];
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function ShiftsPanel({ client, demo, user, homeId, canWrite, week, onWeek, sources, onRide, onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_shifts' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [days, setDays] = useState([]), [form, setForm] = useState(null), [change, setChange] = useState(null);
  const today = todayRome(), ids = rows.map(r => r.id).sort().join();
  useEffect(() => { setDays([]); setForm(null); setChange(null); }, [homeId, user?.id]);
  const loadDays = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_shift_days').select('*', count ? { count: 'exact' } : undefined).in('shift_id', part).gte('on_date', addDaysISO(week, -1)).lte('on_date', addDaysISO(week, 6)).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setDays(data || []);
  }, [client, demo, ids, week, begin, notifyNow, trNow]);
  useEffect(() => { loadDays(); }, [loadDays]);

  const table = useMemo(() => shiftWeek(rows, days, week), [rows, days, week]);
  const problems = useMemo(() => shiftConflicts({ students: sources.students, studentSlots: sources.slots, studentRides: sources.rides, studentEvents: sources.events, shifts: rows, shiftDays: days }, week < today ? today : week, addDaysISO(week, 6)), [sources, rows, days, week, today]);
  const short = iso => date(iso, { weekday: 'short', day: 'numeric' }), day = iso => date(iso, { weekday: 'long', day: 'numeric', month: 'short' }), full = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const shiftText = on => (on.from ? `${on.from}–${on.to}` : tr('shifts.free')), set = patch => setForm(f => ({ ...f, ...patch }));
  const resize = count => setForm(f => ({ ...f, slots: Array.from({ length: count }, (_, i) => f.slots[i] || f.slots[i - 7] || FREE) }));
  const slot = (i, patch) => setForm(f => ({ ...f, slots: f.slots.map((s, n) => (n === i ? { ...s, ...patch } : s)) }));
  const open = shift => { setChange(null); setForm(shift ? { ...shift, ends_on: shift.ends_on || '', weekly: isWeekly(shift), slots: shift.slots.map(slotParts) } : { id: null, who: '', label: '', weekly: true, starts_on: mondayOf(today), ends_on: '', margin_minutes: 30, slots: Array.from({ length: 7 }, () => FREE) }); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeShift({ ...form, starts_on: form.weekly && form.starts_on ? mondayOf(form.starts_on) : form.starts_on });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.people) { onNotify(tr('shifts.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('shifts.saved', { name: result.value.who })); }
  }); };
  const submitChange = (event, shift) => { event.preventDefault(); saving(async () => {
    const result = normalizeDays(change);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    const list = result.value.dates.map(on_date => ({ shift_id: shift.id, on_date, slot: result.value.slot, note: result.value.note }));
    let saved = list.map(r => ({ ...r, id: newId() }));
    if (!demo) {
      // I giorni già cambiati si aggiornano, gli altri si aggiungono.
      const { data: known, error } = await client.from('home_shift_days').select('id,on_date').eq('shift_id', shift.id).gte('on_date', list[0].on_date).lte('on_date', list.at(-1).on_date).limit(L.range);
      if (failed(error)) return;
      const taken = new Set((known || []).map(k => k.on_date)), fresh = list.filter(r => !taken.has(r.on_date)), out = [];
      if (known?.length) { const { data, error: problem } = await client.from('home_shift_days').update({ slot: result.value.slot, note: result.value.note }).in('id', known.map(k => k.id)).select('*'); if (failed(problem)) return; out.push(...data); }
      if (fresh.length) { const { data, error: problem } = await client.from('home_shift_days').insert(fresh).select('*'); if (failed(problem)) { loadDays(); return; } out.push(...data); }
      saved = out;
    }
    setDays(old => [...old.filter(d => !saved.some(s => s.shift_id === d.shift_id && s.on_date === d.on_date)), ...saved]); setChange(null); onNotify(tr('shifts.changed', { name: shift.who, date: full(list[0].on_date) }));
  }); };
  const usual = (shift, row) => saving(async () => {
    if (!demo && failed((await client.from('home_shift_days').delete().eq('id', row.id)).error)) return;
    setDays(old => old.filter(d => d.id !== row.id)); setChange(null); onNotify(tr('shifts.usualDone', { name: shift.who, date: full(row.on_date) }));
  });
  const drop = shift => remove(shift, { title: shift.who, question: tr('shifts.deleteConfirm', { name: shift.who }), message: tr('shifts.deleted', { name: shift.who }), confirmLabel: tr('shifts.delete') });
  const solve = (problem, person) => onRide(problem.item, { takes: problem.what === 'take' ? person : problem.item.takes, collects: problem.what === 'collect' ? person : problem.item.collects });

  const shiftForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'shifts.editTitle' : 'shifts.add')}</h3>
    <div className="extra-row"><Field label={tr('shifts.who')}><input required maxLength={L.who} list="school-people" autoComplete="off" value={form.who} onChange={e => set({ who: e.target.value })} /></Field><Field label={tr('shifts.label')}><input maxLength={L.label} value={form.label} placeholder={tr('shifts.labelExample')} onChange={e => set({ label: e.target.value })} /></Field></div>
    <p className="muted">{tr('shifts.whoHelp')}</p>
    <div className="extra-row"><Field label={tr('shifts.repeat')}><select value={form.weekly ? String(form.slots.length / 7) : 'days'} onChange={e => { if (e.target.value === 'days') { set({ weekly: false, starts_on: form.weekly ? today : form.starts_on, slots: form.slots.slice(0, 5) }); } else { set({ weekly: true }); resize(Number(e.target.value) * 7); } }}>{[...new Set([...WEEKS, ...(form.weekly ? [form.slots.length / 7] : [])])].map(n => <option key={n} value={String(n)}>{tr('shifts.weeks', { count: n })}</option>)}<option value="days">{tr('shifts.cycle')}</option></select></Field>
      {!form.weekly && <Field label={tr('shifts.cycleDays')}><input type="number" min="1" max={L.slots} required value={form.slots.length} onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= L.slots) resize(n); }} /></Field>}
      <Field label={tr(form.weekly ? 'shifts.from' : 'shifts.fromCycle')}><input type="date" required min="2000-01-01" value={form.starts_on} onChange={e => set({ starts_on: e.target.value })} /></Field></div>
    <fieldset className="shift-slots"><legend>{tr('shifts.times')}</legend><p className="muted">{tr('shifts.timesHelp')}</p>{form.slots.map((s, i) => { const name = form.weekly ? `${date(addDaysISO('2026-12-21', i % 7), { weekday: 'long' })}${form.slots.length > 7 ? ` (${Math.floor(i / 7) + 1})` : ''}` : tr('shifts.dayN', { day: i + 1 }); return <div key={i} className="shift-slot"><span>{name}</span>
      <input type="time" aria-label={tr('shifts.startOf', { day: name })} value={s.from} onChange={e => slot(i, { from: e.target.value })} /><span aria-hidden="true">–</span><input type="time" aria-label={tr('shifts.endOf', { day: name })} value={s.to} onChange={e => slot(i, { to: e.target.value })} />
      {i > 0 && <button type="button" className="btn btn-soft" aria-label={tr('shifts.sameNamed', { day: name })} onClick={() => slot(i, form.slots[i - 1])}>{tr('shifts.same')}</button>}</div>; })}</fieldset>
    <div className="extra-row"><Field label={tr('shifts.margin')}><select value={form.margin_minutes} onChange={e => set({ margin_minutes: Number(e.target.value) })}>{[...new Set([...MARGINS, Number(form.margin_minutes)])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n ? tr('shifts.minutes', { count: n }) : tr('shifts.noMargin')}</option>)}</select></Field><Field label={tr('shifts.ends')}><input type="date" min={form.starts_on || '2000-01-01'} value={form.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field></div>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('shifts.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('shifts.cancel')}</button></div></form>;
  const changeForm = shift => <form className="extra-form cards-form" onSubmit={e => submitChange(e, shift)}><h4>{tr('shifts.changeTitle', { name: shift.who, date: day(change.on_date) })}</h4>
    <label className="extra-toggle"><input type="checkbox" checked={change.free} onChange={e => setChange({ ...change, free: e.target.checked })} /> {tr('shifts.dayFree')}</label>
    {!change.free && <div className="extra-row"><Field label={tr('shifts.start')}><input type="time" required value={change.from} onChange={e => setChange({ ...change, from: e.target.value })} /></Field><Field label={tr('shifts.end')}><input type="time" required value={change.to} onChange={e => setChange({ ...change, to: e.target.value })} /></Field></div>}
    <div className="extra-row"><Field label={tr('shifts.until')}><input type="date" min={change.on_date} max={addDaysISO(change.on_date, L.range - 1)} value={change.until_on} onChange={e => setChange({ ...change, until_on: e.target.value })} /></Field><Field label={tr('shifts.note')}><input maxLength={L.note} value={change.note} placeholder={tr('shifts.noteExample')} onChange={e => setChange({ ...change, note: e.target.value })} /></Field></div>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('shifts.save')}</button>{change.row && <button type="button" className="btn btn-soft" disabled={working} onClick={() => usual(shift, change.row)}>{tr('shifts.usual')}</button>}<button type="button" className="btn btn-soft" onClick={() => setChange(null)}>{tr('shifts.cancel')}</button></div></form>;
  const cell = (shift, { date: iso, on }) => { if (!on) return <td key={iso}><span className="muted">—</span></td>; const text = shiftText(on), content = <>{text}{on.change && <small>{on.change.note || tr('shifts.changedMark')}</small>}</>;
    return <td key={iso} className={iso === today ? 'shift-today' : ''}>{writable ? <button type="button" className={`shift-cell${on.from ? ' shift-on' : ''}`} aria-label={`${text}${on.change ? ` ${on.change.note || tr('shifts.changedMark')}` : ''}, ${tr('shifts.changeNamed', { name: shift.who, date: day(iso) })}`} onClick={() => { setForm(null); setChange({ shift: shift.id, row: on.change, on_date: iso, until_on: '', free: Boolean(on.change ? !on.from : on.from), from: on.from, to: on.to, note: on.change?.note || '' }); }}>{content}</button> : <span className={`shift-cell${on.from ? ' shift-on' : ''}`}>{content}</span>}</td>; };

  return <section className="panel extra-panel shifts" aria-labelledby="shifts-title"><h2 id="shifts-title"><BriefcaseBusiness size={19} aria-hidden="true" /> {tr('shifts.title')}</h2><p>{tr('shifts.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('shifts.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {rows.length > 0 && sources.students.length > 0 && (problems.length ? <ul className="shift-problems">{problems.map(p => <li key={p.id}><p><TriangleAlert size={15} aria-hidden="true" /> <b>{day(p.date)}, {p.time}</b> · {tr(p.what === 'take' ? 'shifts.problemTake' : 'shifts.problemCollect', { name: p.student, who: p.who, from: p.from, until: p.until })}</p>
          {p.free.length ? <div className="extra-buttons">{p.free.map(person => (writable ? <button key={person} type="button" className="btn btn-soft" aria-label={tr('shifts.goesNamed', { person, name: p.student, date: day(p.date) })} onClick={() => solve(p, person)}><Check size={15} /> {tr('shifts.goes', { person })}</button> : <span key={person}>{tr('shifts.isFree', { person })}</span>))}</div> : <small>{tr('shifts.nobody')}</small>}</li>)}</ul>
        : <p className="shift-ok"><Check size={15} aria-hidden="true" /> {tr('shifts.allCovered')}</p>)}
      {sources.students.length === 0 && rows.length > 0 && <div className="income-month"><button type="button" className="icon-button" aria-label={tr('shifts.previous')} title={tr('shifts.previous')} onClick={() => onWeek(addDaysISO(week, -7))}><ChevronLeft size={18} /></button><h3 aria-live="polite">{tr('shifts.weekFrom', { date: full(week) })}</h3><button type="button" className="icon-button" aria-label={tr('shifts.next')} title={tr('shifts.next')} onClick={() => onWeek(addDaysISO(week, 7))}><ChevronRight size={18} /></button></div>}
      {table.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label={tr('shifts.week')}><table className="shift-table"><thead><tr><th scope="col">{tr('shifts.person')}</th>{table[0].days.map(d => <th key={d.date} scope="col">{short(d.date)}</th>)}</tr></thead><tbody>{table.map(({ shift, days: list }) => <tr key={shift.id}><th scope="row">{shift.who}{shift.label && <small>{shift.label}</small>}</th>{list.map(d => cell(shift, d))}</tr>)}</tbody></table></div>}
      {change && rows.some(r => r.id === change.shift) && changeForm(rows.find(r => r.id === change.shift))}
      {rows.length ? <ul className="price-history">{[...rows].sort((a, b) => a.who.localeCompare(b.who) || a.starts_on.localeCompare(b.starts_on)).map(r => <li key={r.id}><span>{[r.label ? `${r.who} (${r.label})` : r.who, isWeekly(r) ? tr('shifts.weeks', { count: r.slots.length / 7 }) : tr('shifts.everyDays', { count: r.slots.length }), tr('shifts.since', { date: full(r.starts_on) }), r.ends_on && tr('shifts.till', { date: full(r.ends_on) })].filter(Boolean).join(' · ')}</span>
        {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('shifts.editNamed', { name: r.who })} title={tr('shifts.edit')} onClick={() => open(r)}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('shifts.deleteNamed', { name: r.who })} title={tr('shifts.delete')} onClick={() => drop(r)}><Trash2 size={15} /></button></span>}{form?.id === r.id && shiftForm()}</li>)}</ul> : <p className="muted">{tr('shifts.none')}</p>}
      {writable && (form && !form.id ? shiftForm() : <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => open(null)}><Plus size={16} /> {tr('shifts.add')}</button>)}
</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.shifts.json).
export default withSection('shifts', ShiftsPanel);
