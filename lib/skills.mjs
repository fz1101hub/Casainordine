// Imparare a fare da soli (scelta dell'utente del 29 dicembre 2026, giro 27; migrate_v134): le cose che i figli imparano a fare senza
// aiuto, un passo alla volta. I passi degli esempi sono in un testo solo, divisi da «|». Funzioni pure.
import { addDaysISO } from './dates.mjs';
export const SKILL_LIMITS = Object.freeze({ rows: 600, child: 60, title: 120, step: 160, steps: 20, notes: 300 });
export const SKILL_AGES = Object.freeze([3, 6, 9, 12, 14, 18]);
export const SKILL_IDEAS = Object.freeze([['dress', 3], ['teeth', 3], ['table', 3], ['shoes', 6], ['bag', 6], ['breakfast', 6], ['school', 9], ['cook', 9], ['room', 9], ['laundry', 12], ['bus', 12], ['money', 12], ['alone', 14], ['shop', 14], ['doctor', 18], ['bill', 18], ['rent', 18]].map(Object.freeze));
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), plain = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const stepsText = steps => (steps || []).map(s => s.text).join('\n');
// Una riga per passo. Chi c'era già resta con la sua data, anche se cambia posto.
export function readSteps(text, before = [], id = () => String(Math.random()).slice(2)) { const left = [...before], lines = String(text || '').split('\n').map(l => clean(l, SKILL_LIMITS.step)).filter(Boolean).slice(0, SKILL_LIMITS.steps); return lines.map(line => { const at = left.findIndex(s => plain(s.text) === plain(line)); if (at >= 0) { const [old] = left.splice(at, 1); return { ...old, text: line }; } return { id: id(), text: line, done_on: '' }; }); }
export function normalizeSkill(form = {}, before = [], id) { const child = clean(form.child, SKILL_LIMITS.child), title = clean(form.title, SKILL_LIMITS.title); if (!child) return { error: 'skills.error.child' }; if (!title) return { error: 'skills.error.title' }; return { value: { child, title, steps: readSteps(form.steps, before, id), notes: String(form.notes || '').trim().slice(0, SKILL_LIMITS.notes) } }; }
export const stepsDone = skill => (skill.steps || []).filter(s => s.done_on).length;
export const nextStep = skill => (skill.steps || []).find(s => !s.done_on) || null;
export const toggleStep = (skill, id, today) => (skill.steps || []).map(s => (s.id === id ? { ...s, done_on: s.done_on ? '' : today } : s));
// Per figlio: quello che si sta imparando (prima chi è più avanti) e quello che ormai si sa fare (prima l'ultimo).
export function byChild(rows = []) { const out = new Map(); for (const r of rows) { const key = plain(r.child); if (!out.has(key)) out.set(key, { child: r.child, now: [], done: [] }); out.get(key)[r.done_on ? 'done' : 'now'].push(r); } const part = r => (r.steps?.length ? stepsDone(r) / r.steps.length : 0); return [...out.values()].map(c => ({ ...c, now: c.now.sort((a, b) => part(b) - part(a) || a.title.localeCompare(b.title)), done: c.done.sort((a, b) => b.done_on.localeCompare(a.done_on) || a.title.localeCompare(b.title)) })).sort((a, b) => a.child.localeCompare(b.child)); }
export const childNames = (students = [], rows = []) => [...new Map([...rows.map(r => r.child), ...students.map(s => s.name)].filter(Boolean).map(n => [plain(n), n])).values()].sort((a, b) => a.localeCompare(b));
// Fermo da più di tre settimane: l'ultimo passo riuscito è lontano.
export const isStill = (skill, today) => { const last = (skill.steps || []).map(s => s.done_on).filter(Boolean).sort().at(-1) || String(skill.created_at || '').slice(0, 10); return Boolean(last) && !skill.done_on && last < addDaysISO(today, -21); };
