// Vacanze dei figli (scelta dell'utente del 29 dicembre 2026, giro 22; migrate_v131): i giorni in cui la scuola è chiusa, chi può
// stare con loro e quelli scoperti. Funzioni pure per app/Breaks.jsx, per l'Agenda, la Home e gli avvisi.
// - Una vacanza è una fila di giorni di scuola senza scuola: una chiusura scritta in «Scuola e attività», un festivo, o fuori
//   dalle date dell'anno scolastico. Senza un orario la scuola è dal lunedì al venerdì.
// - Un giorno è a posto se il figlio è dall'altro genitore, se c'è qualcuno che ha detto di sì (nonni, centro estivo, viaggio) o
//   se in casa c'è sempre qualcuno fra le 8 e le 17 secondo i turni, ferie comprese. Di chi non ha i turni segnati non si sa
//   niente, e non si dice. Le ferie si segnano nei turni: qui si propone solo quali giorni prendere.
import { addDaysISO } from './dates.mjs';
import { daysBetween, weekdayOf } from './school.mjs';
import { isHoliday } from './installments.mjs';
import { isWeekly, shiftOn, works } from './shifts.mjs';
import { childrenOf, homeName, nightOf, parentName } from './custody.mjs';

export const PLAN_KINDS = Object.freeze(['person', 'camp', 'away']);
export const PLAN_STATES = Object.freeze(['asked', 'yes', 'no']);
export const BREAK_LIMITS = Object.freeze({ who: 80, notes: 200, perSpace: 300, range: 120, maxCents: 10000000, horizon: 300, gap: 60, leave: 10 });
export const DAY = Object.freeze({ from: 480, to: 1020 });
const ISO = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const minutes = time => Number(String(time).slice(0, 2)) * 60 + Number(String(time).slice(3, 5)), clock = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const hm = time => String(time || '').slice(0, 5);
const within = (row, iso) => row.from_on <= iso && (row.until_on || row.from_on) >= iso;

// Un figlio in un giorno: null se non è un giorno di scuola, altrimenti { closed, why, title } (why: event, term, holiday).
export function schoolOn(student, { studentSlots = [], studentEvents = [] } = {}, iso) {
  const days = new Set(studentSlots.filter(s => s.student_id === student.id && s.kind === 'school' && !(s.from_on && iso < s.from_on) && !(s.until_on && iso > s.until_on)).map(s => s.weekday)), weekday = weekdayOf(iso);
  if (days.size ? !days.has(weekday) : weekday > 5) return null;
  const event = studentEvents.find(e => e.student_id === student.id && e.kind === 'closed' && e.on_date <= iso && (e.until_on || e.on_date) >= iso);
  if (event) return { closed: true, why: 'event', title: event.title };
  const { term_start: start, term_end: end } = student;
  // Finita la scuola non si sa quando ricomincia finché non si scrivono le date del nuovo anno: si arriva al 10 settembre.
  if (start && iso < start) return { closed: true, why: 'term', title: '' };
  if (end && iso > end) return iso <= `${end.slice(0, 4)}-09-10` ? { closed: true, why: 'term', title: '', guess: true } : { closed: false };
  return isHoliday(iso) ? { closed: true, why: 'holiday', title: '' } : { closed: false };
}

// Chi va all'università si arrangia: qui contano i figli che vanno a scuola.
export const pupils = (students = []) => students.filter(s => s.level !== 'university');
// Le vacanze fra due date: { id, from, until, why, title, guess, days: [{ iso, students }] }.
export function breaksOf(all = [], sources = {}, from, to) {
  const out = [], students = pupils(all); let run = null;
  for (let iso = from, n = 0; iso <= to && n < 500; iso = addDaysISO(iso, 1), n++) {
    const found = students.map(student => ({ student, on: schoolOn(student, sources, iso) })).filter(x => x.on), off = found.filter(x => x.on.closed);
    if (!found.length) continue;
    if (!off.length) { run = null; continue; }
    if (!run) { run = { id: iso, from: iso, until: iso, why: off[0].on.why, title: '', guess: false, days: [] }; out.push(run); }
    const named = off.find(x => x.on.title); if (named && !run.title) { run.title = named.on.title; run.why = 'event'; } else if (off.some(x => x.on.why === 'term') && run.why === 'holiday') run.why = 'term';
    run.until = iso; run.guess = run.guess || off.some(x => x.on.guess); run.days.push({ iso, students: off.map(x => x.student) });
  }
  return out;
}

