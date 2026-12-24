// Compleanni e ricorrenze (migrate_v85_compleanni.sql). Funzioni pure: le usano la sezione
// (app/Occasions.jsx), l'Agenda, il calendario del telefono, il riepilogo e l'avviso
// (lib/occasion-alerts.mjs). Una ricorrenza ha giorno e mese; l'anno (since_year) solo per contare gli
// anni. Il 29 febbraio, negli anni non bisestili, si festeggia il 28.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { titleKey } from './stock.mjs';

export const OCCASION_KINDS = Object.freeze(['birthday', 'name_day', 'anniversary', 'other']);
export const OCCASION_REMIND = Object.freeze([0, 1, 3, 7, 14, 30]);
export const OCCASION_LIMITS = Object.freeze({ occasions: 200, gifts: 100, name: 80, notes: 300, title: 120, link: 500, maxCents: 100000000, soonDays: 30, minYear: 1850 });

const pad = n => String(n).padStart(2, '0');
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// La data di una ricorrenza in un anno.
export function occasionDate(o, year) {
  const month = Number(o.month), day = Math.min(Number(o.day), daysInMonth(year, month));
  return `${year}-${pad(month)}-${pad(day)}`;
}
// La prossima volta, da oggi compreso.
export function nextOccasion(o, today) {
  const year = Number(today.slice(0, 4)), date = occasionDate(o, year);
  return date >= today ? date : occasionDate(o, year + 1);
}
// Quanti anni compie (o quanti ne sono passati) in quella data; null senza l'anno o nell'anno di inizio.
export function yearsAt(o, date) {
  const since = Number(o.since_year);
  const years = o.since_year ? Number(date.slice(0, 4)) - since : 0;
  return years > 0 ? years : null;
}
// In ordine dalla più vicina.
export function upcomingOccasions(list = [], today) {
  return list.map(o => { const date = nextOccasion(o, today); return { occasion: o, date, days: daysBetween(today, date), years: yearsAt(o, date) }; })
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.occasion.name).localeCompare(String(b.occasion.name)));
}
// Tutte le volte tra from e to (un evento per anno).
export function occasionEvents(list = [], from, to) {
  const out = [];
  for (const o of list) for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
    const date = occasionDate(o, year);
    if (date >= from && date <= to && (!o.since_year || year >= Number(o.since_year))) out.push({ id: `${o.id}-${year}`, date, kind: o.kind, name: o.name, years: yearsAt(o, date), occasion: o });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

// Dal modulo a una riga; {value} oppure {error:'occasions.error.*'}.
export function normalizeOccasion(input = {}, { members = null, homeId = null, today = '9999-12-31' } = {}) {
  const name = clean(input.name, OCCASION_LIMITS.name);
  if (!name) return { error: 'occasions.error.name' };
  const kind = OCCASION_KINDS.includes(input.kind) ? input.kind : 'other';
  const month = Number(input.month), day = Number(input.day);
  if (!(Number.isInteger(month) && month >= 1 && month <= 12) || !(Number.isInteger(day) && day >= 1 && day <= daysInMonth(2028, month))) return { error: 'occasions.error.date' };
  let since = null;
  if (String(input.since_year ?? '').trim()) {
    since = Number(input.since_year);
    if (!Number.isInteger(since) || since < OCCASION_LIMITS.minYear || since > Number(today.slice(0, 4))) return { error: 'occasions.error.year' };
  }
  const about = homeId && input.about_user && (!members || members.some(m => m.user_id === input.about_user)) ? input.about_user : null;
  const remind = input.remind_days === '' || input.remind_days === null || input.remind_days === undefined ? null : Number(input.remind_days);
  if (remind !== null && !(Number.isInteger(remind) && remind >= 0 && remind <= 60)) return { error: 'occasions.error.date' };
  return { value: { kind, name, month, day, since_year: kind === 'name_day' ? null : since, about_user: about, remind_days: remind, notes: clean(input.notes, OCCASION_LIMITS.notes) } };
}

const cents = value => {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n * 100 <= OCCASION_LIMITS.maxCents ? Math.round(n * 100) : NaN;
};
export function normalizeGift(input = {}) {
  const title = clean(input.title, OCCASION_LIMITS.title);
  if (!title) return { error: 'occasions.error.gift' };
  const price = cents(input.price);
  if (Number.isNaN(price)) return { error: 'occasions.error.price' };
  let link = clean(input.link, OCCASION_LIMITS.link + 1);
  if (link) {
    if (!/^https?:\/\//i.test(link)) link = `https://${link}`;
    try { const url = new URL(link); if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) throw new Error(); link = url.href; } catch { return { error: 'occasions.error.link' }; }
    if (link.length > OCCASION_LIMITS.link || /[\s<>"]/.test(link)) return { error: 'occasions.error.link' };
  }
  return { value: { title, price_cents: price, link } };
}
export function normalizeBudget(value) {
  const amount = cents(value);
  return Number.isNaN(amount) ? { error: 'occasions.error.price' } : { value: amount };
}

// Regali di una ricorrenza per l'anno della prossima volta: idee, comprati, spesa, e quelli già fatti negli
// anni prima (dal più recente).
export function giftBoard(gifts = [], year) {
  const ideas = [], bought = [], past = [];
  for (const g of gifts) (!g.for_year ? ideas : Number(g.for_year) >= year ? bought : past).push(g);
  past.sort((a, b) => b.for_year - a.for_year || String(a.title).localeCompare(String(b.title)));
  return { ideas, bought, past, spentCents: bought.reduce((n, g) => n + (Number(g.price_cents) || 0), 0) };
}

// Persone della Salute con la data di nascita e senza un compleanno scritto (stesso nome): da proporre.
export function birthdaySuggestions(people = [], occasions = []) {
  const known = new Set(occasions.filter(o => o.kind === 'birthday').map(o => titleKey(o.name)));
  return people.filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.birth_on || '') && p.name && !known.has(titleKey(p.name)))
    .map(p => ({ id: p.id, name: p.name, month: Number(p.birth_on.slice(5, 7)), day: Number(p.birth_on.slice(8, 10)), since_year: Number(p.birth_on.slice(0, 4)) }))
    .filter(p => p.since_year >= OCCASION_LIMITS.minYear);
}

// Onomastici: i giorni più usati in Italia per i nomi comuni (Calendario Romano Generale e feste
// popolari). Sono proposte: chi festeggia un altro giorno lo scrive. Chiave: nome senza accenti, minuscolo.
const DAYS = {
  '01-17': 'antonio antonia antonella antonello', '01-20': 'sebastiano sebastiana fabiano fabiana', '01-21': 'agnese', '01-24': 'francesco', '01-28': 'tommaso', '01-31': 'giovanni giovanna gianni',
  '02-03': 'biagio', '02-05': 'agata', '02-14': 'valentino valentina', '03-09': 'francesca', '03-19': 'giuseppe giuseppina giusy beppe', '04-23': 'giorgio giorgia', '04-25': 'marco',
  '04-29': 'caterina', '05-03': 'filippo filippa giacomo', '05-14': 'mattia', '05-22': 'rita', '05-26': 'filippo', '06-13': 'antonio antonia antonella antonello', '06-21': 'luigi luigia gigi',
  '06-24': 'giovanni giovanna gianni', '06-29': 'pietro paolo piero paola piera', '07-03': 'tommaso', '07-11': 'benedetto benedetta', '07-22': 'maddalena', '07-25': 'giacomo giacoma', '07-26': 'anna gioacchino annamaria',
  '07-29': 'marta', '08-08': 'domenico domenica mimmo', '08-10': 'lorenzo lorenza', '08-11': 'chiara clara', '08-24': 'bartolomeo', '08-26': 'alessandro alessandra', '08-27': 'monica', '08-28': 'agostino agostina',
  '09-12': 'maria', '09-21': 'matteo', '09-27': 'vincenzo vincenza', '09-29': 'michele michela gabriele gabriella raffaele raffaella raffaello', '10-01': 'teresa', '10-04': 'francesco francesca',
  '10-15': 'teresa', '10-18': 'luca', '10-28': 'simone simona', '11-04': 'carlo carla', '11-11': 'martino', '11-22': 'cecilia', '11-30': 'andrea', '12-04': 'barbara', '12-06': 'nicola nicolo',
  '12-07': 'ambrogio', '12-13': 'lucia', '12-26': 'stefano stefania', '12-27': 'giovanni giovanna', '12-29': 'davide',
};
export function nameDays(name) {
  const first = titleKey(name).split(/[\s'’-]+/)[0];
  if (!first) return [];
  return Object.entries(DAYS).filter(([, names]) => names.split(' ').includes(first)).map(([d]) => ({ month: Number(d.slice(0, 2)), day: Number(d.slice(3)) }));
}

// Il giorno dell'avviso: remind_days prima della data.
export const noticeDay = (o, date) => addDaysISO(date, -Number(o.remind_days || 0));
