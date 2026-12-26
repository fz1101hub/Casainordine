'use client';
// Quanto consuma ogni cosa (scelta dell'utente del 26 dicembre 2026, giro 16; migrate_v104), in «Consumi e previsioni»:
// gli apparecchi elettrici con quanto si usano, dal più caro, con il costo di un anno e di un uso. I calcoli e i valori
// di partenza sono in lib/appliances.mjs. Il prezzo viene dalle bollette; se manca, o per provarne un altro, si scrive a
// mano e resta su questo dispositivo.
import { useMemo, useState } from 'react';
import { Info, Pencil, Plug, Plus, Trash2 } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import DecimalInput from './DecimalInput';
import { todayRome } from '../lib/dates.mjs';
import { APPLIANCE_KINDS, APPLIANCE_LIMITS as L, APPLIANCE_MODES, applianceReport, billPrice, householdKwh, normalizeAppliance, normalizePrice, presetOf, onceCost } from '../lib/appliances.mjs';

const PRICE_KEY = 'cio-kwh-price', DAYS = [1, 2, 3, 4, 5, 6, 7], MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const readPrice = () => { try { return normalizePrice(localStorage.getItem(PRICE_KEY)); } catch { return null; } };
const writePrice = value => { try { if (value) localStorage.setItem(PRICE_KEY, String(value)); else localStorage.removeItem(PRICE_KEY); } catch { /* resta per questa volta */ } };
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function AppliancesSection({ client, demo, user, homeId, canWrite, bills = [], onNotify = () => {} }) {
  const { t: tr, money, locale } = useLanguage();
  const { rows, loading, missing, working, writable, load, saving, save, remove } = useSpaceRows({ client, demo, user, homeId, canWrite, onNotify, tr, table: 'home_appliances' });
  const [form, setForm] = useState(null), [typed, setTyped] = useState(readPrice), [priceForm, setPriceForm] = useState(null);
  const today = todayRome(), fromBills = useMemo(() => billPrice(bills, today), [bills, today]), price = typed || fromBills;
  const report = useMemo(() => applianceReport(rows, { price }), [rows, price]), household = useMemo(() => householdKwh(bills, today), [bills, today]);
  const n = (value, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value), percent = value => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(value);
  const perKwh = value => `${new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value)}/kWh`;
  const set = patch => setForm(f => ({ ...f, ...patch })), kindName = kind => tr('appliances.kind.' + (APPLIANCE_KINDS.includes(kind) ? kind : 'other'));
  // Un tipo nuovo porta i suoi valori di partenza; il nome cambia solo se è ancora quello proposto.
  const pickKind = kind => setForm(f => ({ ...f, kind, ...(f.id ? {} : presetOf(kind)), name: !f.name || f.name === kindName(f.kind) ? (kind === 'other' ? '' : kindName(kind)) : f.name }));
  const open = row => setForm(row ? { ...presetOf(row.kind), ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])) } : { id: null, kind: 'fridge', name: kindName('fridge'), notes: '', ...presetOf('fridge') });
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeAppliance(form);
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!form.id && rows.length >= L.rows) { onNotify(tr('appliances.error.limit'), { error: true }); return; }
    if (await save(form.id, result.value)) { setForm(null); onNotify(tr('appliances.saved')); }
  }); };
  const submitPrice = event => { event.preventDefault(); const value = normalizePrice(priceForm); if (!value) { onNotify(tr('appliances.error.price'), { error: true }); return; } writePrice(value); setTyped(value); setPriceForm(null); };
  const usage = a => [a.quantity > 1 ? tr('appliances.pieces', { count: a.quantity }) : '', a.mode === 'label' ? tr('appliances.use.label', { kwh: n(a.kwh_year, 1) }) : a.mode === 'cycles' ? tr('appliances.use.cycles', { times: n(a.cycles_per_week, 2), kwh: n(a.kwh_per_cycle, 3) }) : tr('appliances.use.hours', { watts: n(a.watts, 1), hours: n(a.hours_per_day, 2), days: a.days_per_week }), a.mode !== 'label' && a.months_per_year < 12 ? tr('appliances.use.months', { count: a.months_per_year }) : ''].filter(Boolean).join(' · ');
  const decimal = (key, label, max, decimals, min) => <Field label={label}><DecimalInput required decimals={decimals} min={min} max={max} value={form[key]} onChange={e => set({ [key]: e.target.value })} /></Field>;
  const applianceForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'appliances.editTitle' : 'appliances.add')}</h3>
    <div className="extra-row"><Field label={tr('appliances.kindLabel')}><select value={form.kind} onChange={e => pickKind(e.target.value)}>{APPLIANCE_KINDS.map(k => <option key={k} value={k}>{kindName(k)}</option>)}</select></Field><Field label={tr('appliances.name')}><input required maxLength={L.name} value={form.name} onChange={e => set({ name: e.target.value })} /></Field></div>
    <Field label={tr('appliances.modeLabel')}><select value={form.mode} onChange={e => set({ mode: e.target.value })}>{APPLIANCE_MODES.map(m => <option key={m} value={m}>{tr('appliances.mode.' + m)}</option>)}</select></Field>
    {form.mode === 'label' && decimal('kwh_year', tr('appliances.kwhYear'), L.kwhYear, 1, '0.1')}
    {form.mode === 'cycles' && <div className="extra-row">{decimal('kwh_per_cycle', tr('appliances.kwhCycle'), L.kwhCycle, 3, '0.001')}{decimal('cycles_per_week', tr('appliances.cycles'), L.cycles, 2, '0.01')}</div>}
    {form.mode === 'hours' && <><div className="extra-row">{decimal('watts', tr('appliances.watts'), L.watts, 1, '0.1')}{decimal('hours_per_day', tr('appliances.hours'), 24, 2, '0.01')}</div>
      <Field label={tr('appliances.days')}><select value={form.days_per_week} onChange={e => set({ days_per_week: Number(e.target.value) })}>{DAYS.map(d => <option key={d} value={d}>{d}</option>)}</select></Field></>}
    <div className="extra-row">{decimal('quantity', tr('appliances.quantity'), L.quantity, 0, '1')}{form.mode !== 'label' && <Field label={tr('appliances.months')}><select value={form.months_per_year} onChange={e => set({ months_per_year: Number(e.target.value) })}>{MONTHS.map(m => <option key={m} value={m}>{m}</option>)}</select></Field>}</div>
    {form.mode !== 'label' && <Field label={tr('appliances.standbyWatts')}><DecimalInput decimals={1} min="0" max={L.standby} value={form.standby_watts} onChange={e => set({ standby_watts: e.target.value })} /></Field>}
    <small className="muted">{tr('appliances.indicative')}</small>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('appliances.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('appliances.cancel')}</button></div></form>;
  const stat = (label, value, note) => <div className="fuel-stat"><dt>{label}</dt><dd><b>{value}</b>{note && <small>{note}</small>}</dd></div>;
  const share = household && report.total ? report.total / household.kwh : null, most = report.rows[0]?.use.total || 1;

  return <section className="panel extra-panel cards appliances" aria-labelledby="appliances-title"><h2 id="appliances-title"><Plug size={19} aria-hidden="true" /> {tr('appliances.title')}</h2><p>{tr('appliances.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('appliances.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      <div className="appliance-price"><p>{price ? tr(typed ? 'appliances.priceTyped' : 'appliances.priceBills', { price: perKwh(price) }) : tr('appliances.priceMissing')}</p>
        {priceForm === null ? <div className="extra-buttons"><button type="button" className="btn btn-soft" onClick={() => setPriceForm(price || '')}>{tr(price ? 'appliances.priceChange' : 'appliances.priceSet')}</button>{typed && fromBills && <button type="button" className="btn btn-soft" onClick={() => { writePrice(null); setTyped(null); }}>{tr('appliances.priceReset', { price: perKwh(fromBills) })}</button>}</div>
          : <form className="extra-form" onSubmit={submitPrice}><Field label={tr('appliances.priceLabel')}><DecimalInput required decimals={4} min="0.0001" max={L.maxPrice} value={priceForm} onChange={e => setPriceForm(e.target.value)} /></Field><div className="extra-buttons"><button className="btn btn-primary">{tr('appliances.priceSave')}</button><button type="button" className="btn btn-soft" onClick={() => setPriceForm(null)}>{tr('appliances.cancel')}</button></div></form>}</div>
      {rows.length > 0 && <dl className="fuel-stats">
        {stat(tr('appliances.total'), report.cost === null ? `${n(report.total)} kWh` : money(report.cost), report.cost === null ? tr('appliances.perYear') : tr('appliances.totalNote', { kwh: n(report.total) }))}
        {report.standby > 0 && stat(tr('appliances.standby'), report.standbyCost === null ? `${n(report.standby)} kWh` : money(report.standbyCost), tr('appliances.standbyNote'))}
        {share !== null && stat(tr('appliances.share'), percent(share), tr(household.months < 11 ? 'appliances.shareEstimate' : 'appliances.shareNote', { kwh: n(household.kwh), count: household.months }))}</dl>}
      {share > 1.05 && <div className="informative"><Info size={17} /><p>{tr('appliances.over')}</p></div>}
      {rows.length > 0 && !household && <p className="muted">{tr('appliances.needBills')}</p>}
      {writable && (form && !form.id ? applianceForm() : <button type="button" className="btn btn-primary" onClick={() => open(null)}><Plus size={16} /> {tr('appliances.add')}</button>)}
      {rows.length ? <ol className="cards-list appliance-list" aria-label={tr('appliances.listLabel')}>{report.rows.map(({ row, use, cost }) => { const once = onceCost(row, price); return <li key={row.id} className="cards-row"><div className="cards-head"><div><b>{row.name}</b><small>{usage(row)}</small>
        <span className="appliance-bar" aria-hidden="true"><span style={{ width: `${Math.max(1, use.total / most * 100)}%` }} /></span>
        <small><strong>{cost === null ? tr('appliances.rowKwh', { kwh: n(use.total) }) : tr('appliances.rowCost', { cost: money(cost), kwh: n(use.total) })}</strong>{once ? ` · ${tr('appliances.once.' + once.per, { cost: money(once.cost) })}` : ''}</small></div>
        {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('appliances.editNamed', { title: row.name })} title={tr('appliances.edit')} onClick={() => open(row)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('appliances.deleteNamed', { title: row.name })} title={tr('appliances.delete')} onClick={() => remove(row, { title: row.name, question: tr('appliances.deleteConfirm', { title: row.name }), message: tr('appliances.deleted', { title: row.name }), confirmLabel: tr('appliances.delete') })}><Trash2 size={16} /></button></div>}</div>{form?.id === row.id && applianceForm()}</li>; })}</ol> : <p className="muted">{tr('appliances.none')}</p>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.appliances.json).
export default withSection('appliances', AppliancesSection);