// Chi lavora dal lunedì al venerdì non lavora nei festivi, se non è scritto il contrario; chi fa i turni sì.
const festive = (shift, on, iso) => !on?.change && !shift.roster && isHoliday(iso) && isWeekly(shift) && shift.slots.every((slot, i) => i % 7 < 5 || !slot);
const atWork = (shift, days, iso) => { const on = shiftOn(shift, days, iso); return works(on) && !festive(shift, on, iso) ? on : null; };
// Le ore fra le 8 e le 17 in cui una persona è occupata, con il viaggio e il sonno dopo una notte; null se non si sa.
function busy(mine, days, iso) {
  let known = false; const out = [];
  for (const shift of mine) for (const back of [1, 0]) {
    const on = shiftOn(shift, days, addDaysISO(iso, -back)); if (!on) continue;
    if (!back) known = true; if (!works(on) || (back && !on.overnight) || festive(shift, on, addDaysISO(iso, -back))) continue;
    const pad = Number(shift.margin_minutes) || 0, start = minutes(on.from) - back * 1440 - pad, end = Math.max(minutes(on.to) + (on.overnight ? 1440 : 0) - back * 1440 + pad, back && shift.sleep_until ? minutes(shift.sleep_until) : -1440);
    const a = Math.max(DAY.from, start), b = Math.min(DAY.to, end); if (b > a) out.push([a, b]);
  }
  return known ? out.sort((x, y) => x[0] - y[0]).reduce((list, [a, b]) => { const last = list.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else list.push([a, b]); return list; }, []) : null;
}
// Chi c'è in casa quel giorno: { known, free: nomi liberi tutto il giorno, gaps: [[da, a]] senza nessuno }.
export function homeOn(shifts = [], shiftDays = [], iso) {
  const people = new Map(); for (const s of shifts) { const key = s.who.trim().toLowerCase(); people.set(key, [...(people.get(key) || []), s]); }
  let gaps = [[DAY.from, DAY.to]], known = false; const free = [];
  for (const mine of people.values()) { const taken = busy(mine, shiftDays, iso); if (!taken) continue; known = true; if (!taken.length) free.push(mine[0].who); gaps = gaps.flatMap(([a, b]) => taken.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([p, q]) => q > p)); }
  // Di chi non ha i turni segnati non si sa niente: in un festivo, però, di solito si è a casa.
  return { known, free, gaps: known ? gaps.filter(([a, b]) => b - a >= BREAK_LIMITS.gap) : isHoliday(iso) ? [] : [[DAY.from, DAY.to]] };
}
// Chi vive in questa casa: con due case i turni dell'altro genitore ci possono essere, ma se è libero non è qui.
export const livesHere = (shift, custody = []) => !custody.some(c => { const other = clean(parentName(c, (c.here || 'a') === 'a' ? 'b' : 'a'), 80).toLowerCase(); return other && other === clean(shift.who, 80).toLowerCase(); });
const row = (r, extra) => ({ starts_at: r.starts_at ? minutes(r.starts_at) : DAY.from, ends_at: r.ends_at ? minutes(r.ends_at) : DAY.to, whole: !r.starts_at, ...extra });

// Un figlio in un giorno di vacanza: { state, who, plan, gaps }. state: other (dall'altro genitore), plan (c'è qualcuno), asked
// (chiesto, si aspetta), home (in casa c'è qualcuno), open (scoperto).
export function careOn(student, iso, sources = {}) {
  const { custody = [], custodyDays = [], shifts = [], shiftDays = [], breakPlans = [], covers = [] } = sources;
  const two = custody.find(c => childrenOf(c, [student]).length), night = two && nightOf(two, custodyDays, iso);
  if (night && night.place !== (two.here || 'a')) return { state: 'other', who: homeName(two, night.place), plan: null, gaps: [] };
  const mine = breakPlans.filter(p => p.state !== 'no' && within(p, iso) && (!p.student_id || p.student_id === student.id)).map(p => row(p, { plan: p, who: p.who, state: p.state }));
  const sitters = covers.filter(c => c.state !== 'no' && c.on_date === iso && (!c.children || childrenOf({ children: c.children }, [student]).length)).map(c => row(c, { plan: null, who: c.who, state: c.state }));
  const home = homeOn(shifts.filter(s => livesHere(s, custody)), shiftDays, iso), all = [...mine, ...sitters];
  // Un sì che copre almeno metà di ogni buco basta: al resto ci pensa chi legge, che gli orari li vede.
  const enough = list => home.gaps.every(([a, b]) => { const got = list.map(x => [Math.max(a, x.starts_at), Math.min(b, x.ends_at)]).filter(([p, q]) => q > p).sort((x, y) => x[0] - y[0]).reduce((sum, [p, q]) => { const start = Math.max(p, sum.at); return { at: Math.max(sum.at, q), n: sum.n + Math.max(0, q - start) }; }, { at: a, n: 0 }).n; return got >= (b - a) / 2; });
  const yes = all.filter(x => x.state === 'yes'), names = list => [...new Set(list.map(x => x.who))].join(', '), whole = yes.find(x => x.whole);
  if (whole || (yes.length && home.gaps.length && enough(yes))) return { state: 'plan', who: names(whole ? [whole] : yes), plan: (whole || yes[0]).plan, gaps: [] };
  if (!home.gaps.length) return { state: 'home', who: home.free.join(', '), plan: null, gaps: [] };
  const gaps = home.gaps.map(([a, b]) => ({ from: clock(a), to: clock(b), whole: a === DAY.from && b === DAY.to }));
  if (all.length && enough(all)) return { state: 'asked', who: names(all), plan: all.find(x => x.state === 'asked')?.plan || null, gaps };
  return { state: 'open', who: '', plan: null, gaps };
}

