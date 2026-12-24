// Avviso delle assemblee di condominio (lib/condo.mjs), nel lavoro giornaliero: remind_days prima del giorno
// in cui l'assemblea si tiene di solito (la seconda convocazione, se c'è) e il giorno stesso, a tutta la
// casa. Un giro saltato si recupera prima dell'assemblea; chi ha segnato «non partecipo» non lo riceve più.
import { meetingDay, meetingTime } from './condo.mjs';
import { addDaysISO } from './dates.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();

// source: { name, date, time, place, days, proxy }.
export function condoAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), name = clean(source?.name);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(source?.date || '')) throw new TypeError('Invalid condo alert');
  const title = source.days <= 0 ? translate(lang, 'server.condo.today') : source.days === 1 ? translate(lang, 'server.condo.tomorrow') : translate(lang, 'server.condo.inDays', { count: source.days });
  return { title, body: [name, formatDate(source.date, lang), source.time, clean(source.place), source.proxy ? translate(lang, 'server.condo.proxy') : ''].filter(Boolean).join(' · ') };
}

export function pendingMeetings(meetings, today) {
  const out = [];
  for (const m of meetings) {
    if (m.remind_days === null || m.remind_days === undefined || m.attendance === 'absent') continue;
    const date = meetingDay(m), notice = addDaysISO(date, -Number(m.remind_days));
    if (date < today || notice > today) continue;
    out.push({ meeting: m, event_date: date === today ? date : notice, date, days: Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5) });
  }
  return out;
}

export async function processCondoAlerts(admin, today, counts, options = {}) {
  let pending, condos;
  try {
    // La prima convocazione è al massimo pochi giorni prima della seconda: 60 giorni bastano per entrambe.
    const meetings = await readAll(admin, 'home_condo_meetings', 'id,user_id,home_id,condo_id,first_on,first_time,second_on,second_time,place,attendance,remind_days',
      q => q.not('remind_days', 'is', null).gte('first_on', addDaysISO(today, -60)).lte('first_on', addDaysISO(today, 31)).order('id'));
    pending = pendingMeetings(meetings, today);
    if (!pending.length) return;
    condos = new Map((await readIn(admin, 'home_condos', 'id,name', 'id', [...new Set(pending.map(p => p.meeting.condo_id))])).map(c => [c.id, c.name]));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Condominio: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = pending.filter(p => condos.get(p.meeting.condo_id)).map(({ meeting: m, event_date, date, days }) => ({ item: { user_id: m.user_id, home_id: m.home_id || null },
    event: { kind: 'condo', reference_id: m.id, event_date }, copy: language => condoAlertCopy({ name: condos.get(m.condo_id), date, days, time: meetingTime(m), place: m.place, proxy: m.attendance === 'proxy' }, language) }));
  counts.condo_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'condominio', ...options });
}
