// Viaggi e valigie (migrate_v100_viaggi_valigie.sql): date, prenotazioni e che cosa mettere in valigia per persona, con
// la lista che si riusa. Funzioni pure: le usano la sezione (app/Trips.jsx), l'Agenda, «Oggi in casa», il calendario e
// l'avviso (lib/trip-alerts.mjs).
import { addDaysISO, alertDate } from './dates.mjs';

export const BOOKING_KINDS = Object.freeze(['train', 'flight', 'bus', 'ferry', 'car', 'hotel', 'activity', 'other']);
export const TRIP_KITS = Object.freeze(['base', 'beach', 'mountain', 'kids', 'work']);
export const TRIP_LIMITS = Object.freeze({ perSpace: 200, bookings: 100, items: 400, title: 100, place: 120, people: 12, person: 60, notes: 1000, item: 80, qty: 99, code: 60, bookingTitle: 120, bookingPlace: 160, bookingNotes: 300, remindDays: 3, days: 366 });
// Molti Paesi fuori dall'Unione europea chiedono un passaporto valido ancora sei mesi: si segnala, non si vieta niente.
export const PASSPORT_MARGIN_DAYS = 183;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const clock = value => (/^([01]\d|2[0-3]):[0-5]\d/.test(String(value ?? '')) ? String(value).slice(0, 5) : null);
const upper = text => text.charAt(0).toLocaleUpperCase('it') + text.slice(1);
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// «next» (deve cominciare), «now» (si è via) o «past».
export const tripState = (trip, today) => (trip.ends_on < today ? 'past' : trip.starts_on <= today ? 'now' : 'next');
export function tripGroups(trips = [], today) {
  const byStart = (a, b) => a.starts_on.localeCompare(b.starts_on) || a.title.localeCompare(b.title);
  return { coming: trips.filter(t => tripState(t, today) !== 'past').sort(byStart), past: trips.filter(t => tripState(t, today) === 'past').sort((a, b) => byStart(b, a)) };
}
export const bookingOrder = (a, b) => a.on_date.localeCompare(b.on_date) || String(a.at_time || '99').localeCompare(String(b.at_time || '99')) || a.title.localeCompare(b.title);

// Nell'Agenda: partenza, ritorno (se è un altro giorno) e prenotazioni, con l'ora.
export function tripEvents(trips = [], bookings = [], from, to) {
  const out = [], inside = on => valid(on) && on >= from && on <= to, known = new Set(trips.map(t => t.id));
  for (const t of trips) {
    if (inside(t.starts_on)) out.push({ id: `${t.id}-start`, sub: 'start', date: t.starts_on, title: t.title, place: t.place || '', time: null });
    if (t.ends_on !== t.starts_on && inside(t.ends_on)) out.push({ id: `${t.id}-end`, sub: 'end', date: t.ends_on, title: t.title, place: '', time: null });
  }
  for (const b of bookings) if (known.has(b.trip_id) && inside(b.on_date)) out.push({ id: `${b.id}-booking`, sub: 'booking', booking: b.kind, date: b.on_date, title: b.title, place: b.place || '', time: clock(b.at_time) });
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')) || a.id.localeCompare(b.id));
}

// La valigia: prima le cose di tutti, poi una parte per persona nell'ordine di chi parte.
export function packing(items = [], people = []) {
  const names = ['', ...people, ...[...new Set(items.map(i => i.who || ''))].filter(who => who && !people.includes(who)).sort((a, b) => a.localeCompare(b))];
  const groups = names.map(who => { const mine = items.filter(i => (i.who || '') === who).sort((a, b) => a.position - b.position || String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.title.localeCompare(b.title)); return { who, items: mine, packed: mine.filter(i => i.packed).length }; }).filter(g => g.items.length);
  return { groups, packed: items.filter(i => i.packed).length, total: items.length };
}
// «3 magliette, costume, 2x calze» → tre voci con la quantità.
export function parseItems(text) {
  return String(text ?? '').split(/[,;\n]+/).map(part => clean(part, 200)).filter(Boolean).map(part => {
    const found = part.match(/^(\d{1,2})\s*(?:[x×]\s*|\s)(.+)$/i), qty = found ? Number(found[1]) : 1;
    return found && qty >= 1 ? { title: upper(clean(found[2], TRIP_LIMITS.item)), qty } : { title: upper(clean(part, TRIP_LIMITS.item)), qty: 1 };
  }).filter(i => i.title);
}
const same = (a, b) => (a.who || '') === (b.who || '') && a.title.toLocaleLowerCase('it') === b.title.toLocaleLowerCase('it');
// Le voci nuove per una valigia: senza quelle che ci sono già, in fondo e ancora da prendere.
export function newItems(wanted = [], existing = [], who) {
  const out = []; let position = existing.reduce((n, i) => Math.max(n, Number(i.position) || 0), -1) + 1;
  for (const i of wanted) {
    const item = { who: clean(who ?? i.who, TRIP_LIMITS.person), title: clean(i.title, TRIP_LIMITS.item), qty: Math.min(TRIP_LIMITS.qty, Math.max(1, Number(i.qty) || 1)) };
    if (!item.title || existing.some(x => same(x, item)) || out.some(x => same(x, item)) || existing.length + out.length >= TRIP_LIMITS.items) continue;
    out.push({ ...item, packed: false, position: Math.min(10000, position++) });
  }
  return out;
}
// La lista di un altro viaggio: chi questa volta non parte resta fuori.
export const itemsToCopy = (items = [], people = []) => items.filter(i => !i.who || !people.length || people.includes(i.who));

