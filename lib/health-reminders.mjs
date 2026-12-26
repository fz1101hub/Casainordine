// Promemoria della salute (lib/health.mjs). Ogni 5 minuti (/api/cron/health, pg_cron):
// - le dosi arrivate all'orario negli ultimi 30 minuti diventano righe «in attesa» di health_doses
//   (una per terapia e orario: se la dose è già segnata presa o saltata non parte niente) e avvisi
//   «health» a chi segue la persona, o a tutti i membri della casa;
// - i promemoria delle visite (il giorno prima alle 18, la mattina alle 8, un'ora prima) si segnano
//   in health_reminders_sent, una volta sola, e diventano avvisi.
// Le push partono anche nell'orario silenzioso: sono promemoria chiesti per quell'ora. Il nome del
// farmaco o della visita c'è solo per chi ha acceso health_push_details.
// Ogni giorno (lavoro giornaliero) le confezioni delle Scorte che finiscono entro 5 giorni.
import { romeParts, hhmm, dueDoses, dueAppointmentReminders, stockEstimates, addDays, vaccineNotices, screeningNotices, HEALTH_LIMITS } from './health.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { readAll, readIn, upsertMany, byKey } from './batch.mjs';
import { translate, normalizeLanguage, formatDate } from './i18n.mjs';
import { sendPush as realSendPush, configuredPush } from './push.mjs';

const SKIP = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']); // migrate_v60 non ancora eseguita
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();
const firstDue = list => new Date(Math.min(...list.map(x => Date.parse(x.due_at)))).toISOString();
const fail = (counts, what, error) => counts.errors.push(`${what}: ${String(error?.message || error).slice(0, 110)}`);

export function doseAlertCopy(source, language = 'it', details = false) {
  const lang = normalizeLanguage(language), person = clean(source?.person), name = clean(source?.name), dose = clean(source?.dose);
  const time = hhmm(source?.time);
  if (!person || !/^\d{2}:\d{2}$/.test(time)) throw new TypeError('Invalid dose alert');
  return { title: translate(lang, 'server.health.doseTitle', { person }),
    body: details && name ? translate(lang, 'server.health.doseBody', { time, name, dose: dose ? ` (${dose})` : '' }) : translate(lang, 'server.health.doseBodyPrivate', { time }) };
}

export function appointmentAlertCopy(source, language = 'it', details = false) {
  const lang = normalizeLanguage(language), person = clean(source?.person), title = clean(source?.title), place = clean(source?.place);
  if (!person || !['day_before', 'same_morning', 'hour_before'].includes(source?.code)) throw new TypeError('Invalid appointment alert');
  const time = source.time ? hhmm(source.time) : '';
  const what = details && title ? `${title}${place ? ` (${place})` : ''}` : translate(lang, 'server.health.kind.' + (source.kind || 'other'));
  const at = time ? translate(lang, 'server.health.at', { time }) : '';
  const key = { day_before: 'server.health.dayBefore', same_morning: 'server.health.sameMorning', hour_before: 'server.health.hourBefore' }[source.code];
  return { title: translate(lang, 'server.health.appointmentTitle', { person }), body: translate(lang, key, { at, time, what }) };
}

