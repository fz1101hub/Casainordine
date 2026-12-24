// Raccolta differenziata (migrate_v79_differenziata.sql): ritiri per tipo di rifiuto, giorni speciali
// e calendario dei prossimi ritiri. Funzioni pure: le usano la sezione (app/Waste.jsx) e l'avviso
// della sera prima (lib/waste-alerts.mjs).
//
// - Un ritiro passa nei giorni della settimana scelti (1 = lunedì … 7 = domenica), ogni settimana o
//   ogni 2, 3, 4 settimane: allora start_on è un giorno di ritiro e serve a contare le settimane.
// - Giorni speciali: «skip» (nessun ritiro quel giorno, per un tipo o per tutti), «move» (il ritiro di
//   quel giorno passa a to_date), «extra» (un ritiro in più) e «bulky» (appuntamento per gli ingombranti).
import { addDaysISO } from './dates.mjs';

export const WASTE_KINDS = Object.freeze(['organic', 'paper', 'plastic', 'glass', 'residual', 'metal', 'green', 'diapers', 'other']);
export const WASTE_DAY_TYPES = Object.freeze(['skip', 'move', 'extra', 'bulky']);
export const WASTE_LIMITS = Object.freeze({ rules: 30, days: 500, label: 60, notes: 300, everyWeeks: 4, horizon: 400 });
export const WASTE_HOURS = Object.freeze([17, 18, 19, 20, 21, 22, 23]);
export const WASTE_DEFAULT_HOUR = 20;
export const WEEKDAYS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`))
  && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const dayNumber = iso => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86400000);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Giorno della settimana ISO (1 = lunedì … 7 = domenica).
export function isoWeekday(iso) {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}
const mondayNumber = iso => dayNumber(iso) - (isoWeekday(iso) - 1);

// Il ritiro passa quel giorno (senza guardare i giorni speciali)?
export function ruleOccurs(rule, iso) {
  if (!rule || !validDate(iso) || !Array.isArray(rule.weekdays) || !rule.weekdays.map(Number).includes(isoWeekday(iso))) return false;
  const every = Number(rule.every_weeks) || 1;
  if (every === 1) return true;
  if (!validDate(rule.start_on)) return false;
  const weeks = Math.round((mondayNumber(iso) - mondayNumber(rule.start_on)) / 7);
  return ((weeks % every) + every) % every === 0;
}

// Calendario da `from` a `to` (compresi): per ogni giorno con qualcosa, i ritiri (con l'origine se
// spostati o in più), quelli saltati e gli ingombranti non ancora fatti. Giorni in ordine.
export function collectionsBetween(rules = [], days = [], from, to) {
  if (!validDate(from) || !validDate(to) || to < from) return [];
  const span = Math.min(dayNumber(to) - dayNumber(from), WASTE_LIMITS.horizon);
  const byId = new Map(rules.map(r => [r.id, r]));
  const result = [];
  for (let i = 0; i <= span; i++) {
    const date = addDaysISO(from, i);
    const items = [], skipped = [], bulky = [];
    const special = days.filter(d => d.on_date === date || d.to_date === date);
    for (const rule of rules) {
      if (!ruleOccurs(rule, date)) continue;
      const skip = special.find(d => d.type === 'skip' && d.on_date === date && (!d.rule_id || d.rule_id === rule.id));
      const move = special.find(d => d.type === 'move' && d.on_date === date && d.rule_id === rule.id);
      if (skip) skipped.push({ rule, day: skip });
      else if (move) skipped.push({ rule, day: move, to: move.to_date });
      else items.push({ rule });
    }
    for (const day of special) {
      const rule = byId.get(day.rule_id);
      if (day.type === 'move' && day.to_date === date && rule && !items.some(x => x.rule.id === rule.id)) items.push({ rule, day, from: day.on_date });
      if (day.type === 'extra' && day.on_date === date && rule && !items.some(x => x.rule.id === rule.id)) items.push({ rule, day, extra: true });
      if (day.type === 'bulky' && day.on_date === date && !day.done) bulky.push(day);
    }
    if (items.length || skipped.length || bulky.length) result.push({ date, items, skipped, bulky });
  }
  return result;
}

// Prossimo giorno di ritiro di un tipo, dentro l'orizzonte (giorni speciali compresi), o null.
export function nextCollection(rule, days = [], today, horizon = 60) {
  const found = collectionsBetween([rule], days.filter(d => !d.rule_id || d.rule_id === rule?.id), today, addDaysISO(today, horizon))
    .find(day => day.items.length);
  return found ? found.date : null;
}

// Nome di un ritiro: quello scelto, o il tipo tradotto.
export const ruleName = (rule, tr) => clean(rule?.label, WASTE_LIMITS.label) || tr(`waste.kind.${WASTE_KINDS.includes(rule?.kind) ? rule.kind : 'other'}`);

// Controlli prima di salvare un ritiro: { value } oppure { error } (chiave del testo dell'errore).
export function normalizeRule(form = {}) {
  const kind = WASTE_KINDS.includes(form.kind) ? form.kind : null;
  if (!kind) return { error: 'waste.error.kind' };
  const label = clean(form.label, WASTE_LIMITS.label);
  if (kind === 'other' && label.length < 2) return { error: 'waste.error.label' };
  const weekdays = [...new Set((form.weekdays || []).map(Number))].filter(d => WEEKDAYS.includes(d)).sort((a, b) => a - b);
  if (!weekdays.length) return { error: 'waste.error.weekdays' };
  const every = Number(form.every_weeks) || 1;
  if (!Number.isInteger(every) || every < 1 || every > WASTE_LIMITS.everyWeeks) return { error: 'waste.error.every' };
  let start = form.start_on || null;
  if (every > 1) {
    if (!validDate(start)) return { error: 'waste.error.start' };
    if (!weekdays.includes(isoWeekday(start))) return { error: 'waste.error.startDay' };
  } else start = null;
  return { value: { kind, label, weekdays, every_weeks: every, start_on: start, notes: clean(form.notes, WASTE_LIMITS.notes), remind: form.remind !== false } };
}

// Controlli prima di salvare un giorno speciale.
export function normalizeDay(form = {}, rules = []) {
  const type = WASTE_DAY_TYPES.includes(form.type) ? form.type : null;
  if (!type) return { error: 'waste.error.type' };
  if (!validDate(form.on_date)) return { error: 'waste.error.date' };
  const notes = clean(form.notes, WASTE_LIMITS.notes);
  if (type === 'bulky') return { value: { type, rule_id: null, on_date: form.on_date, to_date: null, notes, remind: form.remind !== false } };
  const rule_id = form.rule_id || null;
  if (rule_id && !rules.some(r => r.id === rule_id)) return { error: 'waste.error.rule' };
  if ((type === 'move' || type === 'extra') && !rule_id) return { error: 'waste.error.rule' };
  if (type === 'move') {
    if (!validDate(form.to_date)) return { error: 'waste.error.toDate' };
    if (form.to_date === form.on_date) return { error: 'waste.error.sameDay' };
  }
  return { value: { type, rule_id, on_date: form.on_date, to_date: type === 'move' ? form.to_date : null, notes, remind: true } };
}

// Ora della sera scelta per l'avviso (17–23), altrimenti le 20.
export const wasteHour = value => (WASTE_HOURS.includes(Number(value)) ? Number(value) : WASTE_DEFAULT_HOUR);
