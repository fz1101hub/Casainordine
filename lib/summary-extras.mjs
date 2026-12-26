// Altre scadenze nel riepilogo (scelta dell'utente del 26 novembre 2026, mattina): oltre alle
// bollette, rate da pagare, documenti da rinnovare, visite e controlli da prenotare, cure degli
// animali. Si leggono una volta per tipo di dato per tutte le persone del giro (come le bollette in
// lib/summary-run.mjs), personali e delle case di cui si è membri. Senza una tabella (migrazione non
// ancora eseguita) quella parte manca e basta.
// Salute: nomi di visite, vaccini e controlli solo per chi ha acceso i dettagli
// (user_alert_preferences.health_push_details), come negli avvisi; altrimenti il tipo e il numero.
// Dal 24 dicembre 2026 anche contributi di colf e badanti, turni delle faccende, ritiri della
// differenziata e menu dei prossimi 7 giorni. Ritiri, menu, alimenti in scadenza, ricorrenze e turni degli altri si leggono se il riepilogo
// parte, ma non lo fanno partire da soli (summaryExtraCount).
import { readIn } from './batch.mjs';
import { addDaysISO } from './dates.mjs';
import { monthEndISO } from './summary-schedule.mjs';
import { documentAgenda } from './family-documents.mjs';
import { vaccinePlan, checkupPlan, screeningPlan } from './health.mjs';
import { petAgenda } from './pets.mjs';
import { taxAgenda } from './tax-calendar.mjs';
import { wasteEvents, choreEvents, staffEvents, mealEvents, bySpace } from './household-events.mjs';
import { ruleName } from './waste.mjs';
import { foodEvents } from './food.mjs';
import { hiddenMedicines } from './medicines.mjs';
import { occasionEvents } from './occasions.mjs';
import { condoEvents } from './condo.mjs';
import { translate, normalizeLanguage, formatDate, formatMoney } from './i18n.mjs';

// Tabella o colonna non ancora creata: quella parte manca e basta.
const SKIP = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);
export const SUMMARY_EXTRAS = Object.freeze({ lateDays: 30, weekDays: 7, maxRows: 8 });
export const EXTRA_SECTIONS = Object.freeze(['billHigh', 'installments', 'documents', 'health', 'pets', 'taxes', 'condo', 'staff', 'chores', 'occasions', 'waste', 'food', 'meals']);

// Fino a fine mese, come le bollette, ma almeno una settimana avanti (negli ultimi giorni del mese).
export function extrasHorizon(today) {
  const end = monthEndISO(today), week = addDaysISO(today, SUMMARY_EXTRAS.weekDays);
  return end > week ? end : week;
}
const empty = () => ({ billHigh: [], installments: [], documents: [], visits: [], toBook: [], pets: [], taxes: [], condo: [], staff: [], chores: [], occasions: [], waste: [], food: [], meals: [], details: false });
export function summaryExtraCount(extra) {
  if (!extra) return 0;
  return (extra.billHigh?.length || 0) + extra.installments.length + extra.documents.length + extra.visits.length + extra.toBook.length + extra.pets.length + (extra.taxes?.length || 0)
    + (extra.condo?.length || 0) + (extra.staff?.length || 0) + (extra.chores || []).filter(c => c.mine).length;
}

// Righe personali (home_id nullo) delle persone del giro e righe delle loro case.
async function scoped(admin, table, columns, ids, homeIds, refine = q => q) {
  try {
    const own = await readIn(admin, table, columns, 'user_id', ids, q => refine(q.is('home_id', null)));
    const shared = homeIds.length ? await readIn(admin, table, columns, 'home_id', homeIds, refine) : [];
    return [...own, ...shared];
  } catch (error) {
    if (SKIP.has(error?.code)) return [];
    throw error;
  }
}
async function children(admin, table, columns, column, ids, refine) {
  if (!ids.length) return [];
  try { return await readIn(admin, table, columns, column, ids, refine); }
  catch (error) { if (SKIP.has(error?.code)) return []; throw error; }
}

