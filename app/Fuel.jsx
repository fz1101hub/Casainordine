'use client';
// Rifornimenti e consumi dell'auto (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v102), in «Auto e
// scadenze»: ogni pieno con i chilometri, e da lì consumo medio, costo al chilometro e spesa di un anno. I calcoli sono
// in lib/fuel.mjs. I veicoli e le scadenze li passa app/HouseholdHub.jsx.
import { useMemo, useState } from 'react';
import { Fuel as FuelIcon, Info, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { todayRome } from '../lib/dates.mjs';
import { FUEL_LIMITS, FUEL_UNITS, fuelAverage, fuelLegs, fuelOrder, fuelYear, normalizeFuel, vehicleCosts } from '../lib/fuel.mjs';
import { numberFormat } from '../lib/formats.mjs';

const SHOWN = 8;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function FuelSection({ client, user, homeId, canWrite, vehicles = [], deadlines = [], bills = [], onNotify = () => {} }) {
  const { t: tr, date, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo: false, user, homeId, canWrite, onNotify, tr, table: 'home_fuel_logs' });
  const [chosen, setChosen] = useState(''), [form, setForm] = useState(null), [all, setAll] = useState(false);
  const today = todayRome(), vehicle = vehicles.find(v => v.id === chosen) || vehicles[0] || null, vehicleId = vehicle?.id;
  const logs = useMemo(() => rows.filter(l => l.vehicle_id === vehicleId).sort((a, b) => fuelOrder(b, a)), [rows, vehicleId]);
  const units = useMemo(() => FUEL_UNITS.filter(u => logs.some(l => l.unit === u)), [logs]), legs = useMemo(() => new Map(units.flatMap(u => fuelLegs(logs, u)).map(l => [l.to.id, l])), [logs, units]);
  const year = useMemo(() => fuelYear(logs, today), [logs, today]), other = useMemo(() => vehicleCosts(vehicleId, deadlines, bills, today), [vehicleId, deadlines, bills, today]);
  if (!vehicles.length) return null;
  const n = (value, digits = 1) => numberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value), day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const unitOf = u => tr('fuel.unit.' + u), set = patch => setForm(f => ({ ...f, ...patch }));
  const pick = id => { setChosen(id); setForm(null); setAll(false); };
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeFuel(form, { today, logs });
    if (result.error) { onNotify(tr(result.error, result.params ? { km: n(result.params.km, 0), date: day(result.params.date) } : undefined), { error: true }); return; }
    if (!form.id && logs.length >= FUEL_LIMITS.perVehicle) { onNotify(tr('fuel.error.limit'), { error: true }); return; }
    const row = await save(form.id, form.id ? result.value : { ...result.value, vehicle_id: vehicleId });
    if (row) { setForm(null); onNotify(tr('fuel.saved')); }
  }); };
  const drop = log => { const title = `${day(log.on_date)}, ${n(log.km, 0)} km`; return remove(log, { title, question: tr('fuel.deleteConfirm', { title }), message: tr('fuel.deleted', { title }), confirmLabel: tr('fuel.delete') }); };
  const fuelForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'fuel.editTitle' : 'fuel.add')}</h3>
    <div className="extra-row"><Field label={tr('fuel.date')}><input type="date" required max={today} value={form.on_date} onChange={e => set({ on_date: e.target.value })} /></Field><Field label={tr('fuel.km')}><input required inputMode="numeric" maxLength={9} value={form.km} placeholder={logs[0] ? String(logs[0].km) : ''} onChange={e => set({ km: e.target.value.replace(/[^\d.\s]/g, '') })} /></Field></div>
    <div className="extra-row"><Field label={tr('fuel.quantity')}><DecimalInput required min="0.01" max={FUEL_LIMITS.maxQuantity} value={form.quantity} onChange={e => set({ quantity: e.target.value })} /></Field><Field label={tr('fuel.unit')}><select value={form.unit} onChange={e => set({ unit: e.target.value })}>{FUEL_UNITS.map(u => <option key={u} value={u}>{tr('fuel.unitName.' + u)}</option>)}</select></Field></div>
    <div className="extra-row"><Field label={tr('fuel.total')}><DecimalInput required min="0" max={FUEL_LIMITS.maxCents / 100} value={form.total} onChange={e => set({ total: e.target.value })} /></Field><Field label={tr('fuel.station')}><input maxLength={FUEL_LIMITS.station} value={form.station} onChange={e => set({ station: e.target.value })} /></Field></div>
    <label className="extra-toggle"><input type="checkbox" checked={form.full_tank} onChange={e => set({ full_tank: e.target.checked })} /> {tr('fuel.full')}</label><small className="muted">{tr('fuel.fullHelp')}</small>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('fuel.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('fuel.cancel')}</button></div></form>;
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;

  return <section className="panel hub-panel hub-full cards fuel" aria-labelledby="fuel-title"><h2 id="fuel-title"><FuelIcon size={20} /> {tr('fuel.title')}</h2><p>{tr('fuel.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('fuel.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {vehicles.length > 1 && <Field label={tr('fuel.vehicle')}><select value={vehicleId} onChange={e => pick(e.target.value)}>{vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>}
      {(year || other.cents > 0) && <dl className="fuel-stats">
        {units.map(u => { const avg = fuelAverage(logs, u); return avg && <div key={u} className="fuel-stat"><dt>{tr('fuel.average')}</dt><dd><b>{n(avg.per100)} {unitOf(u)}/100 km</b><small>{tr('fuel.kmPer', { km: n(avg.kmPerUnit), unit: unitOf(u) })}</small></dd></div>; })}
        {year?.perKm && stat(tr('fuel.perKm'), money(year.perKm * 100), tr('fuel.per100'))}
        {year?.prices.map(p => <div key={p.unit} className="fuel-stat"><dt>{tr('fuel.price')}</dt><dd><b>{money(p.price)}/{unitOf(p.unit)}</b><small>{tr('fuel.lastYear')}</small></dd></div>)}
        {stat(tr('fuel.yearTotal'), money(((year?.cents || 0) + other.cents) / 100), tr('fuel.yearParts', { fuel: money((year?.cents || 0) / 100), other: money(other.cents / 100) }))}</dl>}
      {logs.length > 0 && !units.some(u => fuelAverage(logs, u)) && <p className="muted">{tr('fuel.needTwo')}</p>}
      {writable && (form && !form.id ? fuelForm() : <button type="button" className="btn btn-primary" onClick={() => setForm({ id: null, on_date: today, km: '', quantity: '', unit: logs[0]?.unit || 'l', total: '', full_tank: true, station: logs[0]?.station || '', notes: '' })}><Plus size={16} /> {tr('fuel.add')}</button>)}
      {logs.length ? <ul className="cards-list fuel-list">{(all ? logs : logs.slice(0, SHOWN)).map(l => { const leg = legs.get(l.id), title = `${day(l.on_date)}, ${n(l.km, 0)} km`; return <li key={l.id} className="cards-row"><div className="cards-head"><div><b>{n(l.km, 0)} km</b><small>{[day(l.on_date), `${n(l.quantity, 2)} ${unitOf(l.unit)}`, money(l.total_cents / 100), `${money(l.total_cents / 100 / l.quantity)}/${unitOf(l.unit)}`, l.station].filter(Boolean).join(' · ')}</small>
        <small>{leg ? tr('fuel.leg', { value: n(leg.per100), unit: unitOf(l.unit), km: n(leg.km, 0) }) : l.full_tank ? '' : tr('fuel.partial')}</small></div>
        {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('fuel.editNamed', { title })} title={tr('fuel.edit')} onClick={() => setForm({ id: l.id, on_date: l.on_date, km: String(l.km), quantity: Number(l.quantity), unit: l.unit, total: l.total_cents / 100, full_tank: l.full_tank, station: l.station || '', notes: l.notes || '' })}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('fuel.deleteNamed', { title })} title={tr('fuel.delete')} onClick={() => drop(l)}><Trash2 size={16} /></button></div>}</div>{form?.id === l.id && fuelForm()}</li>; })}</ul> : <p className="muted">{tr('fuel.none')}</p>}
      {!all && logs.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('fuel.showAll', { count: logs.length })}</button>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.fuel.json).
export default withSection('fuel', FuelSection);