// Una vacanza con dentro tutto: ogni giorno e ogni figlio, i pezzi scoperti di fila, i conti.
const WORST = ['open', 'asked', 'plan', 'home', 'other'];
export function planBreak(brk, sources = {}, today = '') {
  const days = brk.days.map(({ iso, students }) => { const kids = students.map(student => ({ student, ...careOn(student, iso, sources) })); return { iso, past: Boolean(today) && iso < today, kids, state: WORST.find(s => kids.some(k => k.state === s)) }; });
  const open = []; let last = null;
  for (const [i, d] of days.entries()) { if (d.past || !['open', 'asked'].includes(d.state)) { last = null; continue; } if (last && last.state === d.state && last.i === i - 1) { last.until = d.iso; last.days.push(d.iso); last.i = i; } else { last = { from: d.iso, until: d.iso, state: d.state, days: [d.iso], i }; open.push(last); } }
  const count = state => days.filter(d => !d.past && d.state === state).length, places = new Map();
  // Con due case: quanti giorni di vacanza con ciascuno.
  for (const c of sources.custody || []) for (const place of ['a', 'b']) { const n = brk.days.filter(d => childrenOf(c, d.students).length && nightOf(c, sources.custodyDays, d.iso)?.place === place).length; if (n) places.set(`${c.id}:${place}`, { name: homeName(c, place), days: n }); }
  const plans = (sources.breakPlans || []).filter(p => p.from_on <= brk.until && (p.until_on || p.from_on) >= brk.from).sort((a, b) => a.from_on.localeCompare(b.from_on) || a.who.localeCompare(b.who));
  return { ...brk, days, stretches: open.map(({ i, ...x }) => x), counts: { open: count('open'), asked: count('asked'), plan: count('plan'), home: count('home'), other: count('other') }, homes: [...places.values()], plans, cents: plans.filter(p => p.state !== 'no').reduce((sum, p) => sum + (Number(p.cost_cents) || 0), 0) };
}

// Ferie: i giorni in cui una persona lavorerebbe, fra quelli chiesti; sono quelli da segnare nei suoi turni.
export function leaveDays(shift, shiftDays = [], days = []) {
  return days.filter(iso => atWork(shift, shiftDays, iso)).map(iso => ({ shift_id: shift.id, on_date: iso, slot: '', kind: 'leave', code: '', note: '' }));
}
export const leavesIn = (shift, shiftDays = [], brk) => shiftDays.filter(d => d.shift_id === shift.id && d.kind === 'leave' && d.on_date >= brk.from && d.on_date <= brk.until).length;

// Dei giorni scoperti si avvisa solo chi ha scritto i turni o il piano di una vacanza: agli altri non si saprebbe che cosa dire.
export const knows = ({ shifts = [], breakPlans = [] } = {}) => shifts.length > 0 || breakPlans.length > 0;
// Quelle da mostrare: un festivo da solo, se è tutto a posto, no.
export const worthShowing = b => b.why !== 'holiday' || b.counts.open > 0 || b.counts.asked > 0;
// Giorni di fila con la stessa risposta per tutti: { from, until, count, parts: [{ names, state, who, gaps }] }. Serve all'elenco sotto
// il calendario e al testo da mandare.
export function groupDays(b) {
  const out = [];
  for (const d of b.days) {
    const parts = []; for (const k of d.kids) { const key = JSON.stringify([k.state, k.who, k.gaps]), same = parts.find(p => p.key === key); if (same) same.names.push(k.student.name); else parts.push({ key, names: [k.student.name], state: k.state, who: k.who, gaps: k.gaps }); }
    const key = JSON.stringify([parts.map(p => [p.key, p.names]), d.past]), last = out.at(-1); if (last?.key === key) { last.until = d.iso; last.count++; } else out.push({ key, from: d.iso, until: d.iso, count: 1, past: d.past, parts, everyone: d.kids.length });
  }
  return out;
}
// Il calendario di una vacanza a settimane, dal lunedì; senza sabato e domenica se nessuno va a scuola quei giorni.
export function breakGrid(b) {
  const byDay = new Map(b.days.map(d => [d.iso, d])), width = b.days.some(d => weekdayOf(d.iso) > 5) ? 7 : 5, out = [];
  for (let monday = addDaysISO(b.from, 1 - weekdayOf(b.from)); monday <= b.until; monday = addDaysISO(monday, 7)) out.push(Array.from({ length: width }, (_, i) => { const iso = addDaysISO(monday, i); return { iso, day: byDay.get(iso) || null, inside: iso >= b.from && iso <= b.until }; }));
  return out;
}

