// Giardino: tipi, limiti e date degli interventi (prossima volta, finestre di mesi, stato di oggi).
// Staccato da lib/garden.mjs il 1° dicembre 2026: il riquadro della Home usa solo gardenAgenda, e con
// le proposte per tipo di pianta (PRESETS) scaricava 12 KB in più alla prima visita
// (scripts/prove-telefono-lento.mjs). lib/garden.mjs lo ripropone tutto com'era.
export const TASK_KINDS = Object.freeze(['fertilize', 'treatment', 'pruning', 'repotting', 'sowing', 'harvest', 'watering', 'other']);
// Registro: anche le note di diario (migrate_v59; prima della v59 il database accetta solo TASK_KINDS).
export const LOG_KINDS = Object.freeze([...TASK_KINDS.slice(0, -1), 'note', 'other']);
export const PLANT_KINDS = Object.freeze(['ornamental', 'fruit', 'vegetable', 'herb', 'lawn', 'hedge', 'indoor', 'other']);
export const GARDEN_LIMITS = Object.freeze({ name: 120, location: 80, notes: 1000, title: 120, product: 120, dose: 120,
  plantsPerSpace: 300, tasksPerPlant: 40, logPerPlant: 2000, maxEvery: 365, soonDays: 14, agendaDays: 30, graceDays: 7,
  bed: 60, maxHarvestDays: 400, maxWaitDays: 365, maxStockUse: 100000, rotationYears: 2, caption: 200, photosPerPlant: 300 });
// Clima della zona (lo stesso del Programma stagionale): inverni rigidi, moderati o miti.
export const CLIMATES = Object.freeze(['cold', 'mild', 'warm']);
// Famiglie botaniche per la rotazione dell'orto; le prime otto sono quelle che contano per le aiuole.
export const FAMILIES = Object.freeze(['solanaceae', 'cucurbitaceae', 'brassicaceae', 'fabaceae', 'asteraceae', 'apiaceae', 'amaryllidaceae', 'amaranthaceae', 'lamiaceae', 'rosaceae', 'other']);
export const ROTATION_FAMILIES = Object.freeze(FAMILIES.slice(0, 8));
// Si possono mangiare: per i trattamenti servono i giorni di attesa prima di raccogliere.
export const EDIBLE_KINDS = Object.freeze(['fruit', 'vegetable', 'herb']);
// Ogni quanti giorni, nelle scelte del modulo (0 = una volta per periodo).
export const EVERY_CHOICES = Object.freeze([0, 7, 10, 12, 14, 15, 21, 30, 45, 60, 90]);
export const ALL_MONTHS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

