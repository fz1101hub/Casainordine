// Avviso della riunione di famiglia (lib/meeting.mjs), nel lavoro giornaliero: la mattina del giorno scelto, con l'ora e quante cose
// ci sono da dire.
import { meetingToday } from './meeting.mjs';
import { weekdayOf } from './school.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
// source: { time, count }.
export function meetingAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), count = Number(source?.count); if (!Number.isInteger(count) || count < 0) throw new TypeError('Invalid meeting alert');
  return { title: source.time ? translate(lang, 'server.meeting.titleTime', { time: source.time }) : translate(lang, 'server.meeting.title'), body: count ? translate(lang, 'server.meeting.points', { count }) : translate(lang, 'server.meeting.empty') };
}
export async function processMeetingAlerts(admin, today, counts, options = {}) {
  const due = [], spaceOf = r => (r.home_id ? `h:${r.home_id}` : `u:${r.user_id}`);
  try {
    const settings = await readAll(admin, 'home_meeting_settings', 'id,user_id,home_id,weekday,at_time', q => q.eq('weekday', weekdayOf(today)).order('id')); if (!settings.length) { counts.meeting_alerts = 0; return; }
    const [meetings, points] = await Promise.all([readAll(admin, 'home_meetings', 'id,user_id,home_id,held_on', q => q.eq('held_on', today).order('id')), readAll(admin, 'home_meeting_points', 'id,user_id,home_id,kind,meeting_id,created_at', q => q.is('meeting_id', null).order('id'))]);
    for (const one of settings) { const mine = rows => rows.filter(r => spaceOf(r) === spaceOf(one)), found = meetingToday({ settings: [one], meetings: mine(meetings), points: mine(points) }, today); if (found) due.push({ one, found }); }
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Riunione di famiglia: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.meeting_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ one, found }) => ({ item: { user_id: one.user_id, home_id: one.home_id || null }, event: { kind: 'meeting', reference_id: one.id, event_date: today }, copy: language => meetingAlertCopy(found, language) })), counts, { today, label: 'riunione di famiglia', ...options });
}
