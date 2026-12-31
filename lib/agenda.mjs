// Agenda unica (scelta dell'utente del 1° dicembre 2026): tutte le scadenze dello spazio in una vista
// per settimana o per mese. Bollette, rate, scadenze fiscali, visite, documenti di famiglia, cure degli
// animali, interventi del giardino, contratti, manutenzioni, garanzie, autoletture e attività di casa;
// dal 24 dicembre 2026 anche ritiri della differenziata, turni delle faccende, colf e badanti, pasti,
// alimenti in scadenza, compleanni e ricorrenze, assemblee e lavori del condominio, paghette, prestiti e chiavi,
// verifiche, gite, sport e corsi dei figli, eventi di famiglia, buoni in scadenza, pacchi, resi e rimborsi, viaggi e prenotazioni, pratiche.
// Qui solo i calcoli (senza rete): le righe le legge app/Agenda.jsx dallo spazio scelto.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { taxAgenda } from './tax-calendar.mjs';
import { gardenCalendarEvents } from './garden.mjs';
import { petCalendarEvents } from './pets.mjs';
import { dosesOnDate } from './health.mjs';
import { wasteEvents, choreEvents, staffEvents, mealEvents } from './household-events.mjs';
import { foodEvents } from './food.mjs';
import { occasionEvents } from './occasions.mjs';
import { condoEvents } from './condo.mjs';
import { allowanceEvents } from './allowance.mjs';
import { loanEvents } from './loans.mjs';
import { schoolEvents } from './school.mjs';
import { familyEvents } from './family-events.mjs';
import { cardEvents } from './cards.mjs';
import { purchaseEvents } from './purchases.mjs';
import { tripEvents } from './trips.mjs';
import { procedureEvents } from './procedures.mjs';
import { carEvents } from './car-use.mjs';
import { subscriptionEvents } from './subscriptions.mjs';
import { policyEvents } from './policies.mjs';
import { shiftConflicts } from './shifts.mjs';
import { kitEvents } from './safety.mjs';
import { benefitEvents } from './benefits.mjs';
import { coverEvents } from './covers.mjs';
import { materialEvents } from './materials.mjs';
import { custodyEvents, rideParents } from './custody.mjs';
import { dealEvents } from './custody-deals.mjs';
import { clashEvents } from './family-shifts.mjs';
import { careEvents } from './care.mjs';
import { fineEvents } from './fines.mjs';
import { breakEvents } from './breaks.mjs';
import { meetingEvents } from './meeting.mjs';
import { homeworkEvents } from './homework.mjs';
import { planEvents } from './plan-b.mjs';
import { moveEvents } from './saving-moves.mjs';
import { togetherEvents } from './together.mjs';

