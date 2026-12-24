// Avvisi di compleanni e ricorrenze (lib/occasions.mjs), nel lavoro giornaliero:
// - in anticipo (remind_days prima): l'avviso ha come data il giorno di preavviso; se un giro salta, o la
//   ricorrenza si aggiunge dentro il preavviso, parte lo stesso prima della festa, una volta sola;
// - il giorno stesso (l'avviso ha come data la ricorrenza).
// Tutta la casa tranne la persona festeggiata (about_user). Nessun regalo nel testo: le notifiche si
// leggono anche sullo schermo bloccato.
import { nextOccasion, yearsAt, noticeDay } from './occasions.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn, groupBy } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim();

// source: { kind, name, date, years, days } (days: quanti giorni mancano).
export function occasionAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), name = clean(source?.name), kind = source?.kind;
  if (!name || !['birthday', 'name_day', 'anniversary', 'other'].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(source?.date || '')) throw new TypeError('Invalid occasion alert');
  const what = translate(lang, `server.occasion.${kind}`, { name });
  const years = source.years ? translate(lang, kind === 'birthday' ? 'server.occasion.turns' : 'server.occasion.years', { count: source.years }) : '';
  const title = source.days <= 0 ? translate(lang, 'server.occasion.today', { what }) : source.days === 1 ? translate(lang, 'server.occasion.tomorrow', { what })
    : translate(lang, 'server.occasion.inDays', { what, count: source.days });
  return { title, body: [formatDate(source.date, lang), years].filter(Boolean).join(' · ') };
}

export function pendingOccasions(list, today) {
  const out = [];
  for (const o of list) {
    if (o.remind_days === null || o.remind_days === undefined) continue;
    const date = nextOccasion(o, today), days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5), notice = noticeDay(o, date);
    if (o.since_year && Number(date.slice(0, 4)) < Number(o.since_year)) continue;
    const source = { kind: o.kind, name: o.name, date, days, years: yearsAt(o, date) };
    if (date === today) out.push({ occasion: o, event_date: date, source });
    else if (notice <= today) out.push({ occasion: o, event_date: notice, source });
  }
  return out;
}

export async function processOccasionAlerts(admin, today, counts, options = {}) {
  let list;
  try { list = await readAll(admin, 'home_occasions', 'id,user_id,home_id,kind,name,month,day,since_year,about_user,remind_days', q => q.not('remind_days', 'is', null).order('id')); }
  catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Ricorrenze: ${String(error?.message || error).slice(0, 110)}`); return; }
  const pending = pendingOccasions(list, today);
  if (!pending.length) return;
  // Dove c'è una persona festeggiata, i destinatari sono gli altri della casa.
  let members;
  try {
    const homes = [...new Set(pending.filter(p => p.occasion.about_user && p.occasion.home_id).map(p => p.occasion.home_id))];
    members = groupBy(homes.length ? await readIn(admin, 'home_members', 'home_id,user_id', 'home_id', homes) : [], 'home_id');
  } catch (error) { counts.errors.push(`Ricorrenze (destinatari): ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = [];
  for (const { occasion: o, event_date, source } of pending) {
    const recipients = o.about_user && o.home_id ? (members.get(o.home_id) || []).map(m => m.user_id).filter(id => id !== o.about_user) : null;
    if (recipients && !recipients.length) continue;
    entries.push({ item: { user_id: o.user_id, home_id: o.home_id || null }, ...(recipients ? { recipients } : {}),
      event: { kind: 'occasion', reference_id: o.id, event_date }, copy: language => occasionAlertCopy(source, language) });
  }
  counts.occasion_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'ricorrenze', ...options });
}
