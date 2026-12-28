// Turni di lavoro e chi va a prendere i figli (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v113). Funzioni
// pure per app/Shifts.jsx (dentro «Scuola e attività dei figli»), per l'Agenda, la Home e l'avviso della sera.
// - I turni sono un elenco di giorni che ricomincia da capo: 7 caselle la settimana sempre uguale, 14 due settimane che si
//   alternano, 5 un turno che gira. Un giorno diverso dal solito vince sull'elenco. Un turno può finire il giorno dopo.
// - Una persona non è disponibile durante il turno e per il viaggio, prima e dopo. Di chi non ha turni segnati non si sa
//   niente, e non si dice.
// Dalla v122 (giro 20) i turni hanno la loro pagina (app/ShiftsPage.jsx) e in più:
// - roster: i turni cambiano ogni mese e si scrivono giorno per giorno; un giorno non scritto non si sa, non è libero;
// - un giorno può essere ferie, malattia o reperibilità (kind): in reperibilità non si è al lavoro, ma si può essere chiamati;
// - dopo una notte chi dorme fino a una certa ora (sleep_until) non è disponibile fino a quell'ora.
import { addDaysISO } from './dates.mjs';
import { rideParents } from './custody.mjs';
import { studentDay, daysBetween, weekdayOf } from './school.mjs';

export const SHIFT_LIMITS = Object.freeze({ people: 20, slots: 56, weeks: 8, who: 40, label: 60, note: 80, days: 1500, range: 60, margin: 180, horizon: 45 });
export const DAY_KINDS = Object.freeze(['work', 'rest', 'leave', 'sick', 'oncall']);
export const MARGINS = Object.freeze([0, 15, 30, 45, 60, 90, 120]);

const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, SLOT = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const same = (a, b) => clean(a, 60).toLowerCase() === clean(b, 60).toLowerCase();
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
// Le settimane si contano dal lunedì: 7, 14, 21… caselle che cominciano di lunedì.
export const isWeekly = shift => shift.slots.length % 7 === 0 && weekdayOf(shift.starts_on) === 1;

// Il turno di una persona in un giorno: null se i suoi turni non coprono quel giorno; from vuoto se è libera.
export function shiftOn(shift, days = [], iso) {
  if (iso < shift.starts_on || (shift.ends_on && iso > shift.ends_on) || !shift.slots?.length) return null;
  const change = days.find(d => d.shift_id === shift.id && d.on_date === iso) || null, slot = change ? change.slot : shift.slots[daysBetween(shift.starts_on, iso) % shift.slots.length] || '';
  if (!change && shift.roster) return null;
  const [from = '', to = ''] = SLOT.test(slot) ? slot.split('-') : [], kind = change && DAY_KINDS.includes(change.kind) && change.kind !== 'work' ? change.kind : from ? 'work' : 'rest';
  return { from, to, overnight: Boolean(from) && minutes(to) <= minutes(from), change, kind, code: change?.code || '' };
}
// È al lavoro davvero, non soltanto reperibile.
export const works = on => Boolean(on?.from) && on.kind === 'work';
// Una persona a una certa ora: null se non si sa, false se è libera, altrimenti il turno che la tiene occupata.
export function workingAt(shifts = [], days = [], who, iso, time) {
  const mine = shifts.filter(s => same(s.who, who)); let known = false;
  for (const shift of mine) {
    const margin = Number(shift.margin_minutes) || 0, now = minutes(time);
    // Il turno di oggi e quello di notte cominciato ieri.
    for (const [date, back] of [[iso, 0], [addDaysISO(iso, -1), 1440]]) {
      const on = shiftOn(shift, days, date); if (!on) continue; if (!back) known = true;
      if (!works(on) || (back && !on.overnight)) continue;
      const start = minutes(on.from) - back, end = minutes(on.to) + (on.overnight ? 1440 : 0) - back;
      if (now > start - margin && now < end + margin) return { shift, from: on.from, to: on.to };
      // Finita la notte dorme: fino all'ora che ha scritto.
      if (back && shift.sleep_until && now >= end && now < minutes(shift.sleep_until)) return { shift, from: on.from, to: String(shift.sleep_until).slice(0, 5), asleep: true };
    }
  }
  return known ? false : null;
}

