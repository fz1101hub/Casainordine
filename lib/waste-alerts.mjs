// Avviso della sera prima per la raccolta differenziata (lib/waste.mjs). Ogni ora
// (/api/cron/waste, migrate_v79_cron_differenziata.sql), dalle 17 alle 23 di Roma:
// - per ogni spazio con ritiri domani (promemoria acceso, giorni speciali compresi) un avviso «waste»
//   con i tipi da esporre;
// - per ogni appuntamento degli ingombranti di domani (promemoria acceso, non ancora fatto) un avviso.
// Lo riceve chi ha scelto quell'ora o una prima (user_alert_preferences.waste_hour, di solito le 20):
// chi sceglie le 22 lo riceve al giro delle 22. user_alerts è unico per persona, tipo, voce e giorno:
// ognuno lo riceve una volta sola. Le push partono anche nell'orario silenzioso: è un promemoria
// chiesto per quell'ora (come quelli della salute). Chi ha scelto l'avviso della sera (evening_hour, v96) non
// riceve questo: i ritiri di domani sono già lì (lib/evening-alerts.mjs).
import { collectionsBetween, ruleName, wasteHour, WASTE_HOURS } from './waste.mjs';
import { romeParts } from './health.mjs';
import { eveningHour } from './evening-hours.mjs';
import { addDaysISO } from './dates.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn, groupBy } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';
import { sendPush as realSendPush, configuredPush } from './push.mjs';

// Tabelle o colonne non ancora create (migrate_v79 non eseguita): niente da fare, nessun errore.
const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();
const checkDate = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Invalid waste alert date'); };

// Testo dell'avviso nella lingua di chi lo riceve: i nomi dei ritiri si traducono qui.
export function wasteAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language);
  checkDate(source?.date);
  const tr = (key, params) => translate(lang, key, params);
  const names = (source.rules || []).map(rule => clean(ruleName(rule, tr))).filter(Boolean);
  if (!names.length) throw new TypeError('Missing waste names');
  const notes = (source.rules || []).map(r => clean(r.notes)).filter(Boolean);
  return { title: translate(lang, 'server.waste.title', { names: names.join(', ') }),
    body: translate(lang, notes.length ? 'server.waste.bodyNotes' : 'server.waste.body', { date: formatDate(source.date, lang), notes: notes.join(' · ') }) };
}

export function bulkyAlertCopy(source, language = 'it') {
  const lang = normalizeLanguage(language);
  checkDate(source?.date);
  const notes = clean(source.notes);
  return { title: translate(lang, 'server.waste.bulkyTitle'),
    body: translate(lang, notes ? 'server.waste.bulkyBodyNotes' : 'server.waste.bulkyBody', { date: formatDate(source.date, lang), notes }) };
}

// Chi tra `users` ha l'ora dell'avviso arrivata (preferenza, o le 20).
function due(users, hours, hour) {
  return users.filter(id => wasteHour(hours.get(id)) <= hour);
}

export async function processWasteAlerts(admin, now, counts, options = {}) {
  const { date: today, time } = romeParts(now);
  const hour = Number(time.slice(0, 2));
  if (hour < WASTE_HOURS[0]) return; // prima delle 17 nessuno aspetta l'avviso
  const tomorrow = addDaysISO(today, 1);
  let rules, days;
  try {
    rules = await readAll(admin, 'home_waste_rules', 'id,user_id,home_id,kind,label,weekdays,every_weeks,start_on,notes,remind', q => q.eq('remind', true).order('id'));
    days = await readAll(admin, 'home_waste_days', 'id,user_id,home_id,type,rule_id,on_date,to_date,notes,remind,done',
      q => q.or(`on_date.eq.${tomorrow},to_date.eq.${tomorrow}`).order('id'));
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Differenziata: ${String(error?.message || error).slice(0, 110)}`); return; }
  const space = row => row.home_id || `u:${row.user_id}`;
  const rulesBy = new Map(), daysBy = new Map();
  for (const r of rules) { const k = space(r); if (!rulesBy.has(k)) rulesBy.set(k, []); rulesBy.get(k).push(r); }
  for (const d of days) { const k = space(d); if (!daysBy.has(k)) daysBy.set(k, []); daysBy.get(k).push(d); }
  const found = [];
  for (const key of new Set([...rulesBy.keys(), ...daysBy.keys()])) {
    const list = rulesBy.get(key) || [], special = daysBy.get(key) || [];
    const [day] = collectionsBetween(list, special, tomorrow, tomorrow);
    const sample = list[0] || special[0];
    if (day?.items.length) found.push({ sample, kind: 'collection', rules: day.items.map(x => x.rule) });
    for (const b of day?.bulky || []) if (b.remind) found.push({ sample: b, kind: 'bulky', day: b });
  }
  if (!found.length) return;
  // Destinatari: i membri della casa (o chi ha lo spazio personale) con l'ora arrivata.
  let members, hours;
  const inEvening = new Set();
  try {
    const homes = [...new Set(found.map(f => f.sample.home_id).filter(Boolean))];
    members = groupBy(homes.length ? await readIn(admin, 'home_members', 'home_id,user_id', 'home_id', homes) : [], 'home_id');
    const users = [...new Set([...found.map(f => f.sample.user_id), ...[...members.values()].flat().map(m => m.user_id)])];
    hours = new Map();
    const preferences = columns => readIn(admin, 'user_alert_preferences', columns, 'user_id', users);
    // Prima della v96 l'ora della sera non c'è.
    try { for (const p of await preferences('user_id,waste_hour,evening_hour').catch(error => { if (MISSING.has(error?.code)) return preferences('user_id,waste_hour'); throw error; })) { hours.set(p.user_id, p.waste_hour); if (eveningHour(p.evening_hour) !== null) inEvening.add(p.user_id); } }
    catch (error) { if (!MISSING.has(error?.code)) throw error; }
  } catch (error) { counts.errors.push(`Differenziata (destinatari): ${String(error?.message || error).slice(0, 110)}`); return; }
  const entries = [];
  for (const f of found) {
    const everyone = (f.sample.home_id ? (members.get(f.sample.home_id) || []).map(m => m.user_id) : [f.sample.user_id]).filter(id => !inEvening.has(id));
    const recipients = due(everyone, hours, hour);
    if (!recipients.length) continue;
    const item = { user_id: f.sample.user_id, home_id: f.sample.home_id || null };
    if (f.kind === 'collection') {
      entries.push({ item, recipients, event: { kind: 'waste', reference_id: f.sample.home_id || f.sample.user_id, event_date: tomorrow },
        copy: language => wasteAlertCopy({ rules: f.rules, date: tomorrow }, language) });
    } else {
      entries.push({ item, recipients, event: { kind: 'waste', reference_id: f.day.id, event_date: tomorrow },
        copy: language => bulkyAlertCopy({ notes: f.day.notes, date: tomorrow }, language) });
    }
  }
  counts.waste_alerts = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'differenziata', ignoreQuiet: true, now, ...options });
}

// Il giro di ogni ora (app/api/cron/waste).
export async function runWasteAlerts(admin, { now = new Date(), push = { configured: configuredPush, send: realSendPush } } = {}) {
  const counts = { errors: [] };
  await processWasteAlerts(admin, now, counts, { sendPush: push.send, configuredPush: () => push.configured() });
  return { status: counts.errors.length ? 207 : 200, body: { ok: !counts.errors.length, at: now.toISOString(), ...counts } };
}
