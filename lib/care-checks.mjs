// «Come sta» (scelta dell'utente del 30 dicembre 2026, giro 30; migrate_v135): per chi si assiste, le stesse otto domande ogni tanto. Serve ad
// accorgersi che qualcosa cambia piano piano, e a raccontarlo al medico. Non dà punteggi e non fa diagnosi. Funzioni pure.
import { addDaysISO, daysInMonth } from './dates.mjs';
export const CHECK_LIMITS = Object.freeze({ rows: 600, notes: 1000 });
export const CHECK_AREAS = Object.freeze(['eats', 'moves', 'dresses', 'medicines', 'memory', 'money', 'mood', 'home']);
// 2: come sempre; 1: con un po' di fatica; 0: serve aiuto.
export const CHECK_MARKS = Object.freeze([2, 1, 0]);
export const CHECK_EVERY = 30;
const ISO = /^\d{4}-\d{2}-\d{2}$/, isDay = d => ISO.test(d || '') && Number(d.slice(5, 7)) >= 1 && Number(d.slice(5, 7)) <= 12 && Number(d.slice(8)) >= 1 && Number(d.slice(8)) <= daysInMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
export function normalizeCheck(form = {}, today) { if (!isDay(form.on_date) || form.on_date > today) return { error: 'checks.error.date' }; const marks = Object.fromEntries(CHECK_AREAS.filter(a => CHECK_MARKS.includes(Number(form.marks?.[a])) && form.marks[a] !== '').map(a => [a, Number(form.marks[a])])), falls = form.falls === '' || form.falls === undefined || form.falls === null ? 0 : Number(form.falls), weight = form.weight === '' || form.weight === undefined || form.weight === null ? null : Math.round(Number(String(form.weight).replace(',', '.')) * 1000); if (!(Number.isInteger(falls) && falls >= 0 && falls <= 99)) return { error: 'checks.error.falls' }; if (weight !== null && !(weight >= 20000 && weight <= 300000)) return { error: 'checks.error.weight' }; if (!Object.keys(marks).length && !falls && weight === null && !String(form.notes || '').trim()) return { error: 'checks.error.empty' }; return { value: { on_date: form.on_date, marks, falls, weight_g: weight, notes: String(form.notes || '').trim().slice(0, CHECK_LIMITS.notes) } }; }
export const checksOf = (rows, careId) => rows.filter(r => r.care_id === careId).sort((a, b) => b.on_date.localeCompare(a.on_date));
// Rispetto alla volta prima: che cosa va peggio, che cosa meglio, quanto è cambiato il peso.
export function changes(now, before) { if (!before) return { worse: [], better: [], weight: null }; const both = CHECK_AREAS.filter(a => a in (now.marks || {}) && a in (before.marks || {})); return { worse: both.filter(a => now.marks[a] < before.marks[a]), better: both.filter(a => now.marks[a] > before.marks[a]), weight: now.weight_g && before.weight_g ? now.weight_g - before.weight_g : null }; }
export const isTime = (list, today) => !list.length || list[0].on_date <= addDaysISO(today, -CHECK_EVERY);
// Le ultime volte, dalla più vecchia, per vedere l'andamento di ogni domanda.
export const trend = (list, n = 6) => { const last = list.slice(0, n).reverse(); return CHECK_AREAS.map(area => ({ area, marks: last.map(c => (area in (c.marks || {}) ? c.marks[area] : null)) })).filter(x => x.marks.some(m => m !== null)); };
