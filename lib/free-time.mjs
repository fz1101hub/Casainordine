// Tempo libero alla pari (scelta dell'utente del 31 dicembre 2026, giro 36; migrate_v136): quante ore per sé ha avuto ogni adulto nell'ultimo
// mese, e di chi è il prossimo turno. Si contano solo le ore già passate; quelle in programma si vedono a parte. Funzioni pure.
import { addDaysISO } from './dates.mjs';
export const FREE_KINDS = Object.freeze(['sport', 'friends', 'rest', 'hobby', 'walk', 'evening', 'other']);
export const FREE_LIMITS = Object.freeze({ rows: 5000, who: 80, note: 200, days: 30, ahead: 366, gap: 60, minutes: [30, 60, 90, 120, 180, 240, 360, 480] });
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max), valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), key = t => clean(t, 80).toLowerCase();
export function normalizeFree(form = {}, today = '') {
  const who = clean(form.who, FREE_LIMITS.who), minutes = Number(form.minutes); if (!who) return { error: 'freetime.error.who' }; if (!valid(form.on_date) || form.on_date > addDaysISO(today, FREE_LIMITS.ahead)) return { error: 'freetime.error.date' }; if (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440) return { error: 'freetime.error.minutes' };
  return { value: { who, on_date: form.on_date, at_time: /^([01]\d|2[0-3]):[0-5]\d/.test(form.at_time || '') ? form.at_time.slice(0, 5) : null, minutes, kind: FREE_KINDS.includes(form.kind) ? form.kind : 'other', note: clean(form.note, FREE_LIMITS.note) } };
}
// La stessa ora per più settimane di fila.
export const repeated = (value, weeks = 1) => Array.from({ length: Math.min(12, Math.max(1, weeks)) }, (_, i) => ({ ...value, on_date: addDaysISO(value.on_date, i * 7) }));
export function freePeople(rows = [], members = []) { const out = [...members.filter(Boolean)]; for (const r of rows) if (!out.some(n => key(n) === key(r.who))) out.push(r.who); return out; }
// Il conto degli ultimi trenta giorni: per ognuno minuti, volte e l'ultima volta; share è la parte rispetto a chi ne ha avuto di più.
export function freeBalance(rows = [], people = [], today) {
  const from = addDaysISO(today, -(FREE_LIMITS.days - 1)), list = people.map(name => { const mine = rows.filter(r => key(r.who) === key(name) && r.on_date <= today), recent = mine.filter(r => r.on_date >= from); return { name, minutes: recent.reduce((s, r) => s + r.minutes, 0), times: recent.length, last: mine.reduce((m, r) => (r.on_date > m ? r.on_date : m), ''), planned: rows.filter(r => key(r.who) === key(name) && r.on_date > today).reduce((s, r) => s + r.minutes, 0) }; });
  const top = Math.max(1, ...list.map(p => p.minutes)); return list.map(p => ({ ...p, share: p.minutes / top })).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}
// Tocca a chi ne ha avuto meno, contando anche quello già in programma: solo se la differenza è di almeno un'ora.
export function nextTurn(balance = []) { if (balance.length < 2) return null; const sorted = [...balance].sort((a, b) => a.minutes + a.planned - b.minutes - b.planned || String(a.last).localeCompare(String(b.last))), low = sorted[0], high = sorted.at(-1), gap = high.minutes + high.planned - low.minutes - low.planned; return gap >= FREE_LIMITS.gap ? { name: low.name, than: high.name, minutes: gap } : null; }
export const freeAhead = (rows = [], today) => rows.filter(r => r.on_date > today || (r.on_date === today && r.at_time)).sort((a, b) => a.on_date.localeCompare(b.on_date) || String(a.at_time || '99').localeCompare(String(b.at_time || '99')));
export const freeBefore = (rows = [], today) => rows.filter(r => r.on_date <= today && !(r.on_date === today && r.at_time)).sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
export const freeEvents = (rows = [], from, to) => rows.filter(r => r.on_date >= from && r.on_date <= to).map(r => ({ id: r.id, date: r.on_date, title: r.who, time: r.at_time ? String(r.at_time).slice(0, 5) : null, minutes: r.minutes, sub: r.kind }));
