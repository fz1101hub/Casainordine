'use client';
// Fotovoltaico (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v109), in «Energia di casa»: ogni mese quanto
// produce, quanto si usa in casa e quanto va in rete; da lì il risparmio di un anno e quando l'impianto si ripaga. I conti
// sono in lib/solar.mjs. Il prezzo al kWh è quello delle bollette o quello scritto in «Consumi e previsioni».
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Info, Pencil, Plus, Sun, Trash2, TriangleAlert } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { newId, useSpaceRows } from './use-space-rows';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import DecimalInput from './DecimalInput';
import { readPrice } from './kwh-price';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectIn } from '../lib/select-all.mjs';
import { billPrice, householdKwh } from '../lib/appliances.mjs';
import { SOLAR_LIMITS as L, monthToAdd, normalizeReading, normalizeSystem, solarSummary } from '../lib/solar.mjs';
import { numberFormat } from '../lib/formats.mjs';

const BLANK = { id: null, name: '', power_kwp: '', installed_on: '', cost: '', support: '', battery: false, notes: '' }, SHOWN = 12;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function SolarSection({ client, demo, user, homeId, canWrite, bills = [], onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_solar_systems' });
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), begin = useLatestRequest();
  const [readings, setReadings] = useState([]), [form, setForm] = useState(null), [reading, setReading] = useState(null), [all, setAll] = useState(null), [typed] = useState(readPrice);
  const today = todayRome(), ids = rows.map(r => r.id).sort().join();
  useEffect(() => { setForm(null); setReading(null); setReadings([]); setAll(null); }, [homeId, user?.id]);
  const loadReadings = useCallback(async () => {
    const fresh = begin(); if (demo || !client || !ids) return;
    const { data, error } = await selectIn((part, count) => client.from('home_solar_readings').select('*', count ? { count: 'exact' } : undefined).in('system_id', part).order('id'), ids.split(','));
    if (!fresh()) return;
    if (error) notifyNow(friendlyError(error, trNow), { error: true }); else setReadings(data || []);
  }, [client, demo, ids, begin, notifyNow, trNow]);
  useEffect(() => { loadReadings(); }, [loadReadings]);
  const fromBills = useMemo(() => billPrice(bills, today), [bills, today]), price = typed || fromBills, grid = useMemo(() => householdKwh(bills, today), [bills, today]);
  // Con più impianti il prelievo dalle bollette non si può dividere: la parte coperta si dice solo con uno.
  const list = useMemo(() => [...rows].sort((a, b) => a.installed_on.localeCompare(b.installed_on) || a.name.localeCompare(b.name)).map(system => { const mine = readings.filter(r => r.system_id === system.id); return { system, mine, now: solarSummary(system, mine, { price, today, gridKwh: rows.length === 1 ? grid?.kwh : null }) }; }), [rows, readings, price, today, grid]);

  const euro = cents => money(cents / 100), whole = cents => numberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100), n = (value, digits = 0) => numberFormat(locale, { maximumFractionDigits: digits }).format(value), percent = value => numberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value), monthName = iso => date(`${iso.slice(0, 7)}-01`, { month: 'long', year: 'numeric' });
  const perKwh = value => `${numberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value)}/kWh`;
  const set = patch => setForm(f => ({ ...f, ...patch })), setR = patch => setReading(r => ({ ...r, ...patch }));
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeSystem(form, { today });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.perSpace) { onNotify(tr('solar.error.limit'), { error: true }); return; }
    const row = await save(form.id, result.value); if (row) { setForm(null); onNotify(tr('solar.saved', { name: row.name })); }
  }); };
  const submitReading = (event, system, mine) => { event.preventDefault(); saving(async () => {
    const result = normalizeReading(reading, { today, readings: mine });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    let row;
    if (demo) row = { ...result.value, id: reading.id || newId(), system_id: system.id }; else {
      const { data, error } = reading.id ? await client.from('home_solar_readings').update(result.value).eq('id', reading.id).select('*').single() : await client.from('home_solar_readings').insert({ ...result.value, system_id: system.id }).select('*').single();
      if (failed(error)) return; row = data;
    }
    setReadings(old => [...old.filter(r => r.id !== row.id), row]); setReading(null); onNotify(tr('solar.monthSaved', { month: monthName(row.month) }));
  }); };
  const drop = system => remove(system, { title: system.name, question: tr('solar.deleteConfirm', { name: system.name }), message: tr('solar.deleted', { name: system.name }), confirmLabel: tr('solar.delete') });
  const dropReading = r => saving(async () => {
    if (!demo && failed((await client.from('home_solar_readings').delete().eq('id', r.id)).error)) return;
    const before = readings; setReadings(old => old.filter(x => x.id !== r.id));
    await notifyDeleted({ client, demo, table: 'home_solar_readings', id: r.id, title: monthName(r.month), message: tr('solar.deleted', { name: monthName(r.month) }), tr, onNotify, reload: loadReadings, restore: () => setReadings(before) });
  });

  const systemForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'solar.editTitle' : 'solar.add')}</h3>
    <div className="extra-row"><Field label={tr('solar.name')}><input required maxLength={L.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field><Field label={tr('solar.power')}><DecimalInput required min="0.01" max={L.maxPower} value={form.power_kwp} onChange={e => set({ power_kwp: e.target.value })} /></Field></div>
    <Field label={tr('solar.installed')}><input type="date" required max={today} value={form.installed_on} onChange={e => set({ installed_on: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('solar.cost')}><DecimalInput min="0" max={L.maxCents / 100} value={form.cost} onChange={e => set({ cost: e.target.value })} /></Field><Field label={tr('solar.support')}><DecimalInput min="0" max={L.maxCents / 100} value={form.support} onChange={e => set({ support: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={form.battery} onChange={e => set({ battery: e.target.checked })} /> {tr('solar.battery')}</label>
    <Field label={tr('solar.notes')}><textarea rows={2} maxLength={L.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('solar.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('solar.cancel')}</button></div></form>;
  const readingForm = (system, mine) => <form className="extra-form cards-form" onSubmit={e => submitReading(e, system, mine)}><h4>{tr(reading.id ? 'solar.monthEdit' : 'solar.monthAdd')}</h4>
    <div className="extra-row"><Field label={tr('solar.month')}><input type="month" required max={today.slice(0, 7)} value={reading.month} onChange={e => setR({ month: e.target.value })} /></Field><Field label={tr('solar.produced')}><DecimalInput required decimals={1} min="0" max={L.maxKwh} value={reading.produced} onChange={e => setR({ produced: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('solar.exported')}><DecimalInput decimals={1} min="0" max={L.maxKwh} value={reading.exported} onChange={e => setR({ exported: e.target.value })} /></Field><Field label={tr('solar.earned')}><DecimalInput min="0" max={L.maxEarned / 100} value={reading.earned} onChange={e => setR({ earned: e.target.value })} /></Field></div>
    <small className="muted">{tr('solar.monthHelp')}</small>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('solar.save')}</button><button type="button" className="btn btn-soft" onClick={() => setReading(null)}>{tr('solar.cancel')}</button></div></form>;
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const panel = ({ system, mine, now }) => { const shown = all === system.id ? now.rows : now.rows.slice(0, SHOWN), most = Math.max(1, ...now.rows.map(r => r.produced)), about = now.estimated ? tr('solar.about') : ''; return <li key={system.id} className="cards-row solar-system"><div className="cards-head"><div><h3>{system.name}</h3><small>{[`${n(system.power_kwp, 2)} kWp`, tr('solar.since', { date: monthName(system.installed_on) }), system.battery ? tr('solar.withBattery') : ''].filter(Boolean).join(' · ')}</small>{system.notes && <small>{system.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('solar.editNamed', { name: system.name })} title={tr('solar.edit')} onClick={() => setForm({ ...BLANK, ...system, cost: system.cost_cents ? system.cost_cents / 100 : '', support: system.support_cents ? system.support_cents / 100 : '' })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('solar.deleteNamed', { name: system.name })} title={tr('solar.delete')} onClick={() => drop(system)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === system.id && systemForm()}
      {now.low && <p className="garden-warning"><TriangleAlert size={15} aria-hidden="true" /> {tr('solar.low', { month: monthName(now.low.month), percent: now.low.percent })}</p>}
      {now.produced === null ? <p className="muted">{tr('solar.needMonths', { count: 3 - now.months })}</p> : <dl className="fuel-stats">{stat(tr('solar.yearProduced'), `${about}${n(now.produced)} kWh`, tr('solar.perKwp', { value: n(now.perKwp) }))}
        {stat(tr('solar.selfShare'), percent(now.selfShare), now.cover === null ? `${n(now.self)} kWh` : tr('solar.cover', { percent: percent(now.cover) }))}
        {now.saved !== null && stat(tr('solar.yearSaved'), `${about}${whole(now.saved)}`, tr('solar.savedNote', { price: perKwh(price) }))}
        {now.payback && stat(tr('solar.payback'), now.payback.share >= 1 ? tr('solar.paidOff') : monthName(now.payback.date), tr('solar.paybackNote', { years: n(now.payback.years, 1), amount: whole(now.payback.net) }))}</dl>}
      {now.payback && now.payback.share < 1 && <progress max={100} value={Math.round(now.payback.share * 100)} aria-label={tr('solar.paybackProgress', { percent: percent(now.payback.share) })} />}
      {now.produced !== null && now.estimated && <p className="muted">{tr('solar.estimated', { count: now.months })}</p>}{!price && <p className="muted">{tr('solar.needPrice')}</p>}
      {writable && (reading?.system === system.id && !reading.id ? readingForm(system, mine) : <button type="button" className="btn btn-primary" onClick={() => setReading({ id: null, system: system.id, month: monthToAdd(mine, today, system.installed_on), produced: '', exported: '', earned: '' })}><Plus size={16} /> {tr('solar.monthAdd')}</button>)}
      {now.rows.length > 0 && <><p className="solar-key" aria-hidden="true"><span className="self" /> {tr('solar.key.self')} <span className="grid" /> {tr('solar.key.grid')}</p><ul className="price-history solar-months">{shown.map(r => <li key={r.id}><div><b>{monthName(r.month)}</b><span className="solar-bar" aria-hidden="true"><span className="self" style={{ width: `${r.self / most * 100}%` }} /><span className="grid" style={{ width: `${r.exported / most * 100}%` }} /></span>
        <small>{[tr('solar.monthLine', { produced: n(r.produced, 1), self: n(r.self, 1), exported: n(r.exported, 1) }), r.earned ? tr('solar.earnedLine', { amount: euro(r.earned) }) : '', r.saved !== null ? tr('solar.savedLine', { amount: euro(r.saved) }) : ''].filter(Boolean).join(' · ')}</small></div>
        {writable && <span className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('solar.editNamed', { name: monthName(r.month) })} title={tr('solar.edit')} onClick={() => setReading({ id: r.id, system: system.id, month: r.month.slice(0, 7), produced: r.produced, exported: r.exported, earned: r.earned ? r.earned / 100 : '' })}><Pencil size={15} /></button><button type="button" className="icon-button danger" aria-label={tr('solar.deleteNamed', { name: monthName(r.month) })} title={tr('solar.delete')} onClick={() => dropReading(r)}><Trash2 size={15} /></button></span>}{reading?.id === r.id && readingForm(system, mine)}</li>)}</ul>
        {all !== system.id && now.rows.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(system.id)}>{tr('solar.showAll', { count: now.rows.length })}</button>}</>}</li>; };

  return <section className="panel extra-panel cards solar" aria-labelledby="solar-title"><h2 id="solar-title"><Sun size={19} aria-hidden="true" /> {tr('solar.title')}</h2><p>{tr('solar.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('solar.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {list.length ? <ul className="cards-list">{list.map(panel)}</ul> : <p className="muted">{tr('solar.none')}</p>}
      {writable && (form && !form.id ? systemForm() : <button type="button" className={`btn ${list.length ? 'btn-soft' : 'btn-primary'}`} onClick={() => setForm(BLANK)}><Plus size={16} /> {tr('solar.add')}</button>)}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.solar.json).
export default withSection('solar', SolarSection);
