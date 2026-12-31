// Primi passi guidati (scelta dell'utente del 31 dicembre 2026, giro 37; migrate_v136): chi si registra arriva in pochi minuti alla casa, alla
// prima bolletta, alle date da non dimenticare, agli inviti e a un menu corto. Ogni passo è fatto quando la cosa c'è davvero; quello che si
// salta e la guida chiusa restano scritti per persona (user_home_preferences.first_steps). Funzioni pure per app/FirstSteps.jsx.
export const FIRST_STEPS = Object.freeze(['home', 'bill', 'dates', 'people', 'menu']);
export const FIRST_DATES = Object.freeze(['car', 'inspection', 'idcard', 'boiler', 'insurance', 'other']);
export const FIRST_DAYS = 90;
// Che cosa c'è in casa: le sezioni che non servono escono dal menu (si rimettono quando si vuole). Le altre restano.
export const TOPICS = Object.freeze({
  kids: Object.freeze(['school', 'routines', 'breaks', 'sizes', 'skills', 'hunt', 'coupons', 'challenges']),
  baby: Object.freeze(['baby']), custody: Object.freeze(['custody']), shifts: Object.freeze(['shifts']), staff: Object.freeze(['staff']), care: Object.freeze(['care']), away: Object.freeze(['away']),
  car: Object.freeze(['vehicles']), pets: Object.freeze(['pets']), garden: Object.freeze(['garden']), condo: Object.freeze(['condo']), landlord: Object.freeze(['rental']), moving: Object.freeze(['moving']),
  extras: Object.freeze(['simulator', 'monitor', 'automations', 'insights', 'tags', 'passport', 'fraud', 'radar', 'offline', 'pension', 'handover', 'timeline', 'minds', 'since', 'draws', 'hunt']),
});
export function readSteps(value) { const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {}; return { hidden: v.hidden === true, menu: v.menu === true, skipped: Array.isArray(v.skipped) ? FIRST_STEPS.filter(s => v.skipped.includes(s)) : [] }; }
// Lo stato di ogni passo: done (fatto davvero), skipped, open. Gli inviti hanno bisogno di una casa.
export function firstSteps({ homes = [], homeId = null, bills = [], dates = 0, members = [], menu = {}, saved = {} } = {}) {
  const s = readSteps(saved), done = { home: homes.length > 0, bill: bills.length > 0, dates: dates > 0, people: members.length > 1, menu: s.menu || (menu.hidden || []).length > 0 };
  return FIRST_STEPS.map(id => ({ id, state: done[id] ? 'done' : s.skipped.includes(id) ? 'skipped' : 'open', needsHome: id === 'people' && !homeId }));
}
// Si mostra ai conti nuovi, o a chi non ha ancora niente, finché c'è un passo aperto e non è stata chiusa.
export function showFirstSteps({ steps, saved, createdAt, today, bills = [], tasks = [] }) {
  if (readSteps(saved).hidden || !steps.some(s => s.state === 'open')) return false; const born = String(createdAt || '').slice(0, 10);
  const age = /^\d{4}-\d{2}-\d{2}$/.test(born) ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${born}T12:00:00Z`)) / 864e5) : null; return (age !== null && age <= FIRST_DAYS) || (!bills.length && !tasks.length);
}
// Il menu con le sole cose scelte: quello che era già nascosto resta nascosto, i preferiti restano.
export function menuForTopics(chosen = [], menu = { favorites: [], hidden: [] }) {
  const keep = new Set(chosen.flatMap(t => TOPICS[t] || [])), out = Object.entries(TOPICS).filter(([t]) => !chosen.includes(t)).flatMap(([, ids]) => ids).filter(id => !keep.has(id) && !(menu.favorites || []).includes(id)); return { favorites: [...(menu.favorites || [])], hidden: [...new Set([...(menu.hidden || []).filter(id => !keep.has(id)), ...out])] };
}
const valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
export function normalizeDate({ kind = '', title = '', date = '' } = {}, tr = k => k) { const name = kind === 'other' ? String(title).replace(/\s+/g, ' ').trim().slice(0, 120) : tr(`first.date.${kind}`); if (!name) return { error: 'first.error.title' }; if (!valid(date)) return { error: 'first.error.date' }; return { value: { title: name, due_date: date } }; }
