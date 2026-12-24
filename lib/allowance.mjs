// Paghetta dei figli (migrate_v89_paghetta.sql): importo e giorno fisso, movimenti, obiettivi di risparmio e
// soldi guadagnati con le faccende dei turni. Funzioni pure: le usano la parte in «Risparmi e paghetta»
// (app/Allowance.jsx), i turni (app/Chores.jsx), l'Agenda e l'avviso del mattino (lib/allowance-alerts.mjs).
// - Il saldo è la somma dei movimenti; i soldi messi da parte per un obiettivo ne escono (kind «goal» con il
//   segno meno) e ci tornano con il segno più, o quando si elimina l'obiettivo;
// - next_on è la prossima paghetta; la segna il database (v89_allowance_credit), una volta sola per giorno.
import { addDaysISO, daysInMonth } from './dates.mjs';

export const ALLOWANCE_EVERY = Object.freeze(['week', 'month']);
export const ENTRY_KINDS = Object.freeze(['allowance', 'chore', 'extra', 'spend', 'goal']);
export const ALLOWANCE_LIMITS = Object.freeze({ children: 12, goals: 30, name: 40, notes: 300, title: 80, note: 120, maxCents: 100000, maxEntryCents: 1000000, maxRewardCents: 10000, shownEntries: 8 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const pad = n => String(n).padStart(2, '0');
const same = (a, b) => clean(a, 80).toLocaleLowerCase() === clean(b, 80).toLocaleLowerCase();
// Importo del modulo (decimale col punto da DecimalInput, o scritto con la virgola) → centesimi; null se non lo è.
export function toCents(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

// Il primo giorno di paghetta dopo una data (come private.v89_next_day). day: 1 = lunedì … 7 = domenica, o il
// giorno del mese (31 diventa l'ultimo del mese).
export function nextAllowanceDay(every, day, after) {
  if (every === 'week') {
    const weekday = new Date(`${after}T12:00:00Z`).getUTCDay() || 7;
    return addDaysISO(after, ((day - weekday + 6) % 7) + 1);
  }
  const [y, m] = after.split('-').map(Number), at = (year, month) => `${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;
  const candidate = at(y, m);
  return candidate > after ? candidate : m === 12 ? at(y + 1, 1) : at(y, m + 1);
}

// Saldo, soldi messi da parte, obiettivi con i loro risparmi e guadagno delle faccende di questo mese.
export function allowanceSummary(allowance, entries = [], goals = [], today = '') {
  const mine = entries.filter(e => e.allowance_id === allowance?.id), month = today.slice(0, 7);
  const list = goals.filter(g => g.allowance_id === allowance?.id).map(g => {
    const saved = -mine.filter(e => e.goal_id === g.id).reduce((sum, e) => sum + Number(e.amount_cents), 0);
    return { ...g, saved_cents: saved, percent: Math.max(0, Math.min(100, Math.floor((saved * 100) / g.target_cents))), missing_cents: Math.max(0, g.target_cents - saved) };
  });
  return {
    balance: mine.reduce((sum, e) => sum + Number(e.amount_cents), 0),
    saved: list.filter(g => !g.done_on).reduce((sum, g) => sum + g.saved_cents, 0),
    chores: mine.filter(e => e.kind === 'chore' && String(e.on_date).slice(0, 7) === month).reduce((sum, e) => sum + Number(e.amount_cents), 0),
    open: list.filter(g => !g.done_on), done: list.filter(g => g.done_on).sort((a, b) => b.done_on.localeCompare(a.done_on)),
    entries: [...mine].sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(a.id).localeCompare(String(b.id))),
  };
}

// La paghetta di chi ha fatto una faccenda: prima dall'account, poi dal nome (come v80_chore_done).
export function childOf(person, allowances = []) {
  if (!person) return null;
  return (person.user_id && allowances.find(a => a.child_user === person.user_id)) || allowances.find(a => same(a.name, person.name)) || null;
}

// Paghette tra from e to: quelle già segnate (movimenti) e le prossime nel loro giorno.
export function allowanceEvents(allowances = [], entries = [], from, to) {
  if (!valid(from) || !valid(to) || to < from) return [];
  const out = [], byId = new Map(allowances.map(a => [a.id, a]));
  for (const e of entries) {
    const allowance = byId.get(e.allowance_id);
    if (allowance && (e.kind || 'allowance') === 'allowance' && e.on_date >= from && e.on_date <= to) out.push({ id: `${allowance.id}-${e.on_date}`, date: e.on_date, name: allowance.name, cents: Number(e.amount_cents), allowance });
  }
  for (const a of allowances) {
    if (!valid(a.next_on)) continue;
    for (let day = a.next_on, n = 0; day <= to && n < 60; day = nextAllowanceDay(a.every, Number(a.day), day), n++)
      if (day >= from && !out.some(e => e.id === `${a.id}-${day}`)) out.push({ id: `${a.id}-${day}`, date: day, name: a.name, cents: Number(a.amount_cents), allowance: a });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name));
}

// ===== Controlli prima di salvare: { value } oppure { error } (chiave del testo) =====
// current: la paghetta com'era; la prossima data si ricalcola solo se cambia il giorno, il ritmo o la pausa.
export function normalizeAllowance(form = {}, { today, members = [], homeId = null, others = [], current = null } = {}) {
  const name = clean(form.name, ALLOWANCE_LIMITS.name);
  if (!name) return { error: 'allowance.error.name' };
  if (others.some(a => a.id !== form.id && same(a.name, name))) return { error: 'allowance.error.duplicate' };
  const amount = String(form.amount ?? '').trim() === '' ? 0 : toCents(form.amount);
  if (amount === null || amount < 0 || amount > ALLOWANCE_LIMITS.maxCents) return { error: 'allowance.error.amount' };
  const every = ALLOWANCE_EVERY.includes(form.every) ? form.every : 'week', day = Number(form.day);
  if (!Number.isInteger(day) || day < 1 || day > (every === 'week' ? 7 : 31)) return { error: 'allowance.error.day' };
  const child_user = homeId && form.child_user ? form.child_user : null;
  if (child_user && !members.some(m => m.user_id === child_user)) return { error: 'allowance.error.member' };
  const paused = Boolean(form.paused), active = amount > 0 && !paused;
  const keep = current && valid(current.next_on) && current.every === every && Number(current.day) === day;
  // Il giorno scelto vale da oggi: se oggi è il giorno giusto, la prima paghetta è oggi.
  const next_on = !active ? null : keep ? current.next_on : nextAllowanceDay(every, day, addDaysISO(today, -1));
  return { value: { name, child_user, amount_cents: amount, every, day, paused, next_on, notes: clean(form.notes, ALLOWANCE_LIMITS.notes) } };
}

// kind: «extra» (altri soldi), «spend» (ha speso); per un obiettivo «save» (mette da parte) o «take» (riprende).
export function normalizeEntry(form = {}, { today } = {}) {
  const cents = toCents(form.amount);
  if (cents === null || cents < 1 || cents > ALLOWANCE_LIMITS.maxEntryCents) return { error: 'allowance.error.entryAmount' };
  if (!valid(form.on_date) || form.on_date > today) return { error: 'allowance.error.date' };
  const note = clean(form.note, ALLOWANCE_LIMITS.note);
  if (form.kind === 'save' || form.kind === 'take') return form.goal_id ? { value: { kind: 'goal', goal_id: form.goal_id, amount_cents: form.kind === 'save' ? -cents : cents, on_date: form.on_date, note } } : { error: 'allowance.error.goal' };
  if (!['extra', 'spend'].includes(form.kind)) return { error: 'allowance.error.entryAmount' };
  return { value: { kind: form.kind, amount_cents: form.kind === 'spend' ? -cents : cents, on_date: form.on_date, note } };
}

export function normalizeGoal(form = {}) {
  const title = clean(form.title, ALLOWANCE_LIMITS.title), target_cents = toCents(form.target);
  if (title.length < 2) return { error: 'allowance.error.goalTitle' };
  if (target_cents === null || target_cents < 1 || target_cents > ALLOWANCE_LIMITS.maxEntryCents) return { error: 'allowance.error.goalTarget' };
  return { value: { title, target_cents } };
}
