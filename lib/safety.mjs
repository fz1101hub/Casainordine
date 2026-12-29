// Piano per le emergenze (scelta dell'utente del 28 dicembre 2026, giro 21; migrate_v129), nella pagina SOS: che cosa manca nel kit,
// che cosa scade, quando ricontrollare. Funzioni pure per app/SafetyPlan.jsx, l'Agenda, la Home e l'avviso (lib/safety-alerts.mjs).
// - L'elenco del kit segue le raccomandazioni per i primi tre giorni (campagna «Io non rischio» della Protezione Civile, indicazioni
//   europee per 72 ore): acqua, 3 litri al giorno a persona. «Bambini» e «animali» si propongono, ma non contano per «è pronto».
import { addDaysISO, alertDate } from './dates.mjs';

export const KIT = Object.freeze(['water', 'food', 'torch', 'radio', 'powerbank', 'firstaid', 'medicines', 'documents', 'cash', 'blanket', 'clothes', 'hygiene', 'tools', 'babies', 'pets']), KIT_KINDS = Object.freeze([...KIT, 'other']);
export const OPTIONAL = Object.freeze(['babies', 'pets']), SCENARIOS = Object.freeze(['quake', 'flood', 'fire', 'gas', 'blackout']);
export const PLAN_TEXTS = Object.freeze({ meet_near: 200, meet_far: 200, wait_area: 200, contact_name: 80, contact_phone: 40, gas_off: 200, water_off: 200, power_off: 200, helpers: 400, notes: 1000 });
export const SAFETY_LIMITS = Object.freeze({ items: 200, name: 80, qty: 40, place: 60, notes: 200, people: 20, soonDays: 30, remindDays: 14, checkMonths: 6, litres: 3, days: 3 });

const L = SAFETY_LIMITS, ISO = /^\d{4}-\d{2}-\d{2}$/, valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Più righe: gli a capo restano.
const cleanLines = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
export const litres = people => Math.max(1, Math.min(L.people, Number(people) || 1)) * L.litres * L.days;

export function itemState(item, today) {
  if (!item.ready) return 'missing'; if (!valid(item.expires_on)) return 'ok';
  return item.expires_on < today ? 'expired' : item.expires_on <= addDaysISO(today, L.soonDays) ? 'soon' : 'ok';
}
const ORDER = ['expired', 'missing', 'soon', 'ok'];
// Il kit in ordine: prima quello che chiede qualcosa. missing: le voci dell'elenco che non ci sono ancora.
export function kitView(items = [], today) {
  const rows = items.map(item => ({ item, state: itemState(item, today) })).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (a.item.expires_on || '9999').localeCompare(b.item.expires_on || '9999') || a.item.name.localeCompare(b.item.name));
  const has = new Set(items.map(i => i.kind)), good = new Set(rows.filter(r => r.state === 'ok' || r.state === 'soon').map(r => r.item.kind)), needed = KIT.filter(k => !OPTIONAL.includes(k));
  return { rows, missing: KIT.filter(k => !has.has(k)), ready: needed.filter(k => good.has(k)).length, needed: needed.length };
}
// Che cosa resta da scrivere nel piano, nell'ordine in cui serve.
export const planGaps = plan => ['meet_near', 'contact_phone', 'gas_off', 'water_off', 'power_off'].filter(k => !clean(plan?.[k], 5));
export function checkOn(plan) {
  if (!valid(plan?.checked_on)) return null; const i = Number(plan.checked_on.slice(0, 4)) * 12 + Number(plan.checked_on.slice(5, 7)) - 1 + L.checkMonths, y = Math.floor(i / 12), m = i % 12 + 1, last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(Number(plan.checked_on.slice(8)), last)).padStart(2, '0')}`;
}
// Quello che scade nel kit, un giorno alla volta (le cose dello stesso giorno insieme), e il controllo ogni sei mesi.
export function kitEvents(plans = [], items = [], from, to) {
  const days = new Map(); for (const i of items) { if (!i.ready || !valid(i.expires_on) || i.expires_on < from || i.expires_on > to) continue; if (!days.has(i.expires_on)) days.set(i.expires_on, []); days.get(i.expires_on).push(i); }
  const out = [...days].map(([date, list]) => { list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)); return { id: list[0].id, date, sub: 'expires', title: list.map(i => i.name).join(', '), detail: [...new Set(list.map(i => i.place).filter(Boolean))].join(', ') }; });
  for (const p of plans) { const on = p.remind === false ? null : checkOn(p); if (on && on >= from && on <= to) out.push({ id: p.id, date: on, sub: 'check', title: '', detail: '' }); }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.sub.localeCompare(b.sub));
}
// Avvisi di oggi, per spazio: scadenze due settimane e un giorno prima, il controllo nel suo giorno.
export function pendingKit(plans = [], items = [], today) {
  const spaces = new Map(), of = row => { const key = row.home_id || `u:${row.user_id}`; if (!spaces.has(key)) spaces.set(key, { user_id: row.user_id, home_id: row.home_id || null, plans: [], items: [] }); return spaces.get(key); };
  for (const p of plans) of(p).plans.push(p); for (const i of items) if (i.remind) of(i).items.push(i);
  return [...spaces.values()].flatMap(space => kitEvents(space.plans, space.items, today, addDaysISO(today, L.remindDays)).flatMap(e => { const on = alertDate(e.date, e.sub === 'check' ? 0 : L.remindDays, today); return on ? [{ user_id: space.user_id, home_id: space.home_id, ref: e.id, what: e.sub, names: e.title, date: e.date, days: daysTo(today, e.date), event_date: on }] : []; }));
}

export function normalizePlan(form = {}) {
  const value = Object.fromEntries(Object.entries(PLAN_TEXTS).map(([k, max]) => [k, k === 'notes' || k === 'helpers' ? cleanLines(form[k], max) : clean(form[k], max)])), text = String(form.people ?? '').trim(), people = text ? Number(text) : null;
  if (people !== null && !(Number.isInteger(people) && people >= 1 && people <= L.people)) return { error: 'safety.error.people' };
  if (value.contact_phone && !/^[+0-9][0-9 ()./-]{2,}$/.test(value.contact_phone)) return { error: 'safety.error.phone' };
  return { value: { ...value, people, remind: form.remind !== false } };
}
export function normalizeItem(form = {}) {
  const name = clean(form.name, L.name); if (!name) return { error: 'safety.error.name' }; if (form.expires_on && !valid(form.expires_on)) return { error: 'safety.error.date' };
  return { value: { kind: KIT_KINDS.includes(form.kind) ? form.kind : 'other', name, qty: clean(form.qty, L.qty), place: clean(form.place, L.place), expires_on: form.expires_on || null, ready: form.ready !== false, notes: clean(form.notes, L.notes), remind: form.remind !== false } };
}
