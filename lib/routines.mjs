// Routine dei bambini (scelta dell'utente del 31 dicembre 2026, giro 35; migrate_v136): la mattina e la sera passo per passo, a schermo grande e
// con il timer. Funzioni pure per app/Routines.jsx. I passi: [{ id, icon, text, minutes }]; il giorno: { on_date, done: [id], finished_at, minutes }.
import { addDaysISO } from './dates.mjs';
export const MOMENTS = Object.freeze(['morning', 'afternoon', 'evening', 'other']);
export const STEP_ICONS = Object.freeze(['wake', 'toilet', 'wash', 'shower', 'dress', 'eat', 'teeth', 'shoes', 'bag', 'snack', 'homework', 'toys', 'book', 'bed', 'pet', 'medicine', 'heart', 'star']);
export const ROUTINE_LIMITS = Object.freeze({ rows: 60, child: 60, title: 80, steps: 20, step: 80, prize: 120, minutes: 90 });
// Tre esempi pronti: i testi sono routines.idea.<nome>.<n>.
export const ROUTINE_IDEAS = Object.freeze({
  morning: Object.freeze([['wake', null], ['toilet', 5], ['dress', 5], ['eat', 15], ['teeth', 2], ['bag', 3], ['shoes', 3]]),
  afternoon: Object.freeze([['shoes', null], ['wash', 2], ['snack', 15], ['homework', 30], ['bag', 5], ['toys', null]]),
  evening: Object.freeze([['toys', 10], ['shower', 15], ['dress', 5], ['teeth', 2], ['book', 15], ['bed', null]]),
});
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), clock = v => (/^([01]\d|2[0-3]):[0-5]\d/.test(String(v || '')) ? String(v).slice(0, 5) : null);
export const newStep = (icon = 'star', text = '', minutes = null) => ({ id: Math.random().toString(36).slice(2, 8), icon, text, minutes });
export const ideaSteps = (idea, tr) => ROUTINE_IDEAS[idea].map(([icon, minutes], i) => newStep(icon, tr(`routines.idea.${idea}.${i + 1}`), minutes));
export function normalizeRoutine(form = {}) {
  const child = clean(form.child, ROUTINE_LIMITS.child), title = clean(form.title, ROUTINE_LIMITS.title); if (!child) return { error: 'routines.error.child' }; if (!title) return { error: 'routines.error.title' };
  const days = [...new Set((form.days || []).map(Number))].filter(d => d >= 1 && d <= 7).sort(); if (!days.length) return { error: 'routines.error.days' };
  const start_at = clock(form.start_at), ready_by = clock(form.ready_by); if (start_at && ready_by && ready_by <= start_at) return { error: 'routines.error.hours' };
  const steps = []; for (const s of form.steps || []) { const text = clean(s?.text, ROUTINE_LIMITS.step), raw = String(s?.minutes ?? '').trim(), minutes = raw ? Number(raw) : null; if (!text) { if (raw) return { error: 'routines.error.step' }; continue; } if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= ROUTINE_LIMITS.minutes)) return { error: 'routines.error.minutes' }; steps.push({ id: /^[a-z0-9]{4,12}$/.test(s.id || '') ? s.id : newStep().id, icon: STEP_ICONS.includes(s.icon) ? s.icon : 'star', text, minutes }); }
  if (!steps.length) return { error: 'routines.error.steps' }; if (steps.length > ROUTINE_LIMITS.steps) return { error: 'routines.error.many' };
  return { value: { child, title, moment: MOMENTS.includes(form.moment) ? form.moment : 'other', days, start_at, ready_by, steps, prize: clean(form.prize, ROUTINE_LIMITS.prize) } };
}
export const weekdayOf = iso => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
export const routineOn = (routine, iso) => !routine.paused && routine.days.includes(weekdayOf(iso));
export const logOf = (logs, routine, iso) => logs.find(l => l.routine_id === routine.id && l.on_date === iso) || null;
export const stepsLeft = (routine, log) => routine.steps.filter(s => !(log?.done || []).includes(s.id));
export const totalMinutes = routine => routine.steps.reduce((sum, s) => sum + (s.minutes || 0), 0);
// L'ora per cominciare: quella scritta, o quella che serve per essere pronti in tempo.
export function startTime(routine) { if (routine.start_at) return String(routine.start_at).slice(0, 5); const total = totalMinutes(routine), by = clock(routine.ready_by); if (!by || !total) return ''; const m = Number(by.slice(0, 2)) * 60 + Number(by.slice(3)) - total; return m < 0 ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
// Le ultime sette volte in cui toccava farla (oggi compreso solo se è finita): stella piena o vuota. Prima di quando è stata scritta non si conta.
export function lastTimes(routine, logs, today, count = 7) { const born = String(routine.created_at || '').slice(0, 10), out = []; for (let i = 0; i < 60 && out.length < count; i++) { const iso = addDaysISO(today, -i); if (born && iso < born) break; if (!routine.days.includes(weekdayOf(iso))) continue; const ok = Boolean(logOf(logs, routine, iso)?.finished_at); if (i === 0 && !ok) continue; out.unshift({ date: iso, ok }); } return out; }
export function streak(routine, logs, today) { let n = 0; for (let i = 0; i < 400; i++) { const iso = addDaysISO(today, -i); if (!routine.days.includes(weekdayOf(iso))) continue; if (logOf(logs, routine, iso)?.finished_at) n += 1; else if (i > 0) break; } return n; }
// Oggi, in ordine di orario: quelle ancora da fare, poi quelle fatte.
export function routinesToday(routines = [], logs = [], today) { const order = r => startTime(r) || { morning: '07:00', afternoon: '15:00', evening: '20:00', other: '23:00' }[r.moment]; return routines.filter(r => routineOn(r, today)).map(r => { const log = logOf(logs, r, today), left = stepsLeft(r, log); return { routine: r, log, left: left.length, done: Boolean(log?.finished_at) || !left.length }; }).sort((a, b) => a.done - b.done || order(a.routine).localeCompare(order(b.routine)) || a.routine.child.localeCompare(b.routine.child)); }
export const timerText = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;
// Quanti minuti mancano all'ora in cui essere pronti (negativi se è passata); nowText è «HH:MM» di Roma.
export function minutesTo(ready_by, nowText) { const by = clock(ready_by), now = clock(nowText); return by && now ? Number(by.slice(0, 2)) * 60 + Number(by.slice(3)) - Number(now.slice(0, 2)) * 60 - Number(now.slice(3)) : null; }