export const AGENDA_KINDS = Object.freeze(['bill', 'installment', 'tax', 'health', 'document', 'pet', 'garden', 'contract', 'maintenance', 'meter', 'task', 'waste', 'chore', 'staff', 'meal', 'food', 'occasion', 'condo', 'allowance', 'loan', 'school', 'event', 'voucher', 'purchase', 'trip', 'procedure', 'car', 'subscription', 'policy', 'shift', 'fine', 'care', 'custody', 'material', 'cover', 'benefit', 'kit', 'break', 'meeting', 'planb', 'move', 'pact', 'party', 'challenge', 'favor', 'away', 'letter', 'sale', 'freetime', 'countdown']);
// Linguette dell'Agenda (giro 22): ogni tipo sta in un gruppo solo; «Filtra» sceglie i tipi uno per uno.
export const AGENDA_GROUPS = Object.freeze({
  home: Object.freeze(['maintenance', 'meter', 'task', 'waste', 'chore', 'garden', 'meal', 'food', 'condo', 'material', 'kit', 'car', 'move', 'sale']),
  money: Object.freeze(['bill', 'installment', 'tax', 'contract', 'subscription', 'policy', 'fine', 'voucher', 'purchase', 'loan', 'benefit', 'staff', 'away', 'letter']),
  kids: Object.freeze(['school', 'break', 'custody', 'cover', 'allowance']),
  family: Object.freeze(['event', 'party', 'planb', 'meeting', 'pact', 'challenge', 'favor', 'freetime', 'countdown', 'occasion', 'health', 'care', 'document', 'trip', 'shift', 'procedure', 'pet']),
});
export const agendaShown = (kinds, group) => (AGENDA_GROUPS[group] ? kinds.filter(k => AGENDA_GROUPS[group].includes(k)) : kinds);
// Sezione dell'app da aprire per ogni tipo.
export const AGENDA_TABS = Object.freeze({ bill: 'bills', installment: 'installments', tax: 'taxes', health: 'health', document: 'iddocs', pet: 'pets',
  garden: 'garden', contract: 'contracts', maintenance: 'maintenance', meter: 'insights', task: 'tasks',
  letter: 'letters', sale: 'sell', freetime: 'freetime', countdown: 'countdown',
  planb: 'planb', move: 'savings', waste: 'waste', chore: 'tasks', staff: 'staff', meal: 'shopping', food: 'stock', occasion: 'occasions', condo: 'condo', allowance: 'savings', loan: 'inventory', school: 'school', event: 'board', voucher: 'cards', purchase: 'purchases', trip: 'trips', procedure: 'procedures', car: 'vehicles', subscription: 'contracts', policy: 'contracts', shift: 'school', fine: 'vehicles', care: 'care', custody: 'custody', material: 'sizes', cover: 'shifts', benefit: 'benefits', kit: 'sos', break: 'breaks', meeting: 'meeting', pact: 'pacts', party: 'party', challenge: 'challenges', favor: 'favors', away: 'away' });
// Tipi che c'erano quando la scelta salvata sul dispositivo elencava solo quelli accesi: quelli arrivati
// dopo partono accesi anche per chi aveva già scelto (agendaKinds).
const FIRST_KINDS = Object.freeze(['bill', 'installment', 'tax', 'health', 'document', 'pet', 'garden', 'contract', 'maintenance', 'meter', 'task']);
export function agendaKinds(saved) {
  if (Array.isArray(saved)) return AGENDA_KINDS.filter(k => saved.includes(k) || !FIRST_KINDS.includes(k));
  if (saved && Array.isArray(saved.hidden)) return AGENDA_KINDS.filter(k => !saved.hidden.includes(k));
  return AGENDA_KINDS;
}
export const savedAgendaKinds = kinds => ({ hidden: AGENDA_KINDS.filter(k => !kinds.includes(k)) });
export const AGENDA_VIEWS = Object.freeze(['week', 'month']);
// Voci in ritardo (bollette, rate, attività non fatte): fino a 60 giorni prima di oggi.
export const AGENDA_LATE_DAYS = 60;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso);
const pad = n => String(n).padStart(2, '0');

// Lunedì della settimana di una data (le settimane in Italia cominciano il lunedì).
export function weekStart(iso) {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return addDaysISO(iso, -((day + 6) % 7));
}

// Giorni mostrati: la settimana (lunedì-domenica) o il mese intero, con le settimane complete.
export function agendaRange(anchor, view = 'week') {
  if (!valid(anchor)) throw new TypeError('Invalid agenda date');
  if (view === 'month') {
    const first = `${anchor.slice(0, 7)}-01`, [y, m] = anchor.split('-').map(Number);
    const last = `${anchor.slice(0, 7)}-${pad(daysInMonth(y, m))}`;
    const from = weekStart(first), to = addDaysISO(weekStart(last), 6);
    return { from, to, first, last };
  }
  const from = weekStart(anchor);
  return { from, to: addDaysISO(from, 6), first: from, last: addDaysISO(from, 6) };
}

