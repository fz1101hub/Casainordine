// Pratiche e documenti (migrate_v103_pratiche.sql): a che punto è ogni pratica, i documenti da raccogliere, la scadenza e
// l'appuntamento. Funzioni pure: le usano la sezione (app/Procedures.jsx), l'Agenda, «Oggi in casa», il calendario e
// l'avviso (lib/procedure-alerts.mjs). Gli elenchi pronti sono testi (procedures.docs.<tipo>), separati da «|».
import { alertDate } from './dates.mjs';

export const PROCEDURE_KINDS = Object.freeze(['isee', 'passport', 'id_card', 'residence', 'driving_license', 'other']);
export const PROCEDURE_LIMITS = Object.freeze({ perSpace: 300, docs: 60, title: 120, who: 60, office: 160, reference: 80, notes: 1000, doc: 200, remindDays: 7 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const clock = value => (/^([01]\d|2[0-3]):[0-5]\d/.test(String(value ?? '')) ? String(value).slice(0, 5) : null);
export const daysTo = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// La prossima data di una pratica aperta: l'appuntamento (se non è passato) o la scadenza, quella che viene prima.
export function nextDate(p, today) {
  if (p.status === 'done') return null;
  return [p.appointment_on && p.appointment_on >= today ? p.appointment_on : null, p.status === 'todo' ? p.due_on : null].filter(valid).sort()[0] || null;
}
export function procedureGroups(list = [], today) {
  const soonest = (a, b) => (nextDate(a, today) || '9999').localeCompare(nextDate(b, today) || '9999') || a.title.localeCompare(b.title);
  return { todo: list.filter(p => p.status === 'todo').sort(soonest), waiting: list.filter(p => p.status === 'waiting').sort(soonest), done: list.filter(p => p.status === 'done').sort((a, b) => String(b.done_on).localeCompare(String(a.done_on)) || a.title.localeCompare(b.title)) };
}
// Nell'Agenda: la scadenza finché non è consegnata, l'appuntamento finché non è conclusa.
export function procedureEvents(list = [], from, to) {
  const out = [], inside = on => valid(on) && on >= from && on <= to;
  for (const p of list) {
    if (p.status === 'done') continue;
    if (p.status === 'todo' && inside(p.due_on)) out.push({ id: `${p.id}-due`, sub: 'due', date: p.due_on, title: p.title, who: p.who || '', time: null, place: '' });
    if (inside(p.appointment_on)) out.push({ id: `${p.id}-appointment`, sub: 'appointment', date: p.appointment_on, title: p.title, who: p.who || '', time: clock(p.appointment_time), place: p.office || '' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
// Avvisi di oggi: una settimana e il giorno prima della scadenza, il giorno prima dell'appuntamento. event_date è la data
// dell'avviso: se un giro salta si recupera, e non parte mai due volte. Nello stesso giorno vale l'appuntamento.
export function pendingProcedures(list = [], today) {
  const out = [];
  for (const p of list) {
    if (!p.remind || p.status === 'done') continue;
    const visit = valid(p.appointment_on) ? alertDate(p.appointment_on, 1, today) : null, due = p.status === 'todo' && valid(p.due_on) ? alertDate(p.due_on, PROCEDURE_LIMITS.remindDays, today) : null;
    if (visit) out.push({ procedure: p, what: 'appointment', event_date: visit, days: daysTo(today, p.appointment_on) });
    if (due && due !== visit) out.push({ procedure: p, what: 'due', event_date: due, days: daysTo(today, p.due_on) });
  }
  return out;
}

// Dal documento di famiglia in scadenza (lib/family-documents.mjs) alla pratica per rinnovarlo; null se non c'è un elenco
// pronto per quel tipo. La scadenza passata non si riporta: la pratica nascerebbe già in ritardo.
const DOCUMENT_PROCEDURE = Object.freeze({ identity_card: 'id_card', passport: 'passport', driving_license: 'driving_license' });
export function procedureForDocument(doc, today) {
  const kind = DOCUMENT_PROCEDURE[doc?.kind];
  return kind ? { kind, who: clean(doc.holder, PROCEDURE_LIMITS.who), due_on: valid(doc.expires_on) && doc.expires_on >= today ? doc.expires_on : '' } : null;
}
export const renewsDocument = p => Object.values(DOCUMENT_PROCEDURE).includes(p?.kind);
// Quella già aperta per la stessa persona, così non se ne comincia un'altra uguale.
export const sameProcedure = (rows = [], wanted) => rows.find(p => p.status !== 'done' && p.kind === wanted.kind && clean(p.who, 60).toLocaleLowerCase('it') === clean(wanted.who, 60).toLocaleLowerCase('it')) || null;

export const parseDocs = text => String(text ?? '').split(/[|\n]+/).map(t => clean(t, PROCEDURE_LIMITS.doc)).filter(t => t.length >= 2);
// Quelli che mancano ancora, in fondo all'elenco.
export function newDocs(titles = [], existing = []) {
  const known = new Set(existing.map(d => d.title.toLocaleLowerCase('it'))), out = []; let position = existing.reduce((n, d) => Math.max(n, Number(d.position) || 0), -1) + 1;
  for (const title of titles) { const key = title.toLocaleLowerCase('it'); if (known.has(key) || existing.length + out.length >= PROCEDURE_LIMITS.docs) continue; known.add(key); out.push({ title, have: false, position: position++ }); }
  return out;
}
export const docOrder = (a, b) => a.position - b.position || String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.title.localeCompare(b.title);

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeProcedure(form = {}) {
  const title = clean(form.title, PROCEDURE_LIMITS.title), due_on = form.due_on || null, appointment_on = form.appointment_on || null, typed = String(form.appointment_time ?? '').trim(), appointment_time = typed ? clock(typed) : null;
  if (title.length < 2) return { error: 'procedures.error.title' };
  if ([due_on, appointment_on].some(d => d && !valid(d)) || (typed && !appointment_time)) return { error: 'procedures.error.date' };
  if (appointment_time && !appointment_on) return { error: 'procedures.error.time' };
  return { value: { kind: PROCEDURE_KINDS.includes(form.kind) ? form.kind : 'other', title, who: clean(form.who, PROCEDURE_LIMITS.who), office: clean(form.office, PROCEDURE_LIMITS.office), due_on, appointment_on, appointment_time, reference: clean(form.reference, PROCEDURE_LIMITS.reference), remind: form.remind !== false, notes: clean(form.notes, PROCEDURE_LIMITS.notes) } };
}
