// Patti di casa (scelta dell'utente del 30 dicembre 2026, giro 29; migrate_v135): le regole decise insieme, con le parole di tutti e una
// data per riparlarne. Quando si cambia un patto quello di prima resta scritto. Funzioni pure.
import { addMonthsISO, daysInMonth } from './dates.mjs';
export const PACT_LIMITS = Object.freeze({ rows: 200, title: 120, body: 1000, who: 120, history: 20 });
export const PACT_AREAS = Object.freeze(['screens', 'times', 'chores', 'study', 'money', 'spaces', 'manners', 'other']);
// Gli esempi hanno titolo e testo pronti: [nome, argomento].
export const PACT_IDEAS = Object.freeze([['phones', 'screens'], ['gaming', 'screens'], ['bedtime', 'times'], ['out', 'times'], ['kitchen', 'chores'], ['homework', 'study'], ['pocket', 'money'], ['room', 'spaces'], ['quarrel', 'manners']].map(Object.freeze));
const ISO = /^\d{4}-\d{2}-\d{2}$/, line = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), block = (value, max) => String(value ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max).trim();
const isDay = d => ISO.test(d || '') && Number(d.slice(5, 7)) >= 1 && Number(d.slice(5, 7)) <= 12 && Number(d.slice(8)) >= 1 && Number(d.slice(8)) <= daysInMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
export function normalizePact(form = {}) { const title = line(form.title, PACT_LIMITS.title); if (!title) return { error: 'pacts.error.title' }; if (!isDay(form.agreed_on) || (form.review_on && (!isDay(form.review_on) || form.review_on < form.agreed_on))) return { error: 'pacts.error.dates' }; return { value: { title, area: PACT_AREAS.includes(form.area) ? form.area : 'other', body: block(form.body, PACT_LIMITS.body), who: line(form.who, PACT_LIMITS.who), agreed_on: form.agreed_on, review_on: form.review_on || null } }; }
export const nextReview = (from, months = 3) => addMonthsISO(from, months);
// Da riparlarne oggi, o in ritardo.
export const isDue = (pact, today) => !pact.ended_on && Boolean(pact.review_on) && pact.review_on <= today;
// Resta com'è: si rinnova di tre mesi. Cambiato: il testo di prima finisce nella storia, con la data in cui valeva.
export const renew = (pact, today, months = 3) => ({ review_on: nextReview(today, months), history: [...(pact.history || []), { on: today, kept: true }].slice(-PACT_LIMITS.history) });
export function rewrite(pact, value, today) { const same = pact.title === value.title && (pact.body || '') === value.body; if (same) return value; return { ...value, agreed_on: value.agreed_on === pact.agreed_on ? today : value.agreed_on, history: [...(pact.history || []), { on: today, from: pact.agreed_on, title: pact.title, body: pact.body || '' }].slice(-PACT_LIMITS.history) }; }
export function pactLists(rows = [], today) { const live = rows.filter(p => !p.ended_on); return { due: live.filter(p => isDue(p, today)).sort((a, b) => a.review_on.localeCompare(b.review_on)), live: live.filter(p => !isDue(p, today)).sort((a, b) => PACT_AREAS.indexOf(a.area) - PACT_AREAS.indexOf(b.area) || a.title.localeCompare(b.title)), ended: rows.filter(p => p.ended_on).sort((a, b) => b.ended_on.localeCompare(a.ended_on)) }; }