// I figli da accompagnare e da prendere fra due giorni, con l'ora in cui bisogna esserci.
export function schoolRuns({ students = [], studentSlots = [], studentRides = [], studentEvents = [], custody = [], custodyDays = [] } = {}, from, to) {
  const out = [], parentOf = rideParents(custody, custodyDays);
  for (let day = from, n = 0; day <= to && n <= SHIFT_LIMITS.horizon; day = addDaysISO(day, 1), n++) for (const student of students) for (const item of studentDay(student, { slots: studentSlots, rides: studentRides, events: studentEvents, parentOf }, day)) {
    if (item.type === 'event') continue;
    if (item.takes && item.time) out.push({ id: `${item.slot.id}-${day}-take`, what: 'take', date: day, time: item.time, who: item.takes, student: student.name, item });
    if (item.collects && item.ends) out.push({ id: `${item.slot.id}-${day}-collect`, what: 'collect', date: day, time: item.ends, who: item.collects, student: student.name, item });
  }
  return out;
}
// Quando chi doveva andare è al lavoro: fino a che ora, e chi (fra quelli con i turni segnati) è libero.
export function shiftConflicts(sources = {}, from, to) {
  const { shifts = [], shiftDays = [] } = sources; if (!shifts.length || !valid(from) || !valid(to)) return [];
  const people = [...new Map(shifts.map(s => [s.who.toLowerCase(), s.who])).values()].sort((a, b) => a.localeCompare(b));
  return schoolRuns(sources, from, to).flatMap(run => {
    const busy = workingAt(shifts, shiftDays, run.who, run.date, run.time); if (!busy) return [];
    return [{ ...run, from: busy.from, until: busy.to, asleep: Boolean(busy.asleep), free: people.filter(p => !same(p, run.who) && workingAt(shifts, shiftDays, p, run.date, run.time) === false) }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.student.localeCompare(b.student));
}
// Chi lavora in un giorno, per la Home e per l'avviso della sera: solo i turni che cambiano (caselle diverse fra loro, o quel
// giorno diverso dal solito). Un orario sempre uguale non è una notizia.
export function shiftNotes(shifts = [], days = [], iso) {
  return shifts.flatMap(shift => {
    const on = shiftOn(shift, days, iso); if (!works(on) || !(on.change || new Set(shift.slots.filter(Boolean)).size > 1)) return [];
    return [{ id: `work-${shift.id}-${iso}`, kind: 'work', sub: on.overnight ? 'night' : 'day', tab: 'shifts', date: iso, title: shift.who, detail: '', time: on.from, until: on.to }];
  }).sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
}
// La settimana di ognuno, per la tabella.
export const shiftWeek = (shifts = [], days = [], monday) => [...shifts].filter(s => s.starts_on <= addDaysISO(monday, 6) && (!s.ends_on || s.ends_on >= monday)).sort((a, b) => a.who.localeCompare(b.who) || a.starts_on.localeCompare(b.starts_on))
  .map(shift => ({ shift, days: Array.from({ length: 7 }, (_, i) => { const date = addDaysISO(monday, i); return { date, on: shiftOn(shift, days, date) }; }) }));

// Controlli prima di salvare: { value } oppure { error } (chiave del testo). Una casella: { from, to } o vuota.
export function slotText({ from = '', to = '' } = {}) {
  if (!from && !to) return { value: '' };
  return TIME.test(from) && TIME.test(to) && from !== to ? { value: `${from}-${to}` } : { error: 'shifts.error.times' };
}
export const slotMinutes = slot => { const { from, to } = slotParts(slot); return from ? (minutes(to) - minutes(from) + 1440) % 1440 || 1440 : 0; };
export const slotParts = slot => { const [from = '', to = ''] = SLOT.test(slot) ? slot.split('-') : []; return { from, to }; };
export function normalizeShift(form = {}) {
  const L = SHIFT_LIMITS, who = clean(form.who, L.who), ends_on = form.ends_on || null, list = (form.slots || []).map(slotText), margin = Number(form.margin_minutes);
  if (!who) return { error: 'shifts.error.who' };
  if (!valid(form.starts_on) || (ends_on && (!valid(ends_on) || ends_on < form.starts_on))) return { error: 'shifts.error.date' };
  if (!list.length || list.length > L.slots || list.some(s => s.error)) return { error: 'shifts.error.times' };
  if (!form.roster && list.every(s => !s.value)) return { error: 'shifts.error.empty' };
  return { value: { who, label: clean(form.label, L.label), starts_on: form.starts_on, ends_on, slots: list.map(s => s.value), margin_minutes: Number.isInteger(margin) && margin >= 0 && margin <= L.margin ? margin : 30 } };
}
// Uno o più giorni diversi dal solito: { value: { dates, slot, note } }.
export function normalizeDays(form = {}) {
  const until = form.until_on || form.on_date, slot = slotText(form.free ? {} : form);
  if (!valid(form.on_date) || !valid(until) || until < form.on_date || daysBetween(form.on_date, until) >= SHIFT_LIMITS.range) return { error: 'shifts.error.range' };
  if (slot.error || (!form.free && !slot.value)) return { error: 'shifts.error.times' };
  return { value: { dates: Array.from({ length: daysBetween(form.on_date, until) + 1 }, (_, i) => addDaysISO(form.on_date, i)), slot: slot.value, note: clean(form.note, SHIFT_LIMITS.note) } };
}