export function stockAlertCopy(source, language = 'it', details = false) {
  const lang = normalizeLanguage(language), name = clean(source?.name);
  if (typeof source?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new TypeError('Invalid stock alert');
  const date = formatDate(source.date, lang);
  return { title: details && name ? translate(lang, 'server.health.stockTitle', { name }) : translate(lang, 'server.health.stockTitlePrivate'),
    body: translate(lang, 'server.health.stockBody', { count: Math.max(0, Number(source.days) || 0), date }) };
}

// Dettagli (nome del farmaco, titolo e luogo della visita, vaccini): solo a chi li vuole
// (health_push_details) e solo per le persone che ha inserito lui (scelta dell'utente del 1° dicembre
// 2026, dopo l'audit). Prima chi accendeva i dettagli vedeva sul telefono, nell'email e nel calendario
// le medicine e le visite di tutti i membri della casa; agli altri resta il tipo (dose, visita, vaccino).
export const showHealthDetails = (details, person, userId) => Boolean(userId && details?.has(userId) && person?.user_id === userId);

// Chi riceve gli avvisi di una persona (chi l'ha scritta, o i membri della casa) e chi vuole i dettagli.
async function detailsFor(admin, people) {
  const homes = [...new Set(people.map(p => p.home_id).filter(Boolean))];
  const members = homes.length ? await readIn(admin, 'home_members', 'home_id,user_id', 'home_id', homes) : [];
  const users = [...new Set([...people.map(p => p.user_id), ...members.map(m => m.user_id)])];
  const prefs = users.length ? await readIn(admin, 'user_alert_preferences', 'user_id,health_push_details', 'user_id', users) : [];
  return new Set(prefs.filter(p => p.health_push_details === true).map(p => p.user_id));
}

export async function processHealthReminders(admin, now, counts, options = {}) {
  const today = romeParts(now).date;
  let therapies, appointments;
  try {
    therapies = (await readAll(admin, 'health_therapies', 'id,person_id,name,dose,times,every_days,weekdays,start_on,end_on,remind',
      q => q.eq('remind', true).lte('start_on', today).or(`end_on.is.null,end_on.gte.${addDays(today, -1)}`).order('id')));
    appointments = await readAll(admin, 'health_appointments', 'id,person_id,kind,title,on_date,at_time,place,reminders,done_on',
      q => q.is('done_on', null).gte('on_date', today).lte('on_date', addDays(today, 1)).order('id'));
  } catch (error) { if (!SKIP.has(error?.code)) fail(counts, 'Salute', error); return; }
  const doses = dueDoses(therapies, now);
  const visits = dueAppointmentReminders(appointments, now);
  if (!doses.length && !visits.length) return;
  let people, details;
  try {
    people = byKey(await readIn(admin, 'health_people', 'id,user_id,home_id,name', 'id', [...new Set([...doses.map(d => d.therapy.person_id), ...visits.map(v => v.appointment.person_id)])]), 'id');
    details = await detailsFor(admin, [...people.values()]);
  } catch (error) { fail(counts, 'Salute (persone)', error); return; }
  const entries = [];
  // Dosi: si scrivono «in attesa» e si avvisa per tutte quelle della finestra ancora in attesa. L'avviso è uno
  // solo per persona e dose (user_alerts), quindi ripetere non raddoppia; prima si avvisava solo per le righe
  // appena scritte, e una lettura andata male in quel giro faceva perdere il promemoria per sempre.
  if (doses.length) {
    let inserted = [];
    try {
      await upsertMany(admin, 'health_doses', doses.map(d => ({ therapy_id: d.therapy.id, due_at: d.due_at, status: 'pending' })), { onConflict: 'therapy_id,due_at', ignoreDuplicates: true }, 'id');
      inserted = await readIn(admin, 'health_doses', 'id,therapy_id,due_at', 'therapy_id', [...new Set(doses.map(d => d.therapy.id))], q => q.eq('status', 'pending').gte('due_at', firstDue(doses)).order('id'));
    }
    catch (error) { fail(counts, 'Salute (dosi)', error); }
    for (const row of inserted) {
      const dose = doses.find(d => d.therapy.id === row.therapy_id && Date.parse(d.due_at) === Date.parse(row.due_at));
      const person = dose && people.get(dose.therapy.person_id);
      if (!person) continue;
      entries.push({ urgent: true, item: { user_id: person.user_id, home_id: person.home_id }, event: { kind: 'health', reference_id: row.id, event_date: romeParts(row.due_at).date },
        copy: (language, userId) => doseAlertCopy({ person: person.name, name: dose.therapy.name, dose: dose.therapy.dose, time: dose.time }, language, showHealthDetails(details, person, userId)) });
    }
  }
  if (visits.length) {
    let inserted = [];
    try {
      await upsertMany(admin, 'health_reminders_sent', visits.map(v => ({ appointment_id: v.appointment.id, code: v.code, due_at: v.due_at })), { onConflict: 'appointment_id,code,due_at', ignoreDuplicates: true }, 'id');
      inserted = await readIn(admin, 'health_reminders_sent', 'id,appointment_id,code,due_at', 'appointment_id', [...new Set(visits.map(v => v.appointment.id))], q => q.gte('due_at', firstDue(visits)).order('id'));
    }
    catch (error) { fail(counts, 'Salute (visite)', error); }
    for (const row of inserted) {
      const visit = visits.find(v => v.appointment.id === row.appointment_id && v.code === row.code && Date.parse(v.due_at) === Date.parse(row.due_at));
      const person = visit && people.get(visit.appointment.person_id);
      if (!person) continue;
      const a = visit.appointment;
      entries.push({ urgent: row.code !== 'day_before', item: { user_id: person.user_id, home_id: person.home_id }, event: { kind: 'health', reference_id: row.id, event_date: romeParts(row.due_at).date },
        copy: (language, userId) => appointmentAlertCopy({ person: person.name, code: row.code, kind: a.kind, title: a.title, place: a.place, time: a.at_time }, language, showHealthDetails(details, person, userId)) });
    }
  }
  counts.health_reminders = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'salute', ignoreQuiet: true, now, ...options });
}