export const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const pad = n => String(n).padStart(2, '0');
export const parts = iso => iso.split('-').map(Number);
export const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function addDays(iso, days) {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
export function daysBetween(from, to) { return Math.round((Date.parse(to) - Date.parse(from)) / 86400000); }
export const firstOf = (y, m) => `${y}-${pad(m)}-01`;
export const nextMonth = (y, m) => (m === 12 ? [y + 1, 1] : [y, m + 1]);
export const prevMonth = m => (m === 1 ? 12 : m - 1);

// Mesi validi, senza doppioni, in ordine.
export function normalizeMonths(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(Number).filter(m => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
}

// Periodi: mesi consecutivi, anche a cavallo dell'anno (novembre → febbraio è un periodo solo).
// [3,4,10,11] → [[3,4],[10,11]]; [11,12,1,2] → [[11,12,1,2]]; tutti i mesi → [[1…12]].
export function monthWindows(list) {
  const months = normalizeMonths(list);
  if (!months.length) return [];
  if (months.length === 12) return [[...ALL_MONTHS]];
  const set = new Set(months), out = [];
  for (const start of months.filter(m => !set.has(prevMonth(m)))) {
    const run = [start];
    for (let m = start === 12 ? 1 : start + 1; set.has(m) && run.length < 12; m = m === 12 ? 1 : m + 1) run.push(m);
    out.push(run);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// Il periodo che contiene quel giorno, con le date vere di inizio e fine (o null).
export function windowAt(list, iso) {
  if (!ISO.test(iso || '')) return null;
  const [y, m] = parts(iso);
  const run = monthWindows(list).find(w => w.includes(m));
  if (!run) return null;
  if (run.length === 12) return { start: `${y}-01-01`, end: `${y}-12-31` };
  const first = run[0], last = run[run.length - 1];
  const startYear = first <= m ? y : y - 1;
  const endYear = last < first ? startYear + 1 : startYear;
  return { start: firstOf(startYear, first), end: `${endYear}-${pad(last)}-${pad(lastDay(endYear, last))}` };
}

// Il primo giorno, da quel giorno in poi, che cade in uno dei mesi.
export function firstActiveFrom(list, iso) {
  const set = new Set(normalizeMonths(list));
  if (!set.size || !ISO.test(iso || '')) return null;
  let [y, m] = parts(iso);
  if (set.has(m)) return iso;
  for (let i = 0; i < 12; i++) { [y, m] = nextMonth(y, m); if (set.has(m)) return firstOf(y, m); }
  return null;
}

// L'inizio del primo periodo che comincia dopo quel giorno.
export function nextWindowStart(list, iso) {
  const months = normalizeMonths(list);
  if (!months.length || !ISO.test(iso || '')) return null;
  let [y, m] = parts(iso);
  if (months.length === 12) return `${y + 1}-01-01`;
  const starts = new Set(monthWindows(months).map(w => w[0]));
  for (let i = 0; i < 24; i++) { [y, m] = nextMonth(y, m); if (starts.has(m)) return firstOf(y, m); }
  return null;
}

// Prossima data di un intervento.
// - Ripetuto (every_days > 0): l'ultima volta più l'intervallo; se cade fuori dai mesi, il primo
//   giorno del mese giusto successivo. Mai fatto: da oggi (o dall'inizio dei mesi).
// - Una volta per periodo (every_days = 0): mai fatto → oggi se siamo nel periodo, altrimenti
//   l'inizio del prossimo; fatto → l'inizio del periodo dopo quello in cui è stato fatto.
export function nextDue(task, today) {
  const months = normalizeMonths(task?.months);
  if (!months.length) return null;
  const every = Math.max(0, Math.min(GARDEN_LIMITS.maxEvery, Number(task.every_days) || 0));
  const last = ISO.test(task.last_done_on || '') ? task.last_done_on : null;
  if (!last) return ISO.test(today || '') ? firstActiveFrom(months, today) : null;
  let next;
  if (every > 0) next = firstActiveFrom(months, addDays(last, every));
  else { const window = windowAt(months, last); next = nextWindowStart(months, window ? window.end : last); }
  // Fatto tempo fa (registrato dopo): se anche il periodo della prossima volta è finito, si riparte
  // da oggi, invece di segnare «in ritardo» un intervento di una stagione già chiusa.
  if (next && ISO.test(today || '') && next < today && (windowAt(months, next)?.end || next) < today) return firstActiveFrom(months, today);
  return next;
}

// Fino a quando si può fare: fine del periodo (una volta per periodo), o una settimana dopo la data.
export function deadlineOf(task) {
  if (!ISO.test(task?.next_on || '')) return null;
  if (!(Number(task.every_days) > 0)) return windowAt(task.months, task.next_on)?.end || task.next_on;
  return addDays(task.next_on, GARDEN_LIMITS.graceDays);
}

// Stato oggi: late (passato il tempo utile), due (da fare), soon (entro due settimane),
// later (più avanti), none (nessuna data).
export function taskState(task, today) {
  if (!ISO.test(task?.next_on || '')) return 'none';
  if (task.next_on > today) return daysBetween(today, task.next_on) <= GARDEN_LIMITS.soonDays ? 'soon' : 'later';
  return today > (deadlineOf(task) || task.next_on) ? 'late' : 'due';
}

// Segnato come fatto quel giorno (today: oggi, se si registra un giorno passato): ultima volta e prossima data.
export function markDone(task, doneOn, today = doneOn) {
  return { last_done_on: doneOn, next_on: nextDue({ ...task, last_done_on: doneOn }, today) };
}

// Rimandato di qualche giorno (di base una settimana).
export function postpone(today, days = 7) { return addDays(today, days); }

// Da fare e in arrivo nei prossimi giorni (agendaDays): prima in ritardo, poi da fare, poi in arrivo.
export function gardenAgenda(tasks = [], today, days = GARDEN_LIMITS.agendaDays) {
  const order = { late: 0, due: 1, soon: 2, later: 3 };
  const until = addDays(today, days);
  return tasks.filter(t => ISO.test(t.next_on || '') && t.next_on <= until)
    .map(task => ({ task, state: taskState(task, today) }))
    .sort((a, b) => order[a.state] - order[b.state] || a.task.next_on.localeCompare(b.task.next_on) || String(a.task.title).localeCompare(String(b.task.title)));
}
