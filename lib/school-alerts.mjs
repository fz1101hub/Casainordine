// Avvisi di scuola e attività (lib/school.mjs), nel lavoro giornaliero: verifiche, gite, colloqui, cose da
// consegnare e chiusure, nei giorni di anticipo scelti e il giorno prima, finché non sono segnati come fatti.
import { hour, pendingSchool } from './school.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { kind, title, name, on_date, at_time, place, bring, days } con i giorni che mancano.
export function schoolAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 80), name = clean(source?.name, 40), days = Number(source?.days);
  if (!what || !name || !['test', 'exam', 'trip', 'meeting', 'deadline', 'closed', 'other'].includes(source?.kind) || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid school alert');
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon', bring = clean(source.bring, 120);
  return { title: translate(lang, `server.school.${when}`, { what, name, date: formatDate(source.on_date, lang) }),
    body: [translate(lang, `server.school.kind.${source.kind}`), hour(source.at_time) ? translate(lang, 'server.school.time', { time: hour(source.at_time) }) : '', clean(source.place, 80), bring ? translate(lang, 'server.school.bring', { what: bring }) : ''].filter(Boolean).join(' · ') };
}

export async function processSchoolAlerts(admin, today, counts, options = {}) {
  let events, students;
  try {
    events = pendingSchool(await readAll(admin, 'home_student_events', 'id,student_id,kind,title,on_date,at_time,place,bring,remind_days,done_on',
      q => q.is('done_on', null).not('remind_days', 'is', null).gte('on_date', today).lte('on_date', addDaysISO(today, 14)).order('id')), today);
    counts.school_alerts = events.length;
    if (!events.length) return;
    students = new Map((await readIn(admin, 'home_students', 'id,user_id,home_id,name', 'id', [...new Set(events.map(p => p.event.student_id))], q => q.order('id'))).map(s => [s.id, s]));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Scuola: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = events.filter(p => students.has(p.event.student_id)).map(({ event, event_date, days }) => {
    const student = students.get(event.student_id);
    return { item: { user_id: student.user_id, home_id: student.home_id || null }, event: { kind: 'school', reference_id: event.id, event_date }, copy: language => schoolAlertCopy({ ...event, name: student.name, days }, language) };
  });
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'scuola', ...options });
}
