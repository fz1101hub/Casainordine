// Avvisi per colf, babysitter e badanti (lib/staff.mjs). Ogni giorno (lavoro giornaliero):
// - contributi INPS di un trimestre finito e non ancora segnati: da 10 giorni prima della scadenza
//   (il 10 del mese dopo) a una settimana dopo, con le ore segnate nel trimestre;
// - tredicesima a dicembre, finché non è segnata.
// A tutti i membri della casa (o a chi ha lo spazio personale), una volta per collaboratore e scadenza.
import { staffNotices } from './staff.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn } from './batch.mjs';
import { translate, normalizeLanguage, formatDate, localeFor } from './i18n.mjs';
import { numberFormat } from './formats.mjs';

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();

export function staffAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language), name = clean(source?.name);
  if (!name || typeof source?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new TypeError('Invalid staff alert');
  const date = formatDate(source.date, lang);
  if (source.type === 'thirteenth') return { title: translate(lang, 'server.staff.thirteenthTitle', { name }), body: translate(lang, 'server.staff.thirteenthBody', { year: source.year }) };
  if (source.type !== 'inps') throw new TypeError('Invalid staff alert');
  const hours = Number(source.hours) || 0;
  return { title: translate(lang, 'server.staff.inpsTitle', { name, date }),
    body: translate(lang, hours > 0 ? 'server.staff.inpsBodyHours' : 'server.staff.inpsBody', { quarter: source.quarter, year: source.year, hours: numberFormat(localeFor(lang), { maximumFractionDigits: 2 }).format(hours) }) };
}

export async function processStaffAlerts(admin, today, counts, options = {}) {
  let workers;
  try { workers = await readAll(admin, 'home_workers', 'id,user_id,home_id,name,started_on,ended_on,remind', q => q.eq('remind', true).order('id')); }
  catch (error) { if (!MISSING_TABLE.has(error?.code)) counts.errors.push(`Collaboratori: ${String(error?.message || error).slice(0, 110)}`); return; }
  if (!workers?.length) return;
  // Voci dall'inizio dell'anno scorso: bastano per i due trimestri guardati e la tredicesima.
  const from = `${Number(today.slice(0, 4)) - 1}-01-01`;
  let entries;
  try { entries = await readIn(admin, 'home_worker_entries', 'worker_id,kind,on_date,hours,period', 'worker_id', workers.map(w => w.id), q => q.gte('on_date', from)); }
  catch (error) { counts.errors.push(`Collaboratori (voci): ${String(error?.message || error).slice(0, 110)}`); return; }
  const list = [];
  for (const worker of workers) {
    for (const notice of staffNotices(worker, entries, today)) {
      list.push({ item: { user_id: worker.user_id, home_id: worker.home_id || null },
        event: { kind: 'staff', reference_id: worker.id, event_date: notice.event_date },
        copy: language => staffAlertCopy({ ...notice, name: worker.name, date: notice.event_date }, language) });
    }
  }
  counts.staff_alerts = list.length;
  if (list.length) await deliverAlerts(admin, list, counts, { today, label: 'collaboratori', ...options });
}
