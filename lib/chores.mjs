// Turni delle faccende (migrate_v80_turni_faccende.sql): faccende che si ripetono, fatte a turno.
// Funzioni pure: le usano la parte in «Attività casa» (app/Chores.jsx) e l'avviso del mattino
// (lib/chore-alerts.mjs).
// - people: le persone in ordine ({ name, user_id? }); turn: la posizione di chi tocca;
// - «Fatto» passa il turno al prossimo e sposta la data (v80_chore_done nel database);
// - «Scambia con…»: chi tocca e la persona scelta si scambiano di posto, così l'altra fa adesso e chi
//   toccava prende il suo posto la volta dopo: nel giro ognuno la fa sempre una volta.
import { addDaysISO } from './dates.mjs';

export const CHORE_EVERY = Object.freeze([1, 2, 3, 7, 14, 30]);
export const CHORE_LIMITS = Object.freeze({ chores: 50, people: 12, title: 80, name: 40, notes: 300, maxEvery: 90, statsDays: 30, graceDays: 3, maxRewardCents: 10000 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Chi tocca adesso ({ name, user_id } o null).
export function turnOf(chore) {
  const people = Array.isArray(chore?.people) ? chore.people : [];
  return people.length ? people[Math.min(Math.max(Number(chore.turn) || 0, 0), people.length - 1)] : null;
}

// Le persone a partire da chi tocca adesso (l'ordine dei prossimi turni).
export function upcomingOrder(chore) {
  const people = Array.isArray(chore?.people) ? chore.people : [];
  const start = Math.min(Math.max(Number(chore?.turn) || 0, 0), Math.max(people.length - 1, 0));
  return [...people.slice(start), ...people.slice(0, start)];
}

// Stato rispetto a oggi: in ritardo, oggi, domani o più avanti.
export function choreState(chore, today) {
  if (!validDate(chore?.next_on)) return 'later';
  if (chore.next_on < today) return 'late';
  if (chore.next_on === today) return 'today';
  return chore.next_on === addDaysISO(today, 1) ? 'tomorrow' : 'later';
}

// «Scambia con…»: nuovo ordine delle persone (chi tocca e la persona scelta si scambiano di posto).
export function swapWith(chore, index) {
  const people = Array.isArray(chore?.people) ? chore.people.map(p => ({ ...p })) : [];
  const turn = Math.min(Math.max(Number(chore?.turn) || 0, 0), Math.max(people.length - 1, 0));
  if (!Number.isInteger(index) || index < 0 || index >= people.length || index === turn) return null;
  [people[turn], people[index]] = [people[index], people[turn]];
  return people;
}

// Quante volte l'ha fatta ognuno da `since` in poi (per nome, nell'ordine del turno; chi non è più nel
// turno ma compare nel registro va in fondo).
export function doneCounts(chore, log = [], since) {
  const counts = new Map((chore?.people || []).map(p => [p.name, 0]));
  for (const row of log) if (row.chore_id === chore?.id && (!since || row.done_on >= since)) counts.set(row.done_by_name, (counts.get(row.done_by_name) || 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ name, count }));
}

// Data dopo «Fatto» (come nel database): dalla data prevista, o da oggi se è passata.
export function nextAfterDone(chore, day) {
  const from = validDate(chore?.next_on) && chore.next_on > day ? chore.next_on : day;
  return addDaysISO(from, Number(chore?.every_days) || 1);
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo dell'errore).
// members: i membri della casa ({ user_id }); userId: chi scrive (spazio personale).
export function normalizeChore(form = {}, { members = [], homeId = null, userId = null } = {}) {
  const title = clean(form.title, CHORE_LIMITS.title);
  if (title.length < 2) return { error: 'chores.error.title' };
  const every = Number(form.every_days);
  if (!Number.isInteger(every) || every < 1 || every > CHORE_LIMITS.maxEvery) return { error: 'chores.error.every' };
  if (!validDate(form.next_on)) return { error: 'chores.error.date' };
  const people = [], seen = new Set();
  for (const person of form.people || []) {
    const name = clean(person?.name, CHORE_LIMITS.name);
    if (!name) return { error: 'chores.error.name' };
    if (seen.has(name.toLocaleLowerCase())) return { error: 'chores.error.duplicate' };
    seen.add(name.toLocaleLowerCase());
    const user = person?.user_id || null;
    if (user && (homeId ? !members.some(m => m.user_id === user) : user !== userId)) return { error: 'chores.error.member' };
    people.push(user ? { name, user_id: user } : { name });
  }
  if (!people.length) return { error: 'chores.error.people' };
  if (people.length > CHORE_LIMITS.people) return { error: 'chores.error.tooMany' };
  const turn = Math.min(Math.max(Number(form.turn) || 0, 0), people.length - 1);
  // Quanto vale per chi ha la paghetta (dalla v89): si manda solo se c'è, così senza la migrazione non cambia niente.
  const text = String(form.reward ?? '').trim(), reward = text === '' ? null : Math.round(Number(text.replace(',', '.')) * 100);
  if (reward !== null && !(reward >= 1 && reward <= CHORE_LIMITS.maxRewardCents)) return { error: 'chores.error.reward' };
  return { value: { title, every_days: every, next_on: form.next_on, people, turn, remind: form.remind !== false, notes: clean(form.notes, CHORE_LIMITS.notes),
    ...(reward !== null || 'reward_cents' in form ? { reward_cents: reward } : {}) } };
}