// memberships: Map utente → [{ home_id }] (già letta da processSummaries).
// until: fin dove guarda il riepilogo (summaryHorizon); almeno extrasHorizon(today).
export async function loadSummaryExtras(admin, { ids, memberships, today, until = null }) {
  const out = new Map((ids || []).map(id => [id, empty()]));
  if (!out.size) return out;
  const homeUsers = new Map();
  for (const id of ids) for (const m of memberships.get(id) || []) homeUsers.set(m.home_id, [...(homeUsers.get(m.home_id) || []), id]);
  const homeIds = [...homeUsers.keys()];
  const ownersOf = row => (row.home_id ? homeUsers.get(row.home_id) || [] : out.has(row.user_id) ? [row.user_id] : []);
  const horizon = until && until > extrasHorizon(today) ? until : extrasHorizon(today), late = addDaysISO(today, -SUMMARY_EXTRAS.lateDays);

  // Bollette più care del solito (avvisi «bill_high», migrate_v71) ancora da pagare, fino all'orizzonte.
  try {
    const alerts = await readIn(admin, 'user_alerts', 'user_id,reference_id,event_date', 'user_id', ids,
      q => q.eq('kind', 'bill_high').gte('event_date', late).lte('event_date', horizon));
    const bills = await children(admin, 'bills', 'id,title,supplier,amount,due_date,paid_at', 'id', [...new Set(alerts.map(a => a.reference_id))]);
    const billById = new Map(bills.map(b => [b.id, b]));
    for (const a of alerts.sort((x, y) => x.event_date.localeCompare(y.event_date))) {
      const bill = billById.get(a.reference_id);
      if (bill && !bill.paid_at && out.has(a.user_id)) out.get(a.user_id).billHigh.push({ title: bill.title || bill.supplier || '', date: bill.due_date, amount: Number(bill.amount) || 0 });
    }
  } catch (error) { if (!SKIP.has(error?.code)) throw error; }

  // Rate non pagate: in ritardo (fino a un mese) e fino all'orizzonte.
  const plans = await scoped(admin, 'payment_plans', 'id,user_id,home_id,title,ended_on', ids, homeIds, q => q.is('ended_on', null));
  const planById = new Map(plans.map(p => [p.id, p]));
  const installments = await children(admin, 'payment_installments', 'id,plan_id,label,due_on,amount_cents', 'plan_id', [...planById.keys()],
    q => q.is('paid_on', null).gte('due_on', late).lte('due_on', horizon));
  for (const r of installments.sort((a, b) => a.due_on.localeCompare(b.due_on))) {
    const plan = planById.get(r.plan_id);
    for (const user of ownersOf(plan)) out.get(user).installments.push({ plan: plan.title, label: r.label, date: r.due_on, cents: r.amount_cents ?? null, late: r.due_on < today });
  }

  // Documenti scaduti o nel periodo di preavviso.
  const docs = await scoped(admin, 'family_documents', 'id,user_id,home_id,holder,kind,label,expires_on,notice_days', ids, homeIds,
    q => q.not('expires_on', 'is', null).lte('expires_on', addDaysISO(today, 366)));
  for (const a of documentAgenda(docs, today)) {
    if (a.state !== 'expired' && a.state !== 'renew') continue;
    for (const user of ownersOf(a.doc)) out.get(user).documents.push({ holder: a.doc.holder, kind: a.doc.kind, label: a.doc.label || '', date: a.doc.expires_on, expired: a.state === 'expired' });
  }

  // Salute: visite prenotate fino all'orizzonte; vaccini, bilanci e screening da prenotare.
  const people = await scoped(admin, 'health_people', 'id,user_id,home_id,name,birth_on,vaccine_plan,checkup_plan,screening_plan,sex', ids, homeIds);
  if (people.length) {
    const personById = new Map(people.map(p => [p.id, p]));
    const personIds = [...personById.keys()];
    const visits = await children(admin, 'health_appointments', 'id,person_id,kind,title,on_date,at_time', 'person_id', personIds,
      q => q.is('done_on', null).gte('on_date', today).lte('on_date', horizon));
    for (const v of visits.sort((a, b) => a.on_date.localeCompare(b.on_date) || String(a.at_time || '').localeCompare(String(b.at_time || '')))) {
      const person = personById.get(v.person_id);
      for (const user of ownersOf(person)) out.get(user).visits.push({ person: person.name, kind: v.kind || 'other', title: v.title, date: v.on_date, time: v.at_time ? String(v.at_time).slice(0, 5) : '', mine: person.user_id === user });
    }
    const planned = people.filter(p => p.birth_on && ((p.vaccine_plan && p.vaccine_plan !== 'off') || p.checkup_plan === true || p.screening_plan === true));
    if (planned.length) {
      const steps = await children(admin, 'health_appointments', 'id,person_id,schedule_key,on_date,done_on', 'person_id', planned.map(p => p.id),
        q => q.not('schedule_key', 'is', null));
      for (const person of planned) {
        const keys = [...vaccinePlan(person, steps, today), ...checkupPlan(person, steps, today)].filter(s => s.state === 'due' || s.state === 'soon').map(s => s.key)
          .concat(screeningPlan(person, steps, today).filter(s => s.state === 'due').map(s => `scr:${s.key}`));
        if (keys.length) for (const user of ownersOf(person)) out.get(user).toBook.push({ person: person.name, keys, mine: person.user_id === user });
      }
    }
  }

  // Cure degli animali della settimana (e quelle in ritardo).
  const pets = await scoped(admin, 'home_pets', 'id,user_id,home_id,name,ended_on', ids, homeIds, q => q.is('ended_on', null));
  if (pets.length) {
    const petById = new Map(pets.map(p => [p.id, p]));
    const tasks = await children(admin, 'home_pet_tasks', 'id,pet_id,title,next_on', 'pet_id', [...petById.keys()],
      q => q.not('next_on', 'is', null).lte('next_on', addDaysISO(today, SUMMARY_EXTRAS.weekDays)));
    for (const { task, state } of petAgenda(tasks, today, SUMMARY_EXTRAS.weekDays)) {
      const pet = petById.get(task.pet_id);
      for (const user of ownersOf(pet)) out.get(user).pets.push({ pet: pet.name, title: task.title, date: task.next_on, late: state === 'late' });
    }
  }

  // Scadenze fiscali seguite (migrate_v67) fino all'orizzonte, non ancora fatte.
  const taxes = await scoped(admin, 'tax_calendar_settings', 'id,user_id,home_id,groups,remind_days,done', ids, homeIds);
  for (const row of taxes) {
    for (const a of taxAgenda(row, today)) {
      if (a.done || a.date < today || a.date > horizon) continue;
      for (const user of ownersOf(row)) out.get(user).taxes.push({ key: a.key, year: a.year, date: a.date });
    }
  }

  // Contributi e tredicesima di colf, babysitter e badanti non ancora segnati, fino all'orizzonte.
  const workers = await scoped(admin, 'home_workers', 'id,user_id,home_id,name,started_on,ended_on', ids, homeIds);
  if (workers.length) {
    const entries = await children(admin, 'home_worker_entries', 'id,worker_id,kind,on_date,period', 'worker_id', workers.map(w => w.id),
      q => q.in('kind', ['pay', 'inps']).gte('on_date', `${Number(today.slice(0, 4)) - 1}-01-01`));
    for (const w of workers) for (const e of staffEvents(w, entries, late, horizon, today)) {
      for (const user of ownersOf(w)) out.get(user).staff.push({ sub: e.sub, name: e.name, quarter: e.quarter, year: e.year, date: e.date, late: e.date < today });
    }
  }

  // Turni delle faccende dei prossimi 7 giorni: solo il prossimo di ogni faccenda (o quello in ritardo).
  const week = addDaysISO(today, SUMMARY_EXTRAS.weekDays);
  const chores = await scoped(admin, 'home_chores', 'id,user_id,home_id,title,every_days,next_on,people,turn', ids, homeIds,
    q => q.gte('next_on', late).lte('next_on', week));
  for (const chore of chores.sort((a, b) => a.next_on.localeCompare(b.next_on))) {
    const [next] = choreEvents(chore, week, today, 1);
    if (next) for (const user of ownersOf(chore)) out.get(user).chores.push({ title: next.title, person: next.person.name, date: next.date, late: next.date < today, mine: next.person.user_id === user });
  }

  // Ritiri e ingombranti dei prossimi 7 giorni, spazio per spazio.
  const rules = bySpace(await scoped(admin, 'home_waste_rules', 'id,user_id,home_id,kind,label,weekdays,every_weeks,start_on', ids, homeIds));
  const days = bySpace(await scoped(admin, 'home_waste_days', 'id,user_id,home_id,type,rule_id,on_date,to_date,notes,done', ids, homeIds, q => q.gte('on_date', addDaysISO(today, -60))));
  for (const space of new Set([...rules.keys(), ...days.keys()])) {
    const list = rules.get(space) || [], special = days.get(space) || [], owner = list[0] || special[0];
    for (const e of wasteEvents(list, special, today, week)) for (const user of ownersOf(owner)) out.get(user).waste.push({ sub: e.sub, date: e.date, rules: e.rules || [], notes: e.notes || '' });
  }

  // Condominio: assemblee, inizio e fine dei lavori, termini per impugnare fino all'orizzonte (dalla v86).
  const condos = await scoped(admin, 'home_condos', 'id,user_id,home_id,name', ids, homeIds);
  if (condos.length) {
    const condoMeetings = await scoped(admin, 'home_condo_meetings', 'id,user_id,home_id,condo_id,first_on,first_time,second_on,second_time,place,minutes_on', ids, homeIds, q => q.gte('first_on', addDaysISO(today, -366)));
    const condoDecisions = await scoped(admin, 'home_condo_decisions', 'id,user_id,home_id,condo_id,meeting_id,kind,title,decided_on,vote,status,starts_on,ends_on', ids, homeIds);
    for (const c of condos) for (const e of condoEvents({ condos: [c], meetings: condoMeetings.filter(m => m.condo_id === c.id), decisions: condoDecisions.filter(d => d.condo_id === c.id) }, today, horizon)) {
      for (const user of ownersOf(c)) out.get(user).condo.push({ sub: e.sub, name: e.title || e.condo, date: e.date, time: e.time || '', place: e.place || '' });
    }
  }

  // Compleanni e ricorrenze dei prossimi 14 giorni (dalla v85), anche il proprio: niente regali.
  const occasions = await scoped(admin, 'home_occasions', 'id,user_id,home_id,kind,name,month,day,since_year', ids, homeIds);
  for (const e of occasionEvents(occasions, today, addDaysISO(today, 14))) for (const user of ownersOf(e.occasion)) out.get(user).occasions.push({ kind: e.kind, name: e.name, date: e.date, years: e.years });

  // Alimenti delle Scorte che scadono nei prossimi 7 giorni (dalla v84).
  const stock = await scoped(admin, 'home_stock_items', 'id,user_id,home_id,name,unit,expiries', ids, homeIds, q => q.not('next_expiry', 'is', null).lte('next_expiry', week));
  const foods = foodEvents(stock, today, week), hidden = await hiddenMedicines(admin, foods.map(e => e.item.id));
  for (const e of foods) for (const user of ownersOf(e.item)) out.get(user).food.push({ name: hidden(e.item.id, user) ? null : e.name, date: e.date });

  // Menu dei prossimi 7 giorni.
  const meals = await scoped(admin, 'home_meals', 'id,user_id,home_id,on_date,slot,title', ids, homeIds, q => q.gte('on_date', today).lte('on_date', addDaysISO(today, SUMMARY_EXTRAS.weekDays - 1)));
  for (const e of mealEvents(meals, today, week)) for (const user of ownersOf(e.meal)) out.get(user).meals.push({ date: e.date, slot: e.slot, title: e.title });
  for (const extra of out.values()) for (const key of ['staff', 'chores', 'waste', 'food', 'meals']) extra[key].sort((a, b) => a.date.localeCompare(b.date));

  // Preferenza per i dettagli della salute.
  try {
    const prefs = await readIn(admin, 'user_alert_preferences', 'user_id,health_push_details', 'user_id', ids);
    for (const p of prefs) if (p.health_push_details === true && out.has(p.user_id)) out.get(p.user_id).details = true;
  } catch (error) { if (!SKIP.has(error?.code)) throw error; }
  return out;
}

