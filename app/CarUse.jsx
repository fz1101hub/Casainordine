'use client';
// Chi usa l'auto (scelta dell'utente del 26 dicembre 2026, giro 17; migrate_v106), in «Auto e scadenze»: chi prende
// quale veicolo, da quando a quando. Se due si sovrappongono l'app lo dice prima di salvare e poi lo segna, ma non lo
// vieta. I conti sono in lib/car-use.mjs; i veicoli e i nomi li passa app/HouseholdHub.jsx.
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Info, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useLanguage, LoadProblem, withSection } from './LanguageProvider';
import { useSpaceRows } from './use-space-rows';
import { askConfirm } from './ConfirmDialog';
import { addDaysISO } from '../lib/dates.mjs';
import { CAR_LIMITS as L, at, bookingOrder, carNow, clockOf, conflictsOf, dayOf, normalizeBooking, repeatWeekly, romeNow } from '../lib/car-use.mjs';

const REPEATS = [1, 2, 4, 8, 12, 26], SHOWN = 10;
function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function CarUseSection({ client, user, homeId, canWrite, vehicles = [], people = [], me = '', onNotify = () => {} }) {
  const { t: tr, date } = useLanguage();
  const [now, setNow] = useState(() => romeNow()), today = now.slice(0, 10);
  const { rows, setRows, loading, missing, working, writable, load, saving, save, remove, failed } = useSpaceRows({ client, demo: false, user, homeId, canWrite, onNotify, tr, table: 'home_vehicle_bookings', refine: q => q.gte('ends_at', `${addDaysISO(today, -L.keepDays)}T00:00:00`) });
  const [form, setForm] = useState(null), [all, setAll] = useState(false);
  // «Adesso» cambia da sé, un minuto alla volta.
  useEffect(() => { const timer = setInterval(() => setNow(romeNow()), 60000); return () => clearInterval(timer); }, []);
  useEffect(() => { setForm(null); setAll(false); }, [homeId]);
  const names = useMemo(() => new Map(vehicles.map(v => [v.id, v.name])), [vehicles]);
  const list = useMemo(() => rows.filter(b => names.has(b.vehicle_id)).sort(bookingOrder), [rows, names]), coming = list.filter(b => at(b.ends_at) > now), past = list.filter(b => at(b.ends_at) <= now).reverse();
  if (!vehicles.length) return null;
  const many = vehicles.length > 1, set = patch => setForm(f => ({ ...f, ...patch }));
  const day = iso => (iso === today ? tr('caruse.today') : iso === addDaysISO(today, 1) ? tr('caruse.tomorrow') : date(iso, { weekday: 'short', day: 'numeric', month: 'short' }));
  const range = b => (dayOf(b.starts_at) === dayOf(b.ends_at) ? `${day(dayOf(b.starts_at))}, ${clockOf(b.starts_at)}–${clockOf(b.ends_at)}` : `${day(dayOf(b.starts_at))} ${clockOf(b.starts_at)} – ${day(dayOf(b.ends_at))} ${clockOf(b.ends_at)}`);
  const until = stamp => (dayOf(stamp) === today ? clockOf(stamp) : `${day(dayOf(stamp))} ${clockOf(stamp)}`), label = b => `${b.who}, ${range(b)}`;
  const open = b => setForm(b ? { id: b.id, vehicle_id: b.vehicle_id, who: b.who, purpose: b.purpose, on: dayOf(b.starts_at), from: clockOf(b.starts_at), to: clockOf(b.ends_at), until: dayOf(b.ends_at) === dayOf(b.starts_at) ? '' : dayOf(b.ends_at), weeks: 1 } : { id: null, vehicle_id: vehicles[0].id, who: me, purpose: '', on: today, from: '', to: '', until: '', weeks: 1 });
  const draft = form ? normalizeBooking(form, { vehicles }).value : null, wanted = draft ? repeatWeekly(draft, form.id ? 1 : form.weeks) : [], clashes = [...new Map(wanted.flatMap(w => conflictsOf({ ...w, id: form.id }, coming)).map(b => [b.id, b])).values()];
  const submit = event => { event.preventDefault(); saving(async () => {
    const result = normalizeBooking(form, { vehicles });
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (clashes.length && !(await askConfirm(tr('caruse.confirmClash', { list: clashes.slice(0, 3).map(label).join('; ') }), { confirmLabel: tr('caruse.saveAnyway') }))) return;
    if (form.id) { if (!(await save(form.id, result.value))) return; } else {
      const { data, error } = await client.from('home_vehicle_bookings').insert(wanted.map(w => ({ ...w, user_id: user.id, home_id: homeId }))).select('*');
      if (failed(error)) return;
      setRows(old => [...old, ...(data || [])]);
    }
    setForm(null); onNotify(wanted.length > 1 ? tr('caruse.savedMany', { count: wanted.length }) : tr('caruse.saved', { who: result.value.who, car: names.get(result.value.vehicle_id) }));
  }); };
  const drop = b => remove(b, { title: label(b), question: tr('caruse.deleteConfirm', { title: label(b) }), message: tr('caruse.deleted', { title: label(b) }), confirmLabel: tr('caruse.delete') });
  const bookingForm = () => <form className="extra-form cards-form" onSubmit={submit}><h3>{tr(form.id ? 'caruse.editTitle' : 'caruse.add')}</h3>
    <div className="extra-row">{many && <Field label={tr('caruse.vehicle')}><select value={form.vehicle_id} onChange={e => set({ vehicle_id: e.target.value })}>{vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>}<Field label={tr('caruse.who')}><input required maxLength={L.who} list="caruse-people" value={form.who} onChange={e => set({ who: e.target.value })} /></Field></div>
    <datalist id="caruse-people">{people.map(p => <option key={p} value={p} />)}</datalist>
    <Field label={tr('caruse.on')}><input type="date" required value={form.on} onChange={e => set({ on: e.target.value })} /></Field>
    <div className="extra-row"><Field label={tr('caruse.from')}><input type="time" required value={form.from} onChange={e => set({ from: e.target.value })} /></Field><Field label={tr('caruse.to')}><input type="time" required value={form.to} onChange={e => set({ to: e.target.value })} /></Field></div>
    <Field label={tr('caruse.until')}><input type="date" min={form.on} value={form.until} onChange={e => set({ until: e.target.value })} /></Field>
    <Field label={tr('caruse.purpose')}><input maxLength={L.purpose} value={form.purpose} placeholder={tr('caruse.purposePlaceholder')} onChange={e => set({ purpose: e.target.value })} /></Field>
    {!form.id && <Field label={tr('caruse.repeat')}><select value={form.weeks} onChange={e => set({ weeks: Number(e.target.value) })}>{REPEATS.map(w => <option key={w} value={w}>{w === 1 ? tr('caruse.once') : tr('caruse.weeks', { count: w })}</option>)}</select></Field>}
    {clashes.length > 0 && <p className="car-clash" role="status"><TriangleAlert size={15} aria-hidden="true" /> {tr('caruse.clash', { list: clashes.slice(0, 3).map(label).join('; ') })}</p>}
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('caruse.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('caruse.cancel')}</button></div></form>;
  const row = (b, old = false) => { const clash = old ? [] : conflictsOf(b, coming); return <li key={b.id} className="cards-row"><div className="cards-head"><div><b>{b.who}{many && ` · ${names.get(b.vehicle_id)}`}</b><small>{range(b)}</small>{b.purpose && <small>{b.purpose}</small>}
    {clash.length > 0 && <small className="car-clash"><TriangleAlert size={14} aria-hidden="true" /> {tr('caruse.clash', { list: clash.slice(0, 3).map(label).join('; ') })}</small>}</div>
    {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('caruse.editNamed', { title: label(b) })} title={tr('caruse.edit')} onClick={() => open(b)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('caruse.deleteNamed', { title: label(b) })} title={tr('caruse.delete')} onClick={() => drop(b)}><Trash2 size={16} /></button></div>}</div>{form?.id === b.id && bookingForm()}</li>; };

  return <section className="panel hub-panel hub-full cards caruse" aria-labelledby="caruse-title"><h2 id="caruse-title"><CalendarClock size={20} aria-hidden="true" /> {tr('caruse.title')}</h2><p>{tr('caruse.help')}</p>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('caruse.migration')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      <ul className="car-now" aria-label={tr('caruse.now')}>{vehicles.map(v => { const state = carNow(list.filter(b => b.vehicle_id === v.id), now); return <li key={v.id} className={state.using.length ? 'busy' : 'free'}><b>{v.name}</b> <span>{state.using.length ? tr(dayOf(state.until) === today ? 'caruse.busy' : 'caruse.busyDay', { who: state.using.map(b => b.who).join(', '), until: until(state.until) }) : tr('caruse.free')}</span>{state.next && <small>{tr('caruse.next', { booking: label(state.next) })}</small>}</li>; })}</ul>
      {writable && (form && !form.id ? bookingForm() : <button type="button" className="btn btn-primary" onClick={() => open(null)}><Plus size={16} /> {tr('caruse.add')}</button>)}
      {coming.length ? <ul className="cards-list">{(all ? coming : coming.slice(0, SHOWN)).map(b => row(b))}</ul> : <p className="muted">{tr('caruse.none')}</p>}
      {!all && coming.length > SHOWN && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('caruse.showAll', { count: coming.length })}</button>}
      {past.length > 0 && <details className="cards-closed"><summary>{tr('caruse.past', { count: past.length })}</summary><ul className="cards-list">{past.slice(0, 40).map(b => row(b, true))}</ul></details>}</>)}
  </section>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.caruse.json).
export default withSection('caruse', CarUseSection);