// Per l'Agenda e il calendario: chi sta con loro (dal primo giorno che si vede), e dove cominciano i giorni scoperti.
export function planEvents(plans = [], students = [], from, to) {
  const names = new Map(students.map(s => [s.id, s.name]));
  return plans.filter(p => p.state !== 'no' && (p.until_on || p.from_on) >= from && p.from_on <= to).map(p => { const date = p.from_on < from ? from : p.from_on, until = p.until_on || p.from_on; return { id: `plan-${p.id}`, sub: p.state === 'asked' ? 'asked' : 'plan', date, who: p.who, name: p.student_id ? names.get(p.student_id) || '' : '', time: hm(p.starts_at), days: daysBetween(date, until) + 1 }; });
}
export function breakEvents(sources = {}, from, to, today = from) {
  const out = planEvents(sources.breakPlans, sources.students, from, to);
  if (knows(sources)) for (const brk of breaksOf(sources.students, sources, addDaysISO(from, -7), to)) for (const s of planBreak(brk, sources, today).stretches) if (s.state === 'open' && s.from >= from && s.from <= to) out.push({ id: `open-${s.from}`, sub: 'open', date: s.from, who: '', name: '', time: '', days: s.days.length });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
// Avviso: due settimane prima dei primi giorni scoperti, e tre giorni prima.
export const BREAK_ALERT_DAYS = Object.freeze([14, 3]);
export function pendingBreaks(sources = {}, today) {
  if (!knows(sources)) return null;
  const far = addDaysISO(today, BREAK_ALERT_DAYS[0]), first = breaksOf(sources.students, sources, addDaysISO(today, -7), addDaysISO(far, 60)).map(b => planBreak(b, sources, today)).flatMap(b => b.stretches.filter(s => s.state === 'open').map(s => ({ ...s, title: b.title }))).find(s => s.from >= today);
  if (!first) return null; const days = daysBetween(today, first.from), step = [...BREAK_ALERT_DAYS].reverse().find(n => days <= n);
  return step === undefined ? null : { from: first.from, until: first.until, count: first.days.length, title: first.title, days, event_date: addDaysISO(first.from, -step) };
}

export function normalizePlan(form = {}, students = []) {
  const who = clean(form.who, BREAK_LIMITS.who), until = form.until_on || form.from_on, starts = form.starts_at || '', ends = form.ends_at || '';
  if (!who) return { error: 'breaks.error.who' };
  if (!valid(form.from_on) || !valid(until) || until < form.from_on || daysBetween(form.from_on, until) > BREAK_LIMITS.range) return { error: 'breaks.error.dates' };
  if (Boolean(starts) !== Boolean(ends) || (starts && (!TIME.test(starts) || !TIME.test(ends) || hm(ends) <= hm(starts)))) return { error: 'breaks.error.times' };
  const cents = form.cost === '' || form.cost == null ? null : Math.round(Number(String(form.cost).replace(',', '.')) * 100);
  if (cents !== null && !(Number.isSafeInteger(cents) && cents >= 0 && cents <= BREAK_LIMITS.maxCents)) return { error: 'breaks.error.cost' };
  return { value: { student_id: students.some(s => s.id === form.student_id) ? form.student_id : null, from_on: form.from_on, until_on: until, kind: PLAN_KINDS.includes(form.kind) ? form.kind : 'person', who, starts_at: starts ? hm(starts) : null, ends_at: ends ? hm(ends) : null, state: PLAN_STATES.includes(form.state) ? form.state : 'yes', cost_cents: cents || null, notes: clean(form.notes, BREAK_LIMITS.notes) } };
}
