'use client';
// Viaggi e valigie (scelta dell'utente del 26 dicembre 2026, giro 15; migrate_v100): date, prenotazioni e la valigia di
// ognuno, con la lista che si riusa al viaggio dopo. I calcoli sono in lib/trips.mjs; l'avviso prima della partenza lo
// manda lib/trip-alerts.mjs. Le prenotazioni e la valigia di un viaggio si leggono quando lo si apre.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Bus, Car, ChevronDown, Copy, FileWarning, Hotel, House, Info, Luggage, MapPin, Pencil, Plane, Plus, RotateCcw, Ship, Shirt, Ticket, TrainFront, Trash2 } from 'lucide-react';
import { Stickies, hasStickies, useStickies } from './Stickies';
import { useLanguage, LoadProblem, useSection, withSection } from './LanguageProvider';
import { useSizes } from './use-sizes';
import { peopleSizes } from '../lib/sizes.mjs';
import { readFailed } from './read-state';
import { askConfirm } from './ConfirmDialog';
import { friendlyError } from '../lib/friendly-error.mjs';
import { todayRome } from '../lib/dates.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { notifyDeleted } from './use-undo-delete';
import { BOOKING_KINDS, TRIP_KITS, TRIP_LIMITS, bookingOrder, daysTo, itemsToCopy, newItems, normalizeBooking, normalizeTrip, packing, parseItems, tripDocuments, tripGroups, tripState } from '../lib/trips.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const ICONS = { train: TrainFront, flight: Plane, bus: Bus, ferry: Ship, car: Car, hotel: Hotel, activity: Ticket, other: Ticket };
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const EMPTY = { bookings: [], items: [] };

function Field({ label, children }) { return <label className="extra-field">{label}{children}</label>; }

