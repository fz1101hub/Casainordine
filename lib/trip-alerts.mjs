// Avvisi dei viaggi (lib/trips.mjs), nel lavoro giornaliero: tre giorni e un giorno prima della partenza, con quante
// cose mancano in valigia e il primo orario del giorno.
import { bookingOrder, pendingTrips } from './trips.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: { title, starts_on, days, left, total, first } con first la prima prenotazione della partenza ({ title, time }).
export function tripAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), what = clean(source?.title, 80), days = Number(source?.days), left = Number(source?.left) || 0, total = Number(source?.total) || 0;
  if (!what || !Number.isInteger(days) || days < 0) throw new TypeError('Invalid trip alert');
  const first = source.first ? [source.first.time, clean(source.first.title, 60)].filter(Boolean).join(' ') : '';
  return { title: translate(lang, `server.trip.${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon'}`, { what, date: formatDate(source.starts_on, lang) }),
    body: [first, !total ? translate(lang, 'server.trip.noList') : left ? translate(lang, 'server.trip.left', { count: left }) : translate(lang, 'server.trip.ready')].filter(Boolean).join(' · ') };
}

export async function processTripAlerts(admin, today, counts, options = {}) {
  let due, items = [], bookings = [];
  try {
    due = pendingTrips(await readAll(admin, 'home_trips', 'id,user_id,home_id,title,starts_on,ends_on,remind', q => q.eq('remind', true).gte('starts_on', today).lte('starts_on', addDaysISO(today, 3)).order('id')), today);
    const ids = due.map(d => d.trip.id);
    if (ids.length) [items, bookings] = await Promise.all([readIn(admin, 'home_trip_items', 'id,trip_id,packed', 'trip_id', ids, q => q.order('id')),
      readIn(admin, 'home_trip_bookings', 'id,trip_id,title,on_date,at_time', 'trip_id', ids, q => q.lte('on_date', addDaysISO(today, 3)).order('id'))]);
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Viaggi: ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = due.map(({ trip, event_date, days }) => {
    const mine = items.filter(i => i.trip_id === trip.id), first = bookings.filter(b => b.trip_id === trip.id && b.on_date === trip.starts_on && b.at_time).sort(bookingOrder)[0];
    return { item: { user_id: trip.user_id, home_id: trip.home_id || null }, event: { kind: 'trip', reference_id: trip.id, event_date },
      copy: language => tripAlertCopy({ ...trip, days, left: mine.filter(i => !i.packed).length, total: mine.length, first: first ? { title: first.title, time: String(first.at_time).slice(0, 5) } : null }, language) };
  });
  counts.trip_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'viaggi', ...options });
}