// Lavoro giornaliero: medicine delle Scorte che finiscono entro 5 giorni (un avviso per confezione e data).
export async function processHealthStock(admin, today, counts, options = {}) {
  let therapies;
  try { therapies = await readAll(admin, 'health_therapies', 'id,person_id,name,times,every_days,weekdays,start_on,end_on,stock_item_id,stock_use', q => q.not('stock_item_id', 'is', null).lte('start_on', today).order('id')); }
  catch (error) { if (!SKIP.has(error?.code)) fail(counts, 'Salute (scorte)', error); return; }
  therapies = therapies.filter(t => !t.end_on || t.end_on >= today);
  if (!therapies.length) return;
  let stock, people, details;
  try {
    stock = await readIn(admin, 'home_stock_items', 'id,name,quantity', 'id', [...new Set(therapies.map(t => t.stock_item_id))]);
    people = byKey(await readIn(admin, 'health_people', 'id,user_id,home_id,name', 'id', [...new Set(therapies.map(t => t.person_id))]), 'id');
    details = await detailsFor(admin, [...people.values()]);
  } catch (error) { fail(counts, 'Salute (scorte)', error); return; }
  // Una volta per confezione: la data in cui finisce si ricalcola ogni giorno e, se le dosi non si segnano, va
  // avanti; prima ogni mattina partiva un avviso nuovo. Si ripete solo se la data si è spostata di una settimana.
  const estimates = [...stockEstimates(therapies, stock, today).values()].filter(e => e.low), told = new Map();
  try {
    for (const a of await readIn(admin, 'user_alerts', 'reference_id,event_date', 'reference_id', estimates.map(e => e.item.id), q => q.eq('kind', 'health').gte('event_date', addDays(today, -7))))
      if (!told.has(a.reference_id) || told.get(a.reference_id) < a.event_date) told.set(a.reference_id, a.event_date);
  } catch (error) { fail(counts, 'Salute (scorte)', error); return; }
  const entries = [];
  for (const estimate of estimates) {
    if (told.has(estimate.item.id) && estimate.runs_out_on < addDays(told.get(estimate.item.id), 7)) continue;
    const person = people.get(therapies.find(t => t.stock_item_id === estimate.item.id)?.person_id);
    if (!person) continue;
    entries.push({ item: { user_id: person.user_id, home_id: person.home_id }, event: { kind: 'health', reference_id: estimate.item.id, event_date: estimate.runs_out_on },
      copy: (language, userId) => stockAlertCopy({ name: estimate.item.name, days: estimate.days, date: estimate.runs_out_on }, language, showHealthDetails(details, person, userId)) });
  }
  counts.health_stock = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'salute (scorte)', ...options });
}

