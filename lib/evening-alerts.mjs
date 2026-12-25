// L'avviso della sera (lib/evening.mjs), nel giro di ogni ora di /api/cron/waste: a chi ha scelto quell'ora o
// una prima, una volta sola al giorno, con le voci di domani di tutte le sue case. Se domani non c'è niente non
// parte niente. Le letture di una casa si fanno una volta per tutti i suoi membri.
import { eveningCopy, eveningHour, eveningItems, EVENING_HOURS } from './evening.mjs';
import { romeParts } from './health.mjs';
import { addDaysISO } from './dates.mjs';
import { loadHousehold } from './household-sources.mjs';
import { deliverAlerts } from './extra-alerts.mjs';
import { groupBy, readAll, readIn } from './batch.mjs';
import { scopeLoader } from './scope-loader.mjs';
import { configuredPush, sendPush as realSendPush } from './push.mjs';
import { showHealthDetails } from './health-reminders.mjs';
import { hiddenMedicines } from './medicines.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);

// Le voci di uno spazio per domani. Una tabella che manca dà un elenco vuoto; un altro errore ferma lo spazio.
async function spaceSources(read, space, today) {
  const tomorrow = addDaysISO(today, 1), all = (table, columns, refine) => read.all(space, table, columns, refine), children = read.children;
  const [household, bills, tasks, people, plans, documents, pets, taxSettings, contracts, assets, meters] = await Promise.all([loadHousehold({ all, children }, { from: tomorrow, to: tomorrow, today }),
    all('bills', 'id,title,supplier,amount,due_date,paid_at,is_estimate', q => q.is('paid_at', null).eq('due_date', tomorrow)),
    all('house_tasks', 'id,title,due_date,done_at', q => q.is('done_at', null).eq('due_date', tomorrow)),
    all('health_people', 'id,name,user_id', q => q), all('payment_plans', 'id,title,ended_on', q => q.is('ended_on', null)),
    all('family_documents', 'id,holder,kind,label,expires_on', q => q.eq('expires_on', tomorrow)), all('home_pets', 'id,name', q => q),
    all('tax_calendar_settings', 'id,groups,remind_days,done', q => q), all('home_contracts', 'id,supplier,service,renewal_on', q => q.eq('renewal_on', tomorrow)),
    all('maintenance_assets', 'id,name,next_service_on,warranty_until', q => q.or(`next_service_on.eq.${tomorrow},warranty_until.eq.${tomorrow}`)), all('meter_reminders', 'id,meter_name,next_due_on', q => q.eq('next_due_on', tomorrow))]);
  const [appointments, installments, petTasks] = await Promise.all([
    children('health_appointments', 'id,person_id,kind,title,on_date,at_time,place,done_on', 'person_id', people.map(p => p.id), q => q.is('done_on', null).eq('on_date', tomorrow)),
    children('payment_installments', 'id,plan_id,label,due_on,amount_cents,paid_on', 'plan_id', plans.map(p => p.id), q => q.is('paid_on', null).eq('due_on', tomorrow)),
    children('home_pet_tasks', '*', 'pet_id', pets.map(p => p.id), q => q)]);
  return { ...household, bills, tasks, people, appointments, plans, installments, documents, pets, petTasks, taxSettings, contracts, assets, meters };
}

// Quante persone per volta: le letture si fanno insieme (lib/scope-loader.mjs) e gli avvisi partono a ogni gruppo.
// Prima partivano tutti alla fine: un giro fermato a metà non ne mandava nemmeno uno (audit del 25 dicembre 2026).
export const EVENING_GROUP = 50;