// Data di partenza della vista precedente o successiva.
export function shiftAnchor(anchor, view, step) {
  if (view === 'month') {
    const [y, m] = anchor.split('-').map(Number), index = y * 12 + (m - 1) + step;
    return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}-01`;
  }
  return addDaysISO(weekStart(anchor), 7 * step);
}

// I giorni della vista, a gruppi di 7 (righe del mese).
export function agendaDays(range) {
  const days = [];
  for (let d = range.from; d <= range.to; d = addDaysISO(d, 1)) days.push(d);
  return Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

const cents = value => (value === null || value === undefined || value === '' ? null : Math.round(Number(value) * 100));

// Tutte le voci tra from e to (e quelle in ritardo prima di from, se from è entro oggi).
// sources: le righe lette dallo spazio; t: testi già tradotti per i casi senza un titolo scritto da qualcuno.
// Ogni voce: { id, kind, date, time, title, detail, cents, late, tab }.
export function agendaItems(sources = {}, { from, to, today }) {
  if (![from, to, today].every(valid)) return [];
  const lateFrom = addDaysISO(today, -AGENDA_LATE_DAYS);
  const out = [];
  const add = (kind, id, date, extra) => {
    if (!valid(date)) return;
    const late = Boolean(extra.open) && date < today;
    // Fuori dalla vista: solo le voci aperte rimaste indietro (prima della vista, da non più di 60 giorni).
    if (!(date >= from && date <= to) && !(late && date < from && date >= lateFrom)) return;
    const { open, ...rest } = extra;
    out.push({ id: `${kind}-${id}`, kind, date, time: null, title: '', detail: '', cents: null, ...rest, late, tab: rest.tab || AGENDA_TABS[kind] });
  };
  for (const b of sources.bills || []) if (!b.paid_at) add('bill', b.id, b.due_date, { title: b.title || b.supplier || '', detail: b.title && b.supplier && b.supplier !== b.title ? b.supplier : '', cents: cents(b.amount), estimate: Boolean(b.is_estimate), open: true });
  const plans = new Map((sources.plans || []).map(p => [p.id, p]));
  for (const i of sources.installments || []) {
    const plan = plans.get(i.plan_id);
    if (!plan || i.paid_on) continue;
    add('installment', i.id, i.due_on, { title: plan.title, detail: i.label || '', cents: Number.isFinite(Number(i.amount_cents)) && i.amount_cents !== null ? Number(i.amount_cents) : null, open: true });
  }
  for (const s of sources.taxSettings || []) for (const a of taxAgenda(s, from < today ? from : today)) {
    if (a.done) continue;
    add('tax', `${s.id}-${a.key}-${a.year}`, a.date, { taxKey: a.key, year: a.year, title: '' });
  }
  const people = new Map((sources.people || []).map(p => [p.id, p]));
  for (const a of sources.appointments || []) {
    const person = people.get(a.person_id);
    if (!person || a.done_on) continue;
    add('health', a.id, a.on_date, { title: a.title || '', detail: person.name, time: a.at_time ? String(a.at_time).slice(0, 5) : null, place: a.place || '', healthKind: a.kind || 'other' });
  }
  for (const d of sources.documents || []) add('document', d.id, d.expires_on, { title: d.label || '', docKind: d.kind, detail: d.holder || '' });
  // Cure ripetute (ogni N giorni, mesi dell'anno): le date dalla prossima in poi, fino alla fine della vista.
  const start = from < today ? from : today, span = { days: Math.max(0, Math.round((Date.parse(to) - Date.parse(start)) / 864e5)) + 1 };
  for (const e of petCalendarEvents(sources.pets || [], sources.petTasks || [], start, span)) add('pet', e.uid, e.date, { title: e.task, detail: e.pet });
  for (const e of gardenCalendarEvents(sources.plants || [], sources.gardenTasks || [], start, span)) add('garden', e.uid, e.date, { title: e.task, detail: e.plant });
  for (const c of sources.contracts || []) add('contract', c.id, c.renewal_on, { title: c.supplier || '', detail: c.service || '' });
  // Fine del prezzo bloccato (migrate_v74): voce a parte dello stesso contratto.
  for (const c of sources.priceLocks || []) add('contract', `${c.id}-price`, c.price_locked_until, { title: c.supplier || '', detail: c.service || '', sub: 'priceLock' });
  for (const a of sources.assets || []) {
    add('maintenance', `${a.id}-service`, a.next_service_on, { title: a.name || '', sub: 'service' });
    add('maintenance', `${a.id}-warranty`, a.warranty_until, { title: a.name || '', sub: 'warranty' });
  }
  for (const m of sources.meters || []) add('meter', m.id, m.next_due_on, { title: m.meter_name || '' });
  for (const t of sources.tasks || []) if (!t.done_at) add('task', t.id, t.due_date, { title: t.title || '', open: true });
  // Ritiri da oggi in poi (quelli passati non servono più); turni: quello da fare e i prossimi, a chi toccano.
  for (const e of wasteEvents(sources.wasteRules || [], sources.wasteDays || [], from > today ? from : today, to)) add('waste', e.id, e.date, e.sub === 'bulky' ? { sub: 'bulky', detail: e.notes } : { sub: 'collection', rules: e.rules });
  for (const chore of sources.chores || []) for (const e of choreEvents(chore, to, today)) add('chore', e.id, e.date, { title: e.title, detail: e.person.name, open: e.open });
  // Contributi e tredicesima non ancora segnati, anche con la scadenza passata.
  for (const w of sources.workers || []) for (const e of staffEvents(w, sources.workerEntries || [], from < lateFrom ? from : lateFrom, to, today)) add('staff', e.id, e.date, { title: e.name, sub: e.sub, quarter: e.quarter, year: e.year, open: true });
  for (const e of mealEvents(sources.meals || [], from, to)) add('meal', e.id, e.date, { title: e.title, slot: e.slot });
  for (const e of foodEvents(sources.food || [], from > today ? from : today, to)) add('food', e.id, e.date, { title: e.name, item: e.item.id });
  for (const e of occasionEvents(sources.occasions || [], from, to)) add('occasion', e.id, e.date, { title: e.name, sub: e.kind, years: e.years });
  for (const e of condoEvents({ condos: sources.condos, meetings: sources.condoMeetings, decisions: sources.condoDecisions }, from, to)) add('condo', e.id, e.date, { title: e.title || e.condo, sub: e.sub, time: e.time || '', place: e.place || '' });
  for (const e of allowanceEvents(sources.allowances || [], sources.allowanceEntries || [], from, to)) add('allowance', e.id, e.date, { title: e.name, cents: e.cents });
  for (const e of loanEvents(sources.loans || [], from < lateFrom ? from : lateFrom, to)) add('loan', e.id, e.date, { title: e.title, detail: e.person, sub: e.kind, open: true });
  for (const e of schoolEvents(sources.students || [], { slots: sources.studentSlots, rides: sources.studentRides, events: sources.studentEvents, parentOf: rideParents(sources.custody, sources.custodyDays) }, from, to)) add('school', e.id, e.date, { title: e.title, detail: e.name, sub: e.sub, time: e.time || null, place: e.place, takes: e.takes || '', collects: e.collects || '' });
  for (const e of familyEvents(sources.events || [], from, to)) add('event', e.id, e.date, { title: e.title, time: e.time || null, place: e.place, people: e.people, part: e.part, eventId: e.eventId });
  for (const e of cardEvents(sources.cards || [], sources.cardUses || [], from, to)) add('voucher', e.id, e.date, { title: e.title, sub: e.kind, cents: e.cents });
  for (const e of purchaseEvents(sources.purchases || [], from < lateFrom ? from : lateFrom, to, today)) add('purchase', e.id, e.date, { title: e.title, detail: e.shop, sub: e.sub, cents: e.cents, open: e.late });
  for (const e of tripEvents(sources.trips || [], sources.tripBookings || [], from, to)) add('trip', e.id, e.date, { title: e.title, detail: e.place, sub: e.sub, time: e.time });
  for (const e of procedureEvents(sources.procedures || [], from < lateFrom ? from : lateFrom, to)) add('procedure', e.id, e.date, { title: e.title, detail: [e.who, e.place].filter(Boolean).join(' · '), sub: e.sub, time: e.time, open: e.sub === 'due' });
  for (const e of carEvents(sources.carBookings || [], sources.vehicles || [], from, to)) add('car', e.id, e.date, { title: `${e.car}: ${e.who}`, detail: e.purpose, time: e.time, until: e.until });
  for (const e of subscriptionEvents(sources.subscriptions || [], from, to)) add('subscription', e.id, e.date, { title: e.title, detail: e.who, sub: e.sub, cents: e.cents });
  for (const e of policyEvents(sources.policies || [], sources.claims || [], from < lateFrom ? from : lateFrom, to, today)) add('policy', e.id, e.date, { title: e.title, detail: e.detail, sub: e.sub, open: e.open });
  // Un figlio da accompagnare o da prendere mentre chi doveva farlo è al lavoro.
  for (const c of shiftConflicts(sources, from < today ? today : from, to)) add('shift', c.id, c.date, { title: c.student, detail: c.who, sub: c.what, time: c.time, until: c.until, free: c.free });
  for (const e of fineEvents(sources.fines || [], from < lateFrom ? from : lateFrom, to, today)) add('fine', e.id, e.date, { title: e.title, detail: e.detail, cents: e.cents || null, sub: e.sub, open: e.open });
  for (const e of careEvents(sources, from < today ? today : from, to)) add('care', e.id, e.date, { title: e.title, detail: e.who, sub: e.sub, time: e.time, what: e.what, until: e.until });
  for (const e of custodyEvents(sources, from < today ? today : from, to)) add('custody', e.id, e.date, { title: e.title, detail: e.place, sub: 'swap', home: e.home, time: e.time, school: e.school, parent: e.parent, bring: e.bring });
  for (const e of clashEvents(sources, from < today ? today : from, to)) add('custody', `clash-${e.id}`, e.date, { title: e.children, detail: '', sub: e.kind === 'swap' ? 'clashSwap' : 'clashNight', home: e.home, who: e.who, until: e.to });
  for (const e of dealEvents(sources, from, to, today)) add('custody', e.id, e.date, { title: e.children, detail: e.title || '', sub: e.sub, home: e.home, cents: e.sub === 'pay' ? e.cents : null, open: e.open });
  for (const e of materialEvents(sources.materials || [], from < lateFrom ? from : lateFrom, to, today)) add('material', e.id, e.date, { title: e.title, detail: e.detail, open: true });
  for (const e of coverEvents(sources.covers || [], from < today ? today : from, to)) add('cover', e.id, e.date, { title: e.who, detail: e.children, sub: e.sub, time: e.time, until: e.until });
  for (const e of benefitEvents(sources.benefits || [], from < lateFrom ? from : lateFrom, to)) add('benefit', e.id, e.date, { title: e.title, detail: e.who, sub: e.sub, open: e.sub === 'ask' });
  for (const e of kitEvents(sources.safetyPlans || [], sources.safetyItems || [], from < lateFrom ? from : lateFrom, to)) add('kit', e.id, e.date, { title: e.title, detail: e.detail, sub: e.sub, open: true });
  // Vacanze dei figli: chi sta con loro e i giorni scoperti.
  for (const e of breakEvents(sources, from < today ? today : from, to, today)) add('break', e.id, e.date, { title: e.who, detail: e.name, sub: e.sub, time: e.time, count: e.days, open: e.sub === 'open' });
  // I compiti ancora da fare: una voce per figlio e per giorno.
  for (const e of homeworkEvents(sources.students, sources.homework, from < today ? today : from, to)) add('school', e.id, e.date, { title: e.subjects.join(', '), detail: e.name, sub: 'homework', count: e.count });
  // Riunione di famiglia: il giorno fisso.
  // Il piano B di una giornata che salta, e la mossa della settimana scelta (dalla v134).
  for (const e of planEvents(sources.plansB, from < today ? today : from, to, today)) add('planb', e.id, e.date, { title: e.who, detail: '', sub: e.kind, count: e.count });
  for (const e of moveEvents(sources.savingMoves, from < today ? today : from, to)) add('move', e.id, e.date, { title: '', detail: '', sub: e.move });
  for (const e of meetingEvents(sources.meetingSettings, from < today ? today : from, to)) add('meeting', e.id, e.date, { title: '', detail: '', time: e.time });
  // Patti, feste, sfide, buoni, favori, casa fuori, «Come sta» e i compleanni dell'albero (lib/together.mjs).
  for (const { kind, id, date, ...e } of togetherEvents(sources, from, to, today)) add(kind, id, date, e);
  const seen = new Set();
  return out.filter(item => (seen.has(item.id) ? false : seen.add(item.id)))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99').localeCompare(String(b.time || '99')) || AGENDA_KINDS.indexOf(a.kind) - AGENDA_KINDS.indexOf(b.kind) || a.id.localeCompare(b.id));
}

// Voci per giorno (solo quelle dei tipi scelti) e quelle in ritardo prima della vista.
export function agendaByDay(items, range, kinds = AGENDA_KINDS) {
  const wanted = new Set(kinds), days = new Map(), late = [];
  for (const item of items) {
    if (!wanted.has(item.kind)) continue;
    if (item.date < range.from) { late.push(item); continue; }
    if (item.date > range.to) continue;
    days.set(item.date, [...(days.get(item.date) || []), item]);
  }
  return { days, late };
}

// Totale da pagare nella vista (bollette e rate con l'importo), in centesimi.
export function agendaTotal(items, range, kinds = AGENDA_KINDS) {
  const wanted = new Set(kinds);
  return items.filter(i => wanted.has(i.kind) && i.date >= range.from && i.date <= range.to && Number.isInteger(i.cents) && i.cents > 0)
    .reduce((sum, i) => sum + i.cents, 0);
}

// Foglio della settimana da stampare (scelta dell'utente del 1° dicembre 2026): i 7 giorni da
// weekFrom (lunedì) con le voci dell'agenda, le terapie con gli orari di ogni giorno e le voci in
// ritardo da recuperare. therapies: righe di health_therapies; people: health_people (per il nome).
export function weeklySheet(items = [], { therapies = [], people = [] } = {}, weekFrom, kinds = AGENDA_KINDS) {
  if (!valid(weekFrom)) throw new TypeError('Invalid week');
  const wanted = new Set(kinds), dates = Array.from({ length: 7 }, (_, i) => addDaysISO(weekFrom, i)), last = dates[6];
  const names = new Map(people.map(p => [p.id, p.name]));
  const rows = therapies.map(t => ({ id: t.id, name: t.name || '', dose: t.dose || '', person: names.get(t.person_id) || '',
    times: dates.map(d => dosesOnDate([t], d).map(x => x.time)) }))
    .filter(r => r.times.some(list => list.length))
    .sort((a, b) => a.person.localeCompare(b.person) || a.name.localeCompare(b.name));
  const shown = items.filter(i => wanted.has(i.kind));
  return {
    from: weekFrom, to: last,
    days: dates.map(date => ({ date, items: shown.filter(i => i.date === date) })),
    late: shown.filter(i => i.late && i.date < weekFrom),
    therapies: rows,
  };
}