// Documenti (lib/family-documents) di chi parte che scadono prima del ritorno; il passaporto anche nei sei mesi dopo.
export function tripDocuments(documents = [], trip) {
  const who = (trip.people || []).map(p => p.toLocaleLowerCase('it')), mine = holder => { const name = String(holder || '').toLocaleLowerCase('it'); return !who.length || who.some(p => name === p || name.split(/\s+/).includes(p) || p.split(/\s+/).includes(name)); };
  return documents.filter(d => valid(d.expires_on) && ['identity_card', 'passport', 'driving_license', 'health_card', 'residence_permit'].includes(d.kind) && mine(d.holder))
    .map(d => ({ ...d, when: d.expires_on <= trip.ends_on ? 'before' : d.kind === 'passport' && d.expires_on < addDaysISO(trip.ends_on, PASSPORT_MARGIN_DAYS) ? 'margin' : null })).filter(d => d.when)
    .sort((a, b) => a.expires_on.localeCompare(b.expires_on));
}

// Avvisi di oggi: tre giorni e un giorno prima della partenza, con quello che manca. event_date è la data dell'avviso: se
// un giro salta si recupera, e non parte mai due volte.
export function pendingTrips(trips = [], today) {
  const out = [];
  for (const trip of trips) {
    if (!trip.remind || !valid(trip.starts_on) || trip.starts_on < today) continue;
    const due = alertDate(trip.starts_on, TRIP_LIMITS.remindDays, today);
    if (due) out.push({ trip, event_date: due, days: daysTo(today, trip.starts_on) });
  }
  return out;
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export const parsePeople = text => { const out = []; for (const name of String(text ?? '').split(/[,;\n]+/).map(n => clean(n, TRIP_LIMITS.person)).filter(Boolean)) if (!out.some(p => p.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) out.push(name); return out; };
export function normalizeTrip(form = {}) {
  const title = clean(form.title, TRIP_LIMITS.title), starts_on = form.starts_on || null, ends_on = form.ends_on || starts_on, people = Array.isArray(form.people) ? form.people : parsePeople(form.people);
  if (title.length < 2) return { error: 'trips.error.title' };
  if (!valid(starts_on) || !valid(ends_on)) return { error: 'trips.error.dates' };
  if (ends_on < starts_on || daysTo(starts_on, ends_on) > TRIP_LIMITS.days) return { error: 'trips.error.order' };
  if (people.length > TRIP_LIMITS.people) return { error: 'trips.error.people' };
  return { value: { title, place: clean(form.place, TRIP_LIMITS.place), starts_on, ends_on, people, remind: form.remind !== false, notes: clean(form.notes, TRIP_LIMITS.notes) } };
}
export function normalizeBooking(form = {}) {
  const title = clean(form.title, TRIP_LIMITS.bookingTitle), on_date = form.on_date || null, until_on = form.until_on || null, at_time = String(form.at_time ?? '').trim() ? clock(form.at_time) : null;
  if (title.length < 2) return { error: 'trips.error.bookingTitle' };
  if (!valid(on_date) || (until_on && !valid(until_on)) || (String(form.at_time ?? '').trim() && !at_time)) return { error: 'trips.error.dates' };
  if (until_on && until_on < on_date) return { error: 'trips.error.order' };
  return { value: { kind: BOOKING_KINDS.includes(form.kind) ? form.kind : 'other', title, on_date, at_time, until_on, code: clean(form.code, TRIP_LIMITS.code), place: clean(form.place, TRIP_LIMITS.bookingPlace), notes: clean(form.notes, TRIP_LIMITS.bookingNotes) } };
}
