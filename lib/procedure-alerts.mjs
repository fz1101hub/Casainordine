// Avvisi delle pratiche (lib/procedures.mjs), nel lavoro giornaliero: scadenza (una settimana e il giorno prima) e
// appuntamento (il giorno prima), con quanti documenti mancano.
import { pendingProcedures } from './procedures.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { title, what, days, date, time, office, left, total } con what «due» o «appointment».
export function procedureAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), title = clean(source?.title, 80), days = Number(source?.days), left = Number(source?.left) || 0;
  if (!title || !['due', 'appointment'].includes(source?.what) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid procedure alert');
  return { title: translate(lang, `server.procedure.${source.what}.${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon'}`, { what: title, date: formatDate(source.date, lang) }),
    body: [source.what === 'appointment' ? [source.time, clean(source.office, 80)].filter(Boolean).join(' ') : '', !Number(source.total) ? '' : left ? translate(lang, 'server.procedure.left', { count: left }) : translate(lang, 'server.procedure.ready')].filter(Boolean).join(' · ') || translate(lang, 'server.procedure.open') };
}

export async function processProcedureAlerts(admin, today, counts, options = {}) {
  let due, docs = [];
  try {
    due = pendingProcedures(await readAll(admin, 'home_procedures', 'id,user_id,home_id,title,office,status,due_on,appointment_on,appointment_time,remind', q => q.neq('status', 'done').eq('remind', true).or(`due_on.gte.${today},appointment_on.gte.${today}`).order('id')), today);
    const ids = [...new Set(due.map(d => d.procedure.id))];
    if (ids.length) docs = await readIn(admin, 'home_procedure_docs', 'id,procedure_id,have', 'procedure_id', ids, q => q.order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Pratiche: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = due.map(({ procedure: p, what, event_date, days }) => {
    const mine = docs.filter(d => d.procedure_id === p.id);
    return { item: { user_id: p.user_id, home_id: p.home_id || null }, event: { kind: 'procedure', reference_id: p.id, event_date }, copy: language => procedureAlertCopy({ title: p.title, what, days, date: what === 'due' ? p.due_on : p.appointment_on,
      time: p.appointment_time ? String(p.appointment_time).slice(0, 5) : '', office: p.office, left: mine.filter(d => !d.have).length, total: mine.length }, language) };
  });
  counts.procedure_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'pratiche', ...options });
}
