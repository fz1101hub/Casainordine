// Assistenza a un familiare (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v118). Funzioni pure per app/Care.jsx,
// l'Agenda, la Home e l'avviso della sera: chi va da un genitore anziano, quando, che cosa portare e com'è andata.
// - Le visite fisse tornano ogni settimana, o una settimana sì e una no contando da quella in cui cominciano.
// - Una visita scritta per un giorno vince su quella fissa: cambia chi va, si salta, o si segna fatta con il diario.
// - Se chi deve andare è al lavoro (lib/shifts.mjs) o non c'è nessuno, si dice prima.
import { addDaysISO } from './dates.mjs';
import { daysBetween, mondayOf, weekdayOf } from './school.mjs';
import { workingAt } from './shifts.mjs';

export const CARE_LIMITS = Object.freeze({ people: 10, slots: 60, items: 300, visits: 5000, name: 40, address: 160, phone: 40, doctor: 120, notes: 500, who: 40, what: 120, title: 120, diary: 1000, days: 14, recent: 30, horizon: 400 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Il diario tiene gli a capo.
const text = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const hour = value => (value ? String(value).slice(0, 5) : '');
const byTime = (a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || a.who.localeCompare(b.who);

export const slotFalls = (slot, iso) => iso >= slot.start_on && (!slot.until_on || iso <= slot.until_on) && weekdayOf(iso) === Number(slot.weekday)
  && (Number(slot.every_weeks) !== 2 || Math.round(daysBetween(mondayOf(slot.start_on), mondayOf(iso)) / 7) % 2 === 0);
// Le visite di una persona fra due giorni, fisse e in più: { id, date, time, who, what, state, slot, visit }.
export function visitsBetween(careId, { slots = [], visits = [] } = {}, from, to) {
  const out = [], mine = slots.filter(s => s.care_id === careId), written = visits.filter(v => v.care_id === careId);
  for (let day = from, n = 0; day <= to && n <= CARE_LIMITS.horizon; day = addDaysISO(day, 1), n++) for (const slot of mine) {
    if (!slotFalls(slot, day)) continue;
    const visit = written.find(v => v.care_slot_id === slot.id && v.on_date === day) || null;
    out.push({ id: visit?.id || `${slot.id}-${day}`, date: day, time: hour(visit ? visit.at_time : slot.at_time), who: visit ? visit.who : slot.who, what: visit ? visit.what : slot.what, state: visit?.state || 'open', slot, visit });
  }
  const shown = new Set(out.map(x => x.visit?.id).filter(Boolean));
  for (const v of written) if (!shown.has(v.id) && v.on_date >= from && v.on_date <= to) out.push({ id: v.id, date: v.on_date, time: hour(v.at_time), who: v.who, what: v.what, state: v.state, slot: null, visit: v });
  return out.sort(byTime);
}
// Che cosa non va in una visita ancora da fare: nobody, busy (con l'ora in cui chi va finisce di lavorare), oppure null.
export function visitProblem(visit, { shifts = [], shiftDays = [] } = {}) {
  if (visit.state !== 'open') return null; if (!visit.who) return { what: 'nobody' };
  const busy = visit.time ? workingAt(shifts, shiftDays, visit.who, visit.date, visit.time) : null; return busy ? { what: 'busy', until: busy.to } : null;
}
// Per l'Agenda: una visita da fare al giorno indicato; sub: visit, nobody, busy.
export function careEvents({ carePeople = [], careSlots = [], careVisits = [], shifts = [], shiftDays = [] } = {}, from, to) {
  return carePeople.flatMap(p => visitsBetween(p.id, { slots: careSlots, visits: careVisits }, from, to).filter(v => v.state === 'open').map(v => { const problem = visitProblem(v, { shifts, shiftDays });
    return { id: v.id, date: v.date, time: v.time || null, title: p.name, who: v.who, what: v.what, sub: problem?.what || 'visit', until: problem?.until || '' }; })).sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99').localeCompare(String(b.time || '99')));
}
// Il diario: le visite fatte, dalla più recente. E quante ne ha fatte ognuno negli ultimi trenta giorni.
export const diary = (careId, visits = []) => visits.filter(v => v.care_id === careId && v.state === 'done').sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.at_time || '').localeCompare(String(a.at_time || '')));
export function shares(careId, visits = [], today) {
  const from = addDaysISO(today, -CARE_LIMITS.recent + 1), count = new Map();
  for (const v of diary(careId, visits)) if (v.who && v.on_date >= from && v.on_date <= today) { const key = v.who.toLowerCase(); count.set(key, { who: count.get(key)?.who || v.who, n: (count.get(key)?.n || 0) + 1 }); }
  return [...count.values()].sort((a, b) => b.n - a.n || a.who.localeCompare(b.who));
}
// L'ultima volta che qualcuno è andato: da quanti giorni, o null.
export const daysAlone = (careId, visits = [], today) => { const last = diary(careId, visits).find(v => v.on_date <= today); return last ? daysBetween(last.on_date, today) : null; };
export const knownHelpers = (slots = [], visits = [], shifts = []) => [...slots, ...visits, ...shifts].map(x => x.who).filter((who, i, all) => who && all.findIndex(x => x && x.toLowerCase() === who.toLowerCase()) === i).sort((a, b) => a.localeCompare(b));

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizePerson(form = {}) {
  const L = CARE_LIMITS, name = clean(form.name, L.name); if (!name) return { error: 'care.error.name' };
  return { value: { name, address: clean(form.address, L.address), phone: clean(form.phone, L.phone), doctor: clean(form.doctor, L.doctor), notes: text(form.notes, L.notes) } };
}
export function normalizeSlot(form = {}, { today } = {}) {
  const L = CARE_LIMITS, weekday = Number(form.weekday), start_on = form.start_on || today, until_on = form.until_on || null, at_time = form.at_time || null;
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return { error: 'care.error.day' };
  if (at_time && !TIME.test(hour(at_time))) return { error: 'care.error.time' };
  if (!valid(start_on) || (until_on && (!valid(until_on) || until_on < start_on))) return { error: 'care.error.date' };
  return { value: { weekday, at_time: at_time ? hour(at_time) : null, who: clean(form.who, L.who), what: clean(form.what, L.what), every_weeks: Number(form.every_weeks) === 2 ? 2 : 1, start_on, until_on } };
}
export function normalizeVisit(form = {}) {
  const L = CARE_LIMITS, at_time = form.at_time || null;
  if (!valid(form.on_date)) return { error: 'care.error.date' };
  if (at_time && !TIME.test(hour(at_time))) return { error: 'care.error.time' };
  const state = ['open', 'done', 'skipped'].includes(form.state) ? form.state : 'open', who = clean(form.who, L.who); if (state === 'done' && !who) return { error: 'care.error.who' };
  return { value: { on_date: form.on_date, at_time: at_time ? hour(at_time) : null, who, what: clean(form.what, L.what), state, diary: text(form.diary, L.diary) } };
}
// «pannolini, latte; lampadina»: più cose insieme, senza ripetere quelle ancora da portare.
export function newItems(value, existing = []) {
  const there = new Set(existing.filter(i => !i.done_on).map(i => i.title.toLowerCase())), out = [];
  for (const part of String(value || '').split(/[,;\n]+/)) { const title = clean(part, CARE_LIMITS.title); if (title && !there.has(title.toLowerCase())) { there.add(title.toLowerCase()); out.push({ title }); } } return out;
}
