// Avvisi degli eventi di famiglia (lib/family-events.mjs), nel lavoro giornaliero: nei giorni di anticipo
// scelti e di nuovo il giorno prima, per ogni volta di un evento che si ripete.
import { clock, pendingEvents } from './family-events.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { title, date, days, at_time, place, people }.
export function eventAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 90), days = Number(source?.days);
  if (!what || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid event alert');
  const time = clock(source.at_time), people = (source.people || []).map(p => clean(p, 40)).filter(Boolean).join(', ');
  return { title: translate(lang, `server.event.${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon'}`, { what, date: formatDate(source.date, lang) }),
    body: [time ? translate(lang, 'server.school.time', { time }) : '', clean(source.place, 80), people ? translate(lang, 'server.event.with', { people }) : ''].filter(Boolean).join(' · ') || translate(lang, 'server.event.family') };
}

export async function processEventAlerts(admin, today, counts, options = {}) {
  let list;
  try {
    // Quelli che si ripetono possono essere cominciati molto prima.
    list = await readAll(admin, 'home_events', 'id,user_id,home_id,title,on_date,until_on,at_time,place,people,repeats,repeat_until,remind_days',
      q => q.not('remind_days', 'is', null).lte('on_date', addDaysISO(today, 14)).or(`on_date.gte.${today},repeats.neq.none`).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Eventi: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = pendingEvents(list, today).map(({ event, event_date, date, days }) => ({ item: { user_id: event.user_id, home_id: event.home_id || null },
    event: { kind: 'event', reference_id: event.id, event_date }, copy: language => eventAlertCopy({ ...event, date, days }, language) }));
  counts.event_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'eventi', ...options });
}