export async function processEveningAlerts(admin, now, counts, { budgetMs = 200000, clock = () => Date.now(), ...options } = {}) {
  const { date: today, time } = romeParts(now), hour = Number(time.slice(0, 2)), tomorrow = addDaysISO(today, 1);
  if (hour < EVENING_HOURS[0]) return;
  let people, homes;
  try {
    people = (await readAll(admin, 'user_alert_preferences', 'user_id,evening_hour,health_push_details', q => q.not('evening_hour', 'is', null).lte('evening_hour', hour).order('user_id'))).filter(p => eveningHour(p.evening_hour) !== null);
    if (!people.length) return;
    const ids = people.map(p => p.user_id), sent = new Set((await readIn(admin, 'user_alerts', 'user_id', 'user_id', ids, q => q.eq('kind', 'evening').eq('event_date', tomorrow))).map(a => a.user_id));
    people = people.filter(p => !sent.has(p.user_id));
    if (!people.length) return;
    homes = groupBy(await readIn(admin, 'home_members', 'home_id,user_id', 'user_id', people.map(p => p.user_id)), 'user_id');
  } catch (error) { if (!MISSING.has(error?.code)) counts.errors.push(`Avviso della sera: ${String(error?.message || error).slice(0, 110)}`); return; }
  const details = new Set(people.filter(p => p.health_push_details === true).map(p => p.user_id)), started = clock();
  counts.evening_alerts = 0;
  for (let i = 0; i < people.length; i += EVENING_GROUP) {
    if (clock() - started > budgetMs) { counts.errors.push(`Avviso della sera: tempo finito, ${people.length - i} persone al prossimo giro`); return; }
    await eveningGroup(admin, people.slice(i, i + EVENING_GROUP), { today, tomorrow, now, homes, details, counts, options });
  }
}

async function eveningGroup(admin, people, { today, tomorrow, now, homes, details, counts, options }) {
  // Una tabella che manca dà un elenco vuoto; un altro errore ferma lo spazio che l'aspettava.
  const read = scopeLoader(admin, { onError: error => { if (MISSING.has(error?.code)) return []; throw error; } });
  const keysOf = id => [{ id: `u:${id}`, userId: id }, ...(homes.get(id) || []).map(m => ({ id: m.home_id, homeId: m.home_id }))];
  const keys = new Map(people.flatMap(p => keysOf(p.user_id)).map(k => [k.id, k])), spaces = new Map(), entries = [];
  await Promise.all([...keys.values()].map(async key => spaces.set(key.id, await spaceSources(read, key, today).catch(error => ({ error })))));
  let hidden;
  try { hidden = await hiddenMedicines(admin, [...spaces.values()].flatMap(s => (s.food || []).map(f => f.id))); }
  catch (error) { counts.errors.push(`Avviso della sera: ${String(error?.message || error).slice(0, 110)}`); return; }
  const problems = new Set();
  for (const { user_id } of people) {
    const mine = keysOf(user_id).map(k => spaces.get(k.id)), broken = mine.find(s => s.error);
    if (broken) { problems.add(String(broken.error?.message || broken.error).slice(0, 110)); continue; }
    const items = mine.flatMap(sources => {
      const owners = new Map((sources.appointments || []).map(a => [`health-${a.id}`, sources.people.find(p => p.id === a.person_id)]));
      return eveningItems(sources, today).map(i => (i.kind === 'health' ? { ...i, open: showHealthDetails(details, owners.get(i.id), user_id) } : i.kind === 'food' ? { ...i, hidden: hidden(i.item, user_id) } : i));
    });
    if (items.length) entries.push({ item: { user_id, home_id: null }, recipients: [user_id], event: { kind: 'evening', reference_id: user_id, event_date: tomorrow }, copy: language => eveningCopy(items, language) });
  }
  for (const problem of problems) counts.errors.push(`Avviso della sera: ${problem}`);
  counts.evening_alerts += entries.length;
  // È chiesto per quell'ora: parte anche nell'orario silenzioso, come l'avviso della differenziata.
  if (entries.length) await deliverAlerts(admin, entries, counts, { today, now, label: 'sera', ignoreQuiet: true, created: 'evening_created', pushed: 'evening_push_sent', ...options });
}

export async function runEveningAlerts(admin, { now = new Date(), push = { configured: configuredPush, send: realSendPush } } = {}) {
  const counts = { errors: [] };
  await processEveningAlerts(admin, now, counts, { sendPush: push.send, configuredPush: () => push.configured() });
  return { status: counts.errors.length ? 207 : 200, body: { ok: !counts.errors.length, ...counts } };
}
