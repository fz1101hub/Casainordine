// Avviso della sera (migrate_v96_avviso_sera.sql): una sola notifica, all'ora scelta, con quello che serve
// domani. Funzioni pure per lib/evening-alerts.mjs: che cosa mettere e come scriverlo in una riga.
// - scuola con qualcosa da portare o un cambio di chi accompagna, sport, verifiche ed eventi, rifiuti da
//   esporre, faccende, chi lavora con un turno che cambia, visite, cose che scadono; i pasti no: stanno nel menu;
// - il nome di una visita medica o di una medicina solo a chi può vederlo (showHealthDetails,
//   lib/medicines.mjs), come negli altri avvisi.
import { addDaysISO } from './dates.mjs';
import { agendaItems } from './agenda.mjs';
import { agendaExtra, agendaTitle } from './agenda-text.mjs';
import { schoolToday } from './school.mjs';
import { shiftNotes } from './shifts.mjs';
import { rideParents } from './custody.mjs';
import { withLessons } from './lessons.mjs';
import { formatMoney, normalizeLanguage, translate } from './i18n.mjs';

export { EVENING_HOURS, eveningHour } from './evening-hours.mjs';
export const EVENING_ROWS = 6;
const ORDER = ['shift', 'school', 'work', 'event', 'health', 'waste', 'chore', 'task', 'bill', 'installment', 'tax'];
const rank = kind => { const n = ORDER.indexOf(kind); return n < 0 ? ORDER.length : n; };

export function eveningItems(sources = {}, today) {
  const tomorrow = addDaysISO(today, 1), out = agendaItems(sources, { from: tomorrow, to: tomorrow, today }).filter(i => i.date === tomorrow && i.kind !== 'meal');
  for (const s of withLessons(schoolToday(sources.students || [], { slots: sources.studentSlots, rides: sources.studentRides, events: sources.studentEvents, parentOf: rideParents(sources.custody, sources.custodyDays) }, today), sources.students || [], sources.lessons, sources.studentEvents, today)) if (s.date === tomorrow)
    out.push({ id: `school-${s.id}`, kind: 'school', sub: 'lessons', date: tomorrow, title: s.student.name, detail: s.slot ? '' : (s.subjects || []).join(', '), time: s.time || null, bring: s.bring, takes: s.takes, collects: s.collects });
  return [...out, ...shiftNotes(sources.shifts, sources.shiftDays, tomorrow)];
}
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
function line(item, tr, lang) {
  if (item.kind === 'health' && !item.open) return [item.time, tr('agenda.kind.health')].filter(Boolean).join(' ');
  if (item.kind === 'food' && item.hidden) return tr('server.food.medicine');
  const extra = [agendaExtra(item, tr), item.kind !== 'voucher' && item.cents > 0 ? formatMoney(item.cents / 100, lang) : ''].filter(Boolean).join(', ').replaceAll(' · ', ', ');
  return clean([item.time, agendaTitle(item, tr, { tax: true, doc: true, waste: true }), extra ? `(${extra})` : ''].filter(Boolean).join(' '), 140);
}
// items: le voci di tutte le case della persona; quelle di salute con open se può vederne il nome.
export function eveningCopy(items = [], language = 'it') {
  const lang = normalizeLanguage(language), tr = (key, params) => translate(lang, key, params);
  if (!items.length) throw new TypeError('Nothing for tomorrow');
  const rows = [...items].sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || String(a.time || '').localeCompare(String(b.time || '')) || rank(a.kind) - rank(b.kind) || a.id.localeCompare(b.id)).map(i => line(i, tr, lang));
  const more = rows.length - EVENING_ROWS;
  return { title: tr('server.evening.title', { count: rows.length }), body: [...rows.slice(0, EVENING_ROWS), more > 0 ? tr('server.evening.more', { count: more }) : ''].filter(Boolean).join('; ') };
}
