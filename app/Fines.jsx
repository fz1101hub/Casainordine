'use client';
// Multe e verbali (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v116), in «Auto e scadenze»: quanto si paga e fino a
// quando, chi guidava, il ricorso. Le regole e le date proposte sono in lib/fines.mjs; valgono quelle scritte sul verbale.
import { useEffect, useMemo, useState } from 'react';
import { Check, Gavel, Info, Pencil, Plus, RotateCcw, Siren, Trash2, TriangleAlert, UserCheck } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { todayRome } from '../lib/dates.mjs';
import { FINE_KINDS, FINE_LIMITS as L, fineGroups, movedTo, normalizeFine, normalizeFinePayment, proposal } from '../lib/fines.mjs';

const BLANK = { id: null, authority: '', kind: 'speed', number: '', vehicle: '', driver: '', place: '', happened_on: '', received_on: '', full: '', reduced: '', reduced_by: '', pay_by: '', judge_by: '', prefect_by: '', points: 0, driver_by: '', driver_sent_on: '', remind: true, notes: '' };
const typed = cents => (cents === null || cents === undefined ? '' : Number(cents) / 100);
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function FinesSection({ client, demo, user, homeId, canWrite, onNotify = () => {} }) {
  const { t: tr, date, money } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_fines' });
  const [form, setForm] = useState(null), [touched, setTouched] = useState({}), [pay, setPay] = useState(null), [appeal, setAppeal] = useState(null), [vehicles, setVehicles] = useState([]);
  const today = todayRome(), groups = useMemo(() => fineGroups(rows, today), [rows, today]);
  useEffect(() => { setForm(null); setPay(null); setAppeal(null); }, [homeId, user?.id]);
  // I nomi delle auto della casa, da scegliere mentre si scrive.
  useEffect(() => { setVehicles([]); if (demo || !client || !homeId) return undefined; let live = true; client.from('home_vehicles').select('name').eq('home_id', homeId).limit(30).then(({ data }) => { if (live) setVehicles((data || []).map(v => v.name)); }, () => {}); return () => { live = false; }; }, [client, demo, homeId]);
  const euro = cents => money(Number(cents) / 100), day = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const close = () => { setForm(null); setPay(null); setAppeal(null); };
  const open = f => { close(); setTouched(f ? { reduced: true, reduced_by: true, pay_by: true, judge_by: true, prefect_by: true, driver_by: true } : {}); setForm(f ? { ...BLANK, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v ?? ''])), full: typed(f.full_cents), reduced: typed(f.reduced_cents), remind: f.remind !== false } : { ...BLANK, vehicle: vehicles.length === 1 ? vehicles[0] : '' }); };
  // Le date e lo sconto si propongono finché la persona non li scrive da sé.
  const set = patch => { const own = { ...touched }; for (const key of Object.keys(patch)) if (['reduced', 'reduced_by', 'pay_by', 'judge_by', 'prefect_by', 'driver_by'].includes(key)) own[key] = true; setTouched(own);
    setForm(f => { const next = { ...f, ...patch }, ideas = proposal(next); if (ideas) for (const [key, value] of Object.entries(ideas)) if (!own[key]) next[key] = value; return next; }); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeFine(form, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('fines.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('fines.saved', { name: result.value.authority })); }
  }); };
  // Un cambio con «Annulla»: rimette i valori di prima.
  const change = (f, value, message) => saving(async () => { if (!(await save(f.id, value))) return; close();
    onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.actionNamed', { title: f.authority }), run: () => saving(() => save(f.id, Object.fromEntries(Object.keys(value).map(k => [k, f[k] ?? null])))) } }); });
  const submitPay = (event, f) => { event.preventDefault(); const result = normalizeFinePayment(pay, f, { today }); if (result.error) { onNotify(tr(result.error), { error: true }); return; } change(f, result.value, tr('fines.paidDone', { name: f.authority, amount: euro(result.value.paid_cents) })); };
  const submitAppeal = (event, f) => { event.preventDefault(); if (!appeal.on || appeal.on > today || appeal.on < f.received_on) { onNotify(tr('fines.error.date'), { error: true }); return; } change(f, { appeal: appeal.to, appealed_on: appeal.on, appeal_result: '' }, tr('fines.appealDone', { name: f.authority })); };
  const drop = f => remove(f, { title: f.authority, message: tr('fines.deleted', { name: f.authority }) });

  const buttons = <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('fines.save')}</button><button type="button" className="btn btn-soft" onClick={close}>{tr('fines.cancel')}</button></div>;
  const dateField = (key, more = {}) => <Field label={tr('fines.' + key)}><input type="date" value={form[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></Field>;
  const fineForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'fines.editTitle' : 'fines.add')}</h3>
    <div className="extra-row"><Field label={tr('fines.authority')}><input required maxLength={L.authority} value={form.authority} placeholder={tr('fines.authorityExample')} onChange={e => set({ authority: e.target.value })} /></Field><Field label={tr('fines.kind')}><select value={form.kind} onChange={e => set({ kind: e.target.value })}>{FINE_KINDS.map(k => <option key={k} value={k}>{tr('fines.kind.' + k)}</option>)}</select></Field></div>
    <div className="extra-row">{dateField('happened_on', { required: true, max: today })}{dateField('received_on', { required: true, max: today, min: form.happened_on || undefined })}</div>
    <div className="extra-row"><Field label={tr('fines.full')}><DecimalInput required min="0.01" max={L.maxCents / 100} value={form.full} onChange={e => set({ full: e.target.value })} /></Field><Field label={tr('fines.points')}><input type="number" min={0} max={L.points} value={form.points} onChange={e => set({ points: e.target.value })} /></Field></div>
    {form.received_on && <fieldset className="fine-dates"><legend>{tr('fines.dates')}</legend><p className="muted">{tr('fines.datesHelp')}</p>
      <div className="extra-row"><Field label={tr('fines.reduced')}><DecimalInput min="0.01" max={L.maxCents / 100} value={form.reduced} onChange={e => set({ reduced: e.target.value })} /></Field>{dateField('reduced_by')}</div>
      <div className="extra-row">{dateField('pay_by', { required: true })}{(Number(form.points) > 0 || form.driver_by) && dateField('driver_by')}</div>
      <div className="extra-row">{dateField('judge_by')}{dateField('prefect_by')}</div></fieldset>}
    <div className="extra-row"><Field label={tr('fines.vehicle')}><input maxLength={L.vehicle} list="fines-vehicles" autoComplete="off" value={form.vehicle} onChange={e => set({ vehicle: e.target.value })} /></Field><Field label={tr('fines.driver')}><input maxLength={L.driver} list="fines-drivers" autoComplete="off" value={form.driver} onChange={e => set({ driver: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('fines.number')}><input maxLength={L.number} autoComplete="off" value={form.number} onChange={e => set({ number: e.target.value })} /></Field><Field label={tr('fines.place')}><input maxLength={L.place} value={form.place} onChange={e => set({ place: e.target.value })} /></Field></div>
    <Field label={tr('fines.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('fines.remind')}</label>{buttons}</form>;
  const until = (key, iso) => { const moved = movedTo(iso); return <>{tr(key, { date: day(iso) })}{moved && <small>{tr('fines.holiday', { date: day(moved) })}</small>}</>; };
  const row = ({ fine: f, now }) => { const owed = ['reduced', 'full', 'late'].includes(now.state);
    return <li key={f.id} className="cards-row"><div className="cards-head"><div><h3>{f.authority}</h3><small>{[tr('fines.kind.' + f.kind), day(f.happened_on), f.vehicle, f.driver].filter(Boolean).join(' · ')}</small>{(f.number || f.place) && <small>{[f.number && tr('fines.numberLine', { number: f.number }), f.place].filter(Boolean).join(' · ')}</small>}{f.notes && <small>{f.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('fines.editNamed', { name: f.authority })} title={tr('fines.edit')} onClick={() => open(f)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('fines.deleteNamed', { name: f.authority })} title={tr('fines.delete')} onClick={() => drop(f)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === f.id && fineForm()}
      {owed && <p className={now.state === 'late' || now.days <= 3 ? 'garden-warning' : ''}>{(now.state === 'late' || now.days <= 3) && <TriangleAlert size={15} aria-hidden="true" />} <span><b>{euro(now.pay)}</b> {now.state === 'late' ? tr('fines.late', { date: day(f.pay_by) }) : until(now.state === 'reduced' ? 'fines.reducedUntil' : 'fines.fullUntil', now.by)}{now.state === 'reduced' && <small>{tr('fines.then', { amount: euro(f.full_cents), date: day(f.pay_by) })}</small>}</span></p>}
      {now.state === 'paid' && <p>{tr('fines.paidLine', { amount: euro(f.paid_cents), date: day(f.paid_on) })}</p>}{now.state === 'won' && <p>{tr('fines.wonLine')}</p>}
      {now.state === 'appeal' && <p>{tr('fines.appealLine', { to: tr('fines.appeal.' + f.appeal), date: day(f.appealed_on) })}</p>}{f.appeal_result === 'lost' && <p>{tr('fines.lostLine')}</p>}
      {now.driver && <p className={now.driver.days <= 10 ? 'garden-warning' : ''}><UserCheck size={15} aria-hidden="true" /> <span>{now.driver.days < 0 ? tr('fines.driverLate', { date: day(now.driver.by) }) : until('fines.driverUntil', now.driver.by)}<small>{tr('fines.driverNote')}</small></span></p>}
      {owed && now.tooLate && <p className="muted">{tr('fines.tooLate', { limit: L.sentDays })}</p>}
      {owed && !f.appeal && (f.judge_by >= today || f.prefect_by >= today) && <p className="muted">{[f.judge_by >= today && tr('fines.judgeUntil', { date: day(f.judge_by) }), f.prefect_by >= today && tr('fines.prefectUntil', { date: day(f.prefect_by) })].filter(Boolean).join(' ')} {tr('fines.appealWarning')}</p>}
      {writable && (pay?.id === f.id ? <form className="extra-form cards-form" onSubmit={e => submitPay(e, f)}><h4>{tr('fines.payTitle')}</h4><div className="extra-row"><Field label={tr('fines.paidAmount')}><DecimalInput required min="0.01" max={L.maxCents / 50} value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></Field><Field label={tr('fines.paidOn')}><input type="date" required max={today} value={pay.on} onChange={e => setPay({ ...pay, on: e.target.value })} /></Field></div>{buttons}</form>
        : appeal?.id === f.id ? <form className="extra-form cards-form" onSubmit={e => submitAppeal(e, f)}><h4>{tr('fines.appealTitle')}</h4><div className="extra-row"><Field label={tr('fines.appealTo')}><select value={appeal.to} onChange={e => setAppeal({ ...appeal, to: e.target.value })}>{['judge', 'prefect'].map(k => <option key={k} value={k}>{tr('fines.appeal.' + k)}</option>)}</select></Field><Field label={tr('fines.appealOn')}><input type="date" required max={today} min={f.received_on} value={appeal.on} onChange={e => setAppeal({ ...appeal, on: e.target.value })} /></Field></div>{buttons}</form>
          : <div className="extra-buttons cards-actions">{owed && <button type="button" className="btn btn-primary" aria-label={tr('fines.payNamed', { name: f.authority })} onClick={() => { close(); setPay({ id: f.id, amount: now.pay / 100, on: today }); }}><Check size={15} /> {tr('fines.pay')}</button>}
            {now.driver && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('fines.driverSentNamed', { name: f.authority })} onClick={() => change(f, { driver_sent_on: today }, tr('fines.driverDone', { name: f.authority }))}><UserCheck size={15} /> {tr('fines.driverSent')}</button>}
            {owed && !f.appeal && <button type="button" className="btn btn-soft" aria-label={tr('fines.appealNamed', { name: f.authority })} onClick={() => { close(); setAppeal({ id: f.id, to: f.judge_by && f.judge_by < today ? 'prefect' : 'judge', on: today }); }}><Gavel size={15} /> {tr('fines.appeal')}</button>}
            {now.state === 'appeal' && <><button type="button" className="btn btn-soft" disabled={working} aria-label={tr('fines.wonNamed', { name: f.authority })} onClick={() => change(f, { appeal_result: 'won' }, tr('fines.wonDone', { name: f.authority }))}>{tr('fines.won')}</button><button type="button" className="btn btn-soft" disabled={working} aria-label={tr('fines.lostNamed', { name: f.authority })} onClick={() => change(f, { appeal_result: 'lost' }, tr('fines.lostDone', { name: f.authority }))}>{tr('fines.lost')}</button></>}
            {now.state === 'paid' && <button type="button" className="btn btn-soft" disabled={working} aria-label={tr('fines.unpayNamed', { name: f.authority })} onClick={() => change(f, { paid_on: null, paid_cents: null }, tr('fines.unpaid', { name: f.authority }))}><RotateCcw size={15} /> {tr('fines.unpay')}</button>}</div>)}</li>; };
  const points = [...groups.points].filter(([who]) => who), names = [...new Set([...rows.map(f => f.vehicle), ...vehicles].filter(Boolean))], drivers = [...new Set(rows.map(f => f.driver).filter(Boolean))];

  return <section className="panel extra-panel cards fines" aria-labelledby="fines-title"><h2 id="fines-title"><Siren size={19} aria-hidden="true" /> {tr('fines.title')}</h2><p>{tr('fines.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('fines.migration')}</p></div>}
    <datalist id="fines-vehicles">{names.map(n => <option key={n} value={n} />)}</datalist><datalist id="fines-drivers">{drivers.map(n => <option key={n} value={n} />)}</datalist>
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {groups.due > 0 && <p>{tr('fines.due', { amount: euro(groups.due) })}</p>}
      {writable && (form && !form.id ? fineForm() : <button type="button" className={`btn ${rows.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => open(null)}><Plus size={16} /> {tr('fines.add')}</button>)}
      {groups.todo.length > 0 ? <ul className="cards-list">{groups.todo.map(row)}</ul> : <p className="muted">{tr(rows.length ? 'fines.noneOpen' : 'fines.none')}</p>}
      {points.length > 0 && <p className="muted">{tr('fines.pointsLine', { list: points.map(([who, n]) => `${who} ${n}`).join(', ') })}</p>}
      {groups.done.length > 0 && <details className="cards-closed"><summary>{tr('fines.closed', { count: groups.done.length })}</summary><ul className="cards-list">{groups.done.map(row)}</ul></details>}
      <p className="muted">{tr('fines.lawNote')}</p></>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.fines.json).
export default withSection('fines', FinesSection);