// Testi per l'email: sezioni con titolo e righe, al massimo maxRows righe per sezione.
const stepName = (lang, key) => {
  if (key.startsWith('scr:')) return translate(lang, 'health.screening.' + key.slice(4));
  if (/^bds_\d+$/.test(key)) return translate(lang, 'health.checkup', { number: Number(key.slice(4)) });
  return translate(lang, 'health.vaccine.' + key);
};
export function summaryExtrasCopy({ language = 'it', extra }) {
  const lang = normalizeLanguage(language);
  if (!extra) return [];
  const t = (key, params) => translate(lang, 'server.summary.' + key, params);
  const date = iso => formatDate(iso, lang);
  const limit = rows => (rows.length > SUMMARY_EXTRAS.maxRows ? [...rows.slice(0, SUMMARY_EXTRAS.maxRows), t('more', { count: rows.length - SUMMARY_EXTRAS.maxRows })] : rows);
  const sections = [];
  if (extra.billHigh?.length) sections.push({ id: 'billHigh', heading: t('billHigh'), rows: limit(extra.billHigh.map(b =>
    t('billHighRow', { title: b.title, date: date(b.date), amount: formatMoney(b.amount, lang) }))) });
  if (extra.installments.length) sections.push({ id: 'installments', heading: t('installments'), rows: limit(extra.installments.map(i =>
    t(i.late ? 'installmentLate' : 'installmentRow', { plan: i.plan, label: i.label, date: date(i.date), amount: i.cents ? formatMoney(i.cents / 100, lang) : t('noAmount') }))) });
  if (extra.documents.length) sections.push({ id: 'documents', heading: t('documents'), rows: limit(extra.documents.map(d =>
    t(d.expired ? 'documentExpired' : 'documentRenew', { what: d.label || translate(lang, 'iddocs.kind.' + d.kind), holder: d.holder, date: date(d.date) }))) });
  // Dettagli solo per le persone inserite da chi riceve l'email (mine; lib/health-reminders.mjs).
  const show = item => extra.details && item.mine !== false;
  const health = [
    ...extra.visits.map(v => (show(v)
      ? t('visitRow', { person: v.person, what: v.title, date: date(v.date), time: v.time ? ` ${v.time}` : '' })
      : t('visitRow', { person: v.person, what: translate(lang, 'server.health.kind.' + v.kind), date: date(v.date), time: v.time ? ` ${v.time}` : '' }))),
    ...extra.toBook.map(b => (show(b)
      ? t('toBookRow', { person: b.person, names: b.keys.map(k => stepName(lang, k)).join(', ') })
      : t('toBookPrivate', { person: b.person, count: b.keys.length }))),
  ];
  if (health.length) sections.push({ id: 'health', heading: t('health'), rows: limit(health) });
  if (extra.pets.length) sections.push({ id: 'pets', heading: t('pets'), rows: limit(extra.pets.map(p =>
    t(p.late ? 'petLate' : 'petRow', { pet: p.pet, what: p.title, date: date(p.date) }))) });
  if (extra.taxes?.length) sections.push({ id: 'taxes', heading: t('taxes'), rows: limit(extra.taxes.map(x =>
    t('taxRow', { what: translate(lang, 'taxes.cal.deadline.' + x.key, { year: x.year }), date: date(x.date) }))) });
  if (extra.condo?.length) sections.push({ id: 'condo', heading: t('condo'), rows: limit(extra.condo.map(c => t('condoRow', { what: translate(lang, 'agenda.condo.' + c.sub, { name: c.name }), when: [date(c.date), c.time, c.place].filter(Boolean).join(', ') }))) });
  if (extra.staff?.length) sections.push({ id: 'staff', heading: t('staff'), rows: limit(extra.staff.map(x =>
    t(x.sub === 'thirteenth' ? 'staffThirteenth' : x.late ? 'staffInpsLate' : 'staffInps', { name: x.name, quarter: x.quarter, year: x.year, date: date(x.date) }))) });
  if (extra.chores?.length) sections.push({ id: 'chores', heading: t('chores'), rows: limit(extra.chores.map(c =>
    t(c.mine ? (c.late ? 'choreMineLate' : 'choreMine') : c.late ? 'choreLate' : 'choreRow', { title: c.title, person: c.person, date: date(c.date) }))) });
  if (extra.occasions?.length) sections.push({ id: 'occasions', heading: t('occasions'), rows: limit(extra.occasions.map(o => t(o.years ? 'occasionYears' : 'occasionRow', { what: translate(lang, 'agenda.occasion.' + o.kind, { name: o.name }), date: date(o.date), count: o.years || 0 }))) });
  if (extra.waste?.length) sections.push({ id: 'waste', heading: t('waste'), rows: limit(extra.waste.map(w => (w.sub === 'bulky'
    ? t(w.notes ? 'bulkyNotes' : 'bulkyRow', { date: date(w.date), notes: w.notes })
    : t('wasteRow', { date: date(w.date), names: w.rules.map(r => ruleName(r, (key, params) => translate(lang, key, params))).join(', ') })))) });
  if (extra.food?.length) sections.push({ id: 'food', heading: t('food'), rows: limit(extra.food.map(f => t('foodRow', { name: f.name ?? translate(lang, 'server.food.medicine'), date: date(f.date) }))) });
  if (extra.meals?.length) {
    const byDay = new Map();
    for (const m of extra.meals) byDay.set(m.date, [...(byDay.get(m.date) || []), `${translate(lang, 'meals.slot.' + m.slot)}: ${m.title}`]);
    sections.push({ id: 'meals', heading: t('meals'), rows: [...byDay].map(([day, list]) => t('mealRow', { date: date(day), meals: list.join(' · ') })) });
  }
  return sections;
}