function TripsSection({ client, demo, user, homeId, canWrite, members = [], former = [], onNotify = () => {}, onNavigate = () => {} }) {
  const { t: tr, date } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest(), base = useId();
  const [trips, setTrips] = useState([]), [details, setDetails] = useState({}), [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(!demo), [missing, setMissing] = useState(null), [working, setWorking] = useState(false);
  const [open, setOpen] = useState(null), [form, setForm] = useState(null), [booking, setBooking] = useState(null), [item, setItem] = useState(null), [quick, setQuick] = useState({ text: '', who: '' });
  const today = todayRome(), writable = demo || canWrite;
  const day = (iso, options = { weekday: 'short', day: 'numeric', month: 'short' }) => date(iso, options), full = iso => day(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  // Foglietti attaccati a un viaggio (app/Stickies.jsx).
  const stickies = useStickies({ client, demo, user, homeId, canWrite, members, former, about: 'trip', onNotify });
  const failed = error => { if (error) onNotify(friendlyError(error, tr), { error: true }); return Boolean(error); };

  const loadTrip = useCallback(async id => {
    if (demo || !client) return null;
    const read = table => selectAll(count => client.from(table).select('*', count ? { count: 'exact' } : undefined).eq('trip_id', id).order('id'));
    const [bookings, items] = await Promise.all([read('home_trip_bookings'), read('home_trip_items')]), error = bookings.error || items.error;
    if (error) { notifyNow(friendlyError(error, trNow), { error: true }); setDetails(d => ({ ...d, [id]: d[id] || 'failed' })); return null; }
    const next = { bookings: bookings.data || [], items: items.data || [] };
    setDetails(d => ({ ...d, [id]: next }));
    return next;
  }, [client, demo, notifyNow, trNow]);
  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setLoading(false); return; }
    setLoading(true);
    const scope = q => (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null));
    const [{ data, error }, docs] = await Promise.all([selectAll(count => scope(client.from('home_trips').select('*', count ? { count: 'exact' } : undefined)).order('id')),
      scope(client.from('family_documents').select('id,holder,kind,label,expires_on')).not('expires_on', 'is', null).order('id').limit(500)]);
    if (!fresh()) return;
    setLoading(false);
    if (error) { if (MISSING_TABLE.has(error.code)) setMissing(true); else { setMissing(readFailed); notifyNow(friendlyError(error, trNow), { error: true }); } return; }
    // I documenti servono solo per un avviso in più: se non si leggono, manca quello.
    setMissing(false); setTrips(data || []); setDocuments(docs.data || []);
    const first = tripGroups(data || [], todayRome()).coming[0];
    if (first) { setOpen(o => o || first.id); loadTrip(first.id); }
  }, [client, demo, homeId, user?.id, beginLoad, loadTrip, notifyNow, trNow]);
  useEffect(() => { setMissing(null); setTrips([]); setDetails({}); setOpen(null); setForm(null); setBooking(null); setItem(null); load(); }, [load]);

  const groups = useMemo(() => tripGroups(trips, today), [trips, today]);
  // Le taglie di un bambino che cresce, vecchie di mesi: meglio provare i vestiti prima di metterli in valigia.
  const known = useSizes({ client, demo, user, homeId, on: groups.coming.length > 0 }), sizeTexts = useSection(known.length ? 'sizes' : null);
  const outgrown = trip => (sizeTexts ? peopleSizes(known, today).filter(p => p.check && (trip.people || []).some(who => who.trim().toLowerCase() === p.who.toLowerCase())).map(p => p.who) : []);
  const toggle = id => { setForm(null); setBooking(null); setItem(null); setQuick({ text: '', who: '' }); if (open === id) { setOpen(null); return; } setOpen(id); if (!details[id] || details[id] === 'failed') loadTrip(id); };
  const change = (id, key, fn) => setDetails(d => ({ ...d, [id]: { ...(d[id] && d[id] !== 'failed' ? d[id] : EMPTY), [key]: fn((d[id] && d[id] !== 'failed' ? d[id] : EMPTY)[key]) } }));
  const put = row => rows => (rows.some(x => x.id === row.id) ? rows.map(x => (x.id === row.id ? row : x)) : [...rows, row]);
  async function saving(work) { if (!writable || working) return; setWorking(true); try { await work(); } finally { setWorking(false); } }
  async function write(table, id, value, extra, old) {
    if (demo) return { data: { ...(id ? old : { id: uid(), created_at: new Date().toISOString() }), ...extra, ...value } };
    return id ? client.from(table).update(value).eq('id', id).select('*').single() : client.from(table).insert({ ...value, ...extra }).select('*').single();
  }
  const saveTrip = event => { event.preventDefault(); saving(async () => {
    const result = normalizeTrip(form);
    if (result.error) { onNotify(tr(result.error, { max: TRIP_LIMITS.people }), { error: true }); return; }
    if (!form.id && trips.length >= TRIP_LIMITS.perSpace) { onNotify(tr('trips.error.limit'), { error: true }); return; }
    const { data: row, error } = await write('home_trips', form.id, result.value, form.id ? {} : { user_id: user?.id, home_id: homeId || null }, trips.find(t => t.id === form.id));
    if (failed(error)) return;
    setTrips(put(row)); setForm(null); if (!form.id) { setOpen(row.id); setDetails(d => ({ ...d, [row.id]: EMPTY })); }
    onNotify(tr('trips.saved', { title: row.title }));
  }); };
  const saveBooking = (event, trip) => { event.preventDefault(); saving(async () => {
    const result = normalizeBooking(booking), all = details[trip.id]?.bookings || [];
    if (result.error) { onNotify(tr(result.error), { error: true }); return; }
    if (!booking.id && all.length >= TRIP_LIMITS.bookings) { onNotify(tr('trips.error.bookings'), { error: true }); return; }
    const { data: row, error } = await write('home_trip_bookings', booking.id, result.value, booking.id ? {} : { trip_id: trip.id }, all.find(b => b.id === booking.id));
    if (failed(error)) return;
    change(trip.id, 'bookings', put(row)); setBooking(null); onNotify(tr('trips.saved', { title: row.title }));
  }); };
  // Più cose insieme: «3 magliette, costume». Quelle che ci sono già non si ripetono.
  async function addItems(trip, wanted, who) {
    const existing = details[trip.id]?.items || [], rows = newItems(wanted, existing, who);
    if (!rows.length) { onNotify(tr(existing.length >= TRIP_LIMITS.items ? 'trips.error.items' : 'trips.nothingNew'), { error: existing.length >= TRIP_LIMITS.items }); return false; }
    const { data, error } = demo ? { data: rows.map(r => ({ ...r, id: uid(), trip_id: trip.id })) } : await client.from('home_trip_items').insert(rows.map(r => ({ ...r, trip_id: trip.id }))).select('*');
    if (failed(error)) return false;
    change(trip.id, 'items', all => [...all, ...(data || [])]); onNotify(tr('trips.added', { count: rows.length }));
    return true;
  }
  const quickAdd = (event, trip) => { event.preventDefault(); saving(async () => { if (await addItems(trip, parseItems(quick.text), quick.who)) setQuick(q => ({ ...q, text: '' })); }); };
  const copyFrom = (trip, id) => saving(async () => { const other = details[id] && details[id] !== 'failed' ? details[id] : await loadTrip(id); if (other) await addItems(trip, itemsToCopy(other.items, trip.people)); });
  const saveItem = (event, trip) => { event.preventDefault(); saving(async () => {
    const [value] = newItems([{ title: item.title, qty: item.qty }], [], item.who);
    if (!value) { onNotify(tr('trips.error.item'), { error: true }); return; }
    const { data: row, error } = await write('home_trip_items', item.id, { title: value.title, qty: value.qty, who: value.who }, {}, details[trip.id].items.find(i => i.id === item.id));
    if (failed(error)) return;
    change(trip.id, 'items', put(row)); setItem(null);
  }); };
  // La spunta si vede subito; se non si salva torna com'era.
  async function tick(trip, row) {
    if (!writable) return;
    const next = { ...row, packed: !row.packed };
    change(trip.id, 'items', put(next));
    if (demo) return;
    const { data, error } = await client.from('home_trip_items').update({ packed: next.packed }).eq('id', row.id).select('id');
    if (error || !data?.length) { change(trip.id, 'items', put(row)); onNotify(error ? friendlyError(error, tr) : tr('trips.changed'), { error: true }); if (!error) loadTrip(trip.id); }
  }
  const unpackAll = async trip => {
    if (!(await askConfirm(tr('trips.resetConfirm'), { confirmLabel: tr('trips.reset') }))) return;
    saving(async () => { if (!demo && failed((await client.from('home_trip_items').update({ packed: false }).eq('trip_id', trip.id).eq('packed', true)).error)) return; change(trip.id, 'items', rows => rows.map(r => ({ ...r, packed: false }))); });
  };
  async function remove(table, key, row, trip, ask = true) {
    if (!writable || (ask && !(await askConfirm(tr(key ? 'trips.deleteConfirm' : 'trips.deleteTripConfirm', { title: row.title }), { danger: true, confirmLabel: tr('trips.delete') })))) return;
    if (!demo && failed((await client.from(table).delete().eq('id', row.id)).error)) return;
    const before = [trips, details];
    if (key) change(trip.id, key, rows => rows.filter(x => x.id !== row.id)); else { setTrips(all => all.filter(t => t.id !== row.id)); setOpen(null); setDetails(d => { const { [row.id]: _, ...rest } = d; return rest; }); }
    setForm(null); setBooking(null); setItem(null);
    await notifyDeleted({ client, demo, table, id: row.id, title: row.title, message: tr('trips.deleted', { title: row.title }), tr, onNotify, reload: () => (key ? loadTrip(trip.id) : load()), restore: () => { setTrips(before[0]); setDetails(before[1]); } });
  }
  async function copyCode(code) { try { await navigator.clipboard.writeText(code); onNotify(tr('trips.copied', { code })); } catch { onNotify(tr('trips.notCopied'), { error: true }); } }

  const set = patch => setForm(f => ({ ...f, ...patch })), setB = patch => setBooking(b => ({ ...b, ...patch }));
  const edit = t => { setBooking(null); setItem(null); setForm({ id: t.id, title: t.title, place: t.place || '', starts_on: t.starts_on, ends_on: t.ends_on, people: (t.people || []).join(', '), remind: t.remind !== false, notes: t.notes || '' }); };
  const tripForm = () => <form className="extra-form cards-form" onSubmit={saveTrip}><h3>{tr(form.id ? 'trips.editTitle' : 'trips.add')}</h3>
    <div className="extra-row"><Field label={tr('trips.title')}><input required minLength={2} maxLength={TRIP_LIMITS.title} value={form.title} placeholder={tr('trips.titlePlaceholder')} onChange={e => set({ title: e.target.value })} /></Field>
      <Field label={tr('trips.place')}><input maxLength={TRIP_LIMITS.place} value={form.place} onChange={e => set({ place: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('trips.starts')}><input type="date" required value={form.starts_on} onChange={e => set({ starts_on: e.target.value, ...(form.ends_on && form.ends_on < e.target.value ? { ends_on: e.target.value } : {}) })} /></Field>
      <Field label={tr('trips.ends')}><input type="date" required min={form.starts_on || undefined} value={form.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field></div>
    <Field label={tr('trips.people')}><input maxLength={740} value={form.people} placeholder={tr('trips.peoplePlaceholder')} onChange={e => set({ people: e.target.value })} /></Field>
    <small className="muted">{tr('trips.peopleHelp')}</small>
    <Field label={tr('trips.notes')}><textarea rows={2} maxLength={TRIP_LIMITS.notes} value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <label className="extra-toggle"><input type="checkbox" checked={form.remind} onChange={e => set({ remind: e.target.checked })} /> {tr('trips.remind')}</label>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('trips.save')}</button><button type="button" className="btn btn-soft" onClick={() => setForm(null)}>{tr('trips.cancel')}</button></div></form>;
  const bookingForm = trip => <form className="extra-form cards-form" onSubmit={e => saveBooking(e, trip)}>
    <div className="extra-row"><Field label={tr('trips.kind')}><select value={booking.kind} onChange={e => setB({ kind: e.target.value })}>{BOOKING_KINDS.map(k => <option key={k} value={k}>{tr('trips.kind.' + k)}</option>)}</select></Field>
      <Field label={tr('trips.bookingTitle')}><input required minLength={2} maxLength={TRIP_LIMITS.bookingTitle} value={booking.title} onChange={e => setB({ title: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('trips.day')}><input type="date" required value={booking.on_date} onChange={e => setB({ on_date: e.target.value })} /></Field><Field label={tr('trips.time')}><input type="time" value={booking.at_time} onChange={e => setB({ at_time: e.target.value })} /></Field></div>
    <div className="extra-row"><Field label={tr('trips.until')}><input type="date" min={booking.on_date || undefined} value={booking.until_on} onChange={e => setB({ until_on: e.target.value })} /></Field><Field label={tr('trips.code')}><input maxLength={TRIP_LIMITS.code} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={booking.code} onChange={e => setB({ code: e.target.value })} /></Field></div>
    <Field label={tr('trips.where')}><input maxLength={TRIP_LIMITS.bookingPlace} value={booking.place} onChange={e => setB({ place: e.target.value })} /></Field>
    <Field label={tr('trips.notes')}><input maxLength={TRIP_LIMITS.bookingNotes} value={booking.notes} onChange={e => setB({ notes: e.target.value })} /></Field>
    <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('trips.save')}</button><button type="button" className="btn btn-soft" onClick={() => setBooking(null)}>{tr('trips.cancel')}</button></div></form>;
  const bookings = (trip, list) => <section aria-labelledby={`${base}-b-${trip.id}`}><h3 id={`${base}-b-${trip.id}`}><Ticket size={17} /> {tr('trips.bookings')}</h3>
    {list.length ? <ul className="cards-list">{[...list].sort(bookingOrder).map(b => { const Icon = ICONS[b.kind] || Ticket; return <li key={b.id} className="cards-row"><div className="cards-head"><div><b><Icon size={15} aria-hidden="true" /> {b.title}</b>
      <small>{[tr('trips.kind.' + b.kind), b.until_on && b.until_on !== b.on_date ? tr('trips.range', { from: day(b.on_date), to: day(b.until_on) }) : day(b.on_date), b.at_time ? String(b.at_time).slice(0, 5) : ''].filter(Boolean).join(' · ')}</small>
      {b.place && <small><MapPin size={12} aria-hidden="true" /> {b.place}</small>}
      {b.code && <small className="trip-code">{tr('trips.codeIs', { code: b.code })} <button type="button" className="icon-button" aria-label={tr('trips.copyNamed', { title: b.title })} title={tr('trips.copy')} onClick={() => copyCode(b.code)}><Copy size={14} /></button></small>}{b.notes && <small>{b.notes}</small>}</div>
      {writable && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('trips.editNamed', { title: b.title })} title={tr('trips.edit')} onClick={() => { setForm(null); setBooking({ id: b.id, kind: b.kind, title: b.title, on_date: b.on_date, at_time: b.at_time ? String(b.at_time).slice(0, 5) : '', until_on: b.until_on || '', code: b.code || '', place: b.place || '', notes: b.notes || '' }); }}><Pencil size={16} /></button>
        <button type="button" className="icon-button danger" aria-label={tr('trips.deleteNamed', { title: b.title })} title={tr('trips.delete')} onClick={() => remove('home_trip_bookings', 'bookings', b, trip)}><Trash2 size={16} /></button></div>}</div>{booking?.id === b.id && bookingForm(trip)}</li>; })}</ul> : <p className="muted">{tr('trips.noBookings')}</p>}
    {writable && (booking && !booking.id ? bookingForm(trip) : <button type="button" className="btn btn-soft" onClick={() => { setForm(null); setBooking({ id: null, kind: 'train', title: '', on_date: trip.starts_on, at_time: '', until_on: '', code: '', place: '', notes: '' }); }}><Plus size={15} /> {tr('trips.addBooking')}</button>)}</section>;
  const luggage = (trip, list) => {
    const people = trip.people || [], bag = packing(list, people), others = trips.filter(t => t.id !== trip.id).sort((a, b) => b.starts_on.localeCompare(a.starts_on)).slice(0, 30), whoSelect = (value, onChange) => <select value={value} onChange={e => onChange(e.target.value)}><option value="">{tr('trips.everyone')}</option>{people.map(p => <option key={p} value={p}>{p}</option>)}</select>;
    return <section aria-labelledby={`${base}-i-${trip.id}`}><h3 id={`${base}-i-${trip.id}`}><Luggage size={17} /> {tr('trips.luggage')}</h3>
      {bag.total > 0 && <><p className="trip-progress">{bag.packed === bag.total ? tr('trips.ready') : tr('trips.progress', { packed: bag.packed, total: bag.total })}</p><progress max={bag.total} value={bag.packed} aria-label={tr('trips.luggage')} /></>}
      {tripState(trip, today) !== 'past' && outgrown(trip).length > 0 && <div className="informative trip-sizes"><Shirt size={17} /><p>{tr('sizes.trip', { names: outgrown(trip).join(', ') })} <button type="button" className="text-link" onClick={() => onNavigate('sizes')}>{tr('sizes.tripOpen')}</button></p></div>}
      {bag.groups.map(g => <div key={g.who} className="trip-who"><h4>{g.who || tr('trips.everyone')} <span>{g.packed}/{g.items.length}</span></h4><ul>{g.items.map(i => <li key={i.id}>{item?.id === i.id
        ? <form className="extra-form trip-item-form" onSubmit={e => saveItem(e, trip)}><Field label={tr('trips.item')}><input required maxLength={TRIP_LIMITS.item} value={item.title} onChange={e => setItem(x => ({ ...x, title: e.target.value }))} /></Field>
          <div className="extra-row"><Field label={tr('trips.qty')}><input type="number" min={1} max={TRIP_LIMITS.qty} required value={item.qty} onChange={e => setItem(x => ({ ...x, qty: e.target.value }))} /></Field><Field label={tr('trips.who')}>{whoSelect(item.who, who => setItem(x => ({ ...x, who })))}</Field></div>
          <div className="extra-buttons"><button className="btn btn-primary" disabled={working}>{tr('trips.save')}</button><button type="button" className="btn btn-soft" onClick={() => setItem(null)}>{tr('trips.cancel')}</button></div></form>
        : <><label className={i.packed ? 'packed' : ''}><input type="checkbox" checked={i.packed} disabled={!writable} onChange={() => tick(trip, i)} /> <span>{i.title}{i.qty > 1 && ` × ${i.qty}`}</span></label>
          {writable && <span className="trip-item-actions"><button type="button" className="icon-button" aria-label={tr('trips.editNamed', { title: i.title })} title={tr('trips.edit')} onClick={() => { setBooking(null); setItem({ id: i.id, title: i.title, qty: i.qty, who: i.who || '' }); }}><Pencil size={14} /></button><button type="button" className="icon-button danger" aria-label={tr('trips.deleteNamed', { title: i.title })} title={tr('trips.delete')} onClick={() => remove('home_trip_items', 'items', i, trip, false)}><Trash2 size={14} /></button></span>}</>}</li>)}</ul></div>)}
      {!bag.total && <p className="muted">{tr('trips.noItems')}</p>}
      {writable && <><form className="extra-form cards-form" onSubmit={e => quickAdd(e, trip)}><Field label={tr('trips.addItems')}><input required maxLength={1000} value={quick.text} placeholder={tr('trips.itemsPlaceholder')} onChange={e => setQuick(q => ({ ...q, text: e.target.value }))} /></Field>
        <div className="extra-row"><Field label={tr('trips.who')}>{whoSelect(quick.who, who => setQuick(q => ({ ...q, who })))}</Field><button className="btn btn-primary" disabled={working}><Plus size={15} /> {tr('trips.addButton')}</button></div>
        <div className="trip-kits" role="group" aria-label={tr('trips.kits')}><small className="muted">{tr('trips.kits')}</small>{TRIP_KITS.map(k => <button key={k} type="button" className="btn btn-soft" disabled={working} onClick={() => saving(() => addItems(trip, parseItems(tr(`trips.kit.${k}.items`)), quick.who))}>{tr('trips.kit.' + k)}</button>)}</div>
        {others.length > 0 && <Field label={tr('trips.copyList')}><select value="" disabled={working} onChange={e => { if (e.target.value) copyFrom(trip, e.target.value); }}><option value="">{tr('trips.copyChoose')}</option>{others.map(t => <option key={t.id} value={t.id}>{t.title} · {full(t.starts_on)}</option>)}</select></Field>}</form>
        {bag.packed > 0 && <button type="button" className="btn btn-soft" disabled={working} onClick={() => unpackAll(trip)}><RotateCcw size={15} /> {tr('trips.reset')}</button>}</>}</section>;
  };
  const countdown = t => { const state = tripState(t, today), days = daysTo(today, t.starts_on); return state === 'now' ? tr('trips.now') : state === 'past' ? '' : days === 1 ? tr('trips.tomorrow') : tr('trips.in', { count: days }); };
  const panel = t => {
    const shown = open === t.id, detail = details[t.id], docs = shown && tripState(t, today) !== 'past' ? tripDocuments(documents, t) : [];
    return <li key={t.id} className="panel extra-panel trip"><div className="cards-head"><div><h2><button type="button" className="trip-toggle" aria-expanded={shown} onClick={() => toggle(t.id)}><Luggage size={19} aria-hidden="true" /> {t.title} <ChevronDown size={17} aria-hidden="true" /></button></h2>
      <small>{[t.place, t.starts_on === t.ends_on ? full(t.starts_on) : tr('trips.range', { from: day(t.starts_on), to: full(t.ends_on) }), (t.people || []).join(', ')].filter(Boolean).join(' · ')}</small>
      {countdown(t) && <small><span className="extra-pill cards-soon">{countdown(t)}</span></small>}{shown && t.notes && <small className="trip-notes">{t.notes}</small>}</div>
      {writable && shown && <div className="extra-buttons"><button type="button" className="icon-button" aria-label={tr('trips.editNamed', { title: t.title })} title={tr('trips.edit')} onClick={() => edit(t)}><Pencil size={16} /></button><button type="button" className="icon-button danger" aria-label={tr('trips.deleteNamed', { title: t.title })} title={tr('trips.delete')} onClick={() => remove('home_trips', null, t)}><Trash2 size={16} /></button></div>}</div>
      {form?.id === t.id && tripForm()}
      {(shown || hasStickies(stickies, { about: 'trip', id: t.id })) && <Stickies stickies={stickies} about="trip" id={t.id} label={t.title} name={t.title} button={shown} />}
      {docs.length > 0 && <div className="informative trip-docs"><FileWarning size={17} /><div><p>{tr('trips.docs')}</p><ul>{docs.map(d => <li key={d.id}>{tr(d.when === 'before' ? 'trips.docBefore' : 'trips.docMargin', { what: [d.label || tr('trips.doc.' + d.kind), d.holder].filter(Boolean).join(', '), date: full(d.expires_on) })}</li>)}</ul></div></div>}
      {shown && (detail === 'failed' ? <LoadProblem text="general.readFailed" onRetry={() => loadTrip(t.id)} /> : detail || demo ? <><div className="trip-body">{luggage(t, (detail || EMPTY).items)}{bookings(t, (detail || EMPTY).bookings)}</div>
        {tripState(t, today) === 'next' && <button type="button" className="text-link" onClick={() => onNavigate('vacation')}><House size={15} /> {tr('trips.prepareHome')}</button>}</> : <p className="muted">{tr('general.loading')}</p>)}</li>;
  };

  return <div className="extra-main cards trips">
    <div className="page-heading"><div><div className="eyebrow">{tr('trips.eyebrow')}</div><h1>{tr('nav.trips')}</h1><p>{tr('trips.help')}</p></div>
      {writable && !missing && !loading && !(form && !form.id) && <div className="heading-actions"><button type="button" className="btn btn-primary" onClick={() => { setBooking(null); setItem(null); setForm({ id: null, title: '', place: '', starts_on: '', ends_on: '', people: (groups.coming[0] || groups.past[0])?.people?.join(', ') || '', remind: true, notes: '' }); }}><Plus size={17} /> {tr('trips.add')}</button></div>}</div>
    {missing === 'failed' && <LoadProblem text="general.readFailed" onRetry={load} />}
    {missing === true && <div className="informative"><Info size={17} /><p>{tr('trips.migration')}</p></div>}
    {demo && <div className="informative"><Info size={17} /><p>{tr('trips.demo')}</p></div>}
    {!missing && (loading ? <p className="muted">{tr('general.loading')}</p> : <>
      {form && !form.id && <section className="panel extra-panel">{tripForm()}</section>}
      {groups.coming.length ? <ul className="trip-list">{groups.coming.map(panel)}</ul> : !(form && !form.id) && <section className="panel extra-panel"><p className="muted">{tr('trips.none')}</p></section>}
      {groups.past.length > 0 && <details className="cards-closed"><summary>{tr('trips.past', { count: groups.past.length })}</summary><ul className="trip-list">{groups.past.map(panel)}</ul></details>}</>)}
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.trips.json).
export default withSection('trips', TripsSection);
