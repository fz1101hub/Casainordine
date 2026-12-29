// Avviso delle vacanze dei figli (lib/breaks.mjs), nel lavoro giornaliero: giorni senza scuola in cui non c'è ancora nessuno che stia
// con loro, due settimane prima e tre giorni prima. Lo riceve solo chi ha scritto i turni o il piano di una vacanza.
import { BREAK_ALERT_DAYS, pendingBreaks } from './breaks.mjs';
import { withPeriods } from './custody.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { formatDate, normalizeLanguage, translate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// source: quello che restituisce pendingBreaks.
export function breakAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), count = Number(source?.count); if (!Number.isInteger(count) || count < 1 || !source.from || !source.until) throw new TypeError('Invalid break alert');
  const from = formatDate(source.from, lang), to = formatDate(source.until, lang), title = clean(source.title, 80);
  return { title: translate(lang, 'server.break.title', { count, date: from }), body: [title, translate(lang, count === 1 ? 'server.break.bodyOne' : 'server.break.body', { from, to })].filter(Boolean).join(' · ') };
}
export async function processBreakAlerts(admin, today, counts, options = {}) {
  const due = [], from = addDaysISO(today, -8), to = addDaysISO(today, BREAK_ALERT_DAYS[0] + 61), spaceOf = r => (r.home_id ? `h:${r.home_id}` : `u:${r.user_id}`);
  try {
    const plans = await readAll(admin, 'home_break_plans', 'id,user_id,home_id,student_id,from_on,until_on,who,starts_at,ends_at,state', q => q.gte('until_on', from).order('id'));
    const students = (await readAll(admin, 'home_students', 'id,user_id,home_id,name,term_start,term_end,level', q => q.order('id'))).filter(s => s.level !== 'university'); if (!students.length) { counts.break_alerts = 0; return; }
    const scoped = (table, columns, refine = q => q) => readAll(admin, table, columns, q => refine(q).order('id')), under = (table, columns, key, list, refine) => (list.length ? readIn(admin, table, columns, key, list.map(r => r.id), q => refine(q).order('id')) : []);
    const [shifts, custody, covers, studentSlots, studentEvents] = await Promise.all([scoped('home_shifts', 'id,user_id,home_id,who,starts_on,ends_on,slots,margin_minutes,roster,sleep_until'), scoped('home_custody', 'id,user_id,home_id,children,home_a,home_b,here,parent_a,parent_b,starts_on,ends_on,nights', q => q.or(`ends_on.is.null,ends_on.gte.${today}`)),
      scoped('home_covers', 'id,user_id,home_id,on_date,starts_at,ends_at,who,children,state', q => q.gte('on_date', today).lte('on_date', to)), under('home_student_slots', 'id,student_id,kind,weekday,from_on,until_on', 'student_id', students, q => q.eq('kind', 'school')), under('home_student_events', 'id,student_id,kind,title,on_date,until_on', 'student_id', students, q => q.eq('kind', 'closed').lte('on_date', to))]);
    const [shiftDays, periods, custodyDays] = await Promise.all([under('home_shift_days', 'id,shift_id,on_date,slot,kind', 'shift_id', shifts, q => q.gte('on_date', from).lte('on_date', to)), under('home_custody_periods', '*', 'custody_id', custody, q => q), under('home_custody_days', 'id,custody_id,on_date,place', 'custody_id', custody, q => q.gte('on_date', from).lte('on_date', to))]), calendars = withPeriods(custody, periods);
    for (const space of new Set(students.map(spaceOf))) {
      const mine = rows => rows.filter(r => spaceOf(r) === space), kids = mine(students), ids = new Set(kids.map(s => s.id)), own = rows => rows.filter(r => ids.has(r.student_id));
      const found = pendingBreaks({ students: kids, studentSlots: own(studentSlots), studentEvents: own(studentEvents), shifts: mine(shifts), shiftDays, custody: mine(calendars), custodyDays, covers: mine(covers), breakPlans: mine(plans) }, today);
      if (found) due.push({ kid: kids[0], found });
    }
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Vacanze dei figli: ${String(error?.message || error).slice(0, 110)}`); return; }
  counts.break_alerts = due.length;
  if (due.length) await deliverAlerts(admin, due.map(({ kid, found: { event_date, ...source } }) => ({ item: { user_id: kid.user_id, home_id: kid.home_id || null }, event: { kind: 'break', reference_id: kid.id, event_date }, copy: language => breakAlertCopy(source, language) })), counts, { today, label: 'vacanze dei figli', ...options });
}