// Calendario vaccinale e bilanci di salute: avviso due settimane prima di ogni tappa non ancora
// prenotata né fatta. Le chiavi «bds_N» sono i bilanci dal pediatra, le altre i vaccini.
const stepName = (lang, key) => (/^bds_\d+$/.test(key) ? translate(lang, 'health.checkup', { number: Number(key.slice(4)) }) : translate(lang, 'health.vaccine.' + key));
export function vaccineAlertCopy(source, language = 'it', details = false) {
  const lang = normalizeLanguage(language), person = clean(source?.person);
  if (!person || typeof source?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new TypeError('Invalid vaccine alert');
  const date = formatDate(source.date, lang), keys = source.keys || [];
  const checkups = keys.filter(k => /^bds_\d+$/.test(k)).length, kind = !checkups ? 'vaccine' : checkups === keys.length ? 'checkup' : 'steps';
  const names = keys.map(key => stepName(lang, key)).join(', ');
  return { title: translate(lang, `server.health.${kind}Title`, { person }),
    body: details && names ? translate(lang, `server.health.${kind === 'checkup' ? 'checkup' : 'vaccine'}Body`, { date, names }) : translate(lang, `server.health.${kind}BodyPrivate`, { date }) };
}

// Prevenzione: screening dell'ASL e controlli consigliati da fare (senza nomi se i dettagli sono spenti).
export function screeningAlertCopy(source, language = 'it', details = false) {
  const lang = normalizeLanguage(language), person = clean(source?.person);
  if (!person) throw new TypeError('Invalid screening alert');
  const names = (source.keys || []).map(key => translate(lang, 'health.screening.' + key)).join(', ');
  return { title: translate(lang, 'server.health.screeningTitle', { person }),
    body: details && names ? translate(lang, 'server.health.screeningBody', { names }) : translate(lang, 'server.health.screeningBodyPrivate') };
}

export async function processVaccinePlan(admin, today, counts, options = {}) {
  let people;
  try { people = await readAll(admin, 'health_people', 'id,user_id,home_id,name,birth_on,vaccine_plan,checkup_plan,screening_plan,sex', q => q.or('vaccine_plan.neq.off,checkup_plan.is.true,screening_plan.is.true').not('birth_on', 'is', null).order('id')); }
  catch (error) { if (!SKIP.has(error?.code)) fail(counts, 'Salute (vaccini)', error); return; }
  if (!people.length) return;
  let appointments, details;
  try {
    appointments = await readIn(admin, 'health_appointments', 'id,person_id,schedule_key,done_on', 'person_id', people.map(p => p.id), q => q.not('schedule_key', 'is', null));
    details = await detailsFor(admin, people);
  } catch (error) { fail(counts, 'Salute (vaccini)', error); return; }
  const entries = vaccineNotices(people, appointments, today).map(n => ({ item: { user_id: n.person.user_id, home_id: n.person.home_id },
    event: { kind: 'health', reference_id: n.person.id, event_date: n.from },
    copy: (language, userId) => vaccineAlertCopy({ person: n.person.name, date: n.from, keys: n.items.map(i => i.key) }, language, showHealthDetails(details, n.person, userId)) }));
  // L'avviso è unico per persona e data (user_alerts: utente, tipo, riferimento, data): uno
  // screening con la stessa data di una tappa dei vaccini o dei bilanci si aggiunge a quell'avviso,
  // altrimenti andrebbe perso (per esempio richiamo dei 5 anni e dentista lo stesso giorno).
  const byDate = new Map(entries.map(e => [`${e.event.reference_id}|${e.event.event_date}`, e]));
  for (const n of screeningNotices(people, appointments, today)) {
    const copy = (language, userId) => screeningAlertCopy({ person: n.person.name, keys: n.items.map(i => i.key) }, language, showHealthDetails(details, n.person, userId));
    const same = byDate.get(`${n.person.id}|${n.event}`);
    if (same) {
      const first = same.copy;
      same.copy = (language, userId) => { const a = first(language, userId), b = copy(language, userId); return { title: a.title, body: `${a.body} ${b.body}` }; };
      continue;
    }
    entries.push({ item: { user_id: n.person.user_id, home_id: n.person.home_id }, event: { kind: 'health', reference_id: n.person.id, event_date: n.event }, copy });
  }
  counts.health_vaccines = entries.length;
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, label: 'salute (vaccini)', ...options });
}

// Il giro ogni 5 minuti (app/api/cron/health).
export async function runHealthReminders(admin, { now = new Date(), push = { configured: configuredPush, send: realSendPush } } = {}) {
  const counts = { errors: [] };
  await processHealthReminders(admin, now, counts, { sendPush: push.send, configuredPush: () => push.configured() });
  return { status: counts.errors.length ? 207 : 200, body: { ok: !counts.errors.length, at: now.toISOString(), ...counts } };
}
export { HEALTH_LIMITS };
