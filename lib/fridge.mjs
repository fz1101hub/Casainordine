// Da appendere al frigo (scelta dell'utente del 29 dicembre 2026, giro 23): i foglietti della settimana da stampare su un A4, nello
// stile del Taccuino. Qui si decide che cosa va su ogni foglietto; la pagina è app/Fridge.jsx. Le letture sono quelle dell'Agenda
// (lib/agenda-sources.mjs). Le scelte restano su questo dispositivo. I soldi non si stampano se non lo si chiede.
import { addDaysISO } from './dates.mjs';
import { AGENDA_GROUPS } from './agenda.mjs';
import { MEAL_SLOTS, mealsOfDay, weekDays, weekStart } from './meals.mjs';
import { shiftWeek } from './shifts.mjs';
import { lessonWeek } from './lessons.mjs';
import { collectionsBetween } from './waste.mjs';
import { studentDay } from './school.mjs';
import { nextMeeting, openPoints } from './meeting.mjs';
import { challengeSheet, pactSheet, partySheet, skillSheet } from './together.mjs';
import { childrenOf, homeName, nightOf, rideParents } from './custody.mjs';

export const FRIDGE_KEY = 'casainordine-frigo';
export const FRIDGE_SHEETS = Object.freeze(['week', 'menu', 'shopping', 'chores', 'kids', 'shifts', 'lessons', 'homework', 'waste', 'meeting', 'party', 'challenges', 'skills', 'pacts', 'notes']);
export const FRIDGE_GROUPS = Object.freeze(['family', 'kids', 'home', 'money']);
// Un A4 con un centimetro di margine, in pixel (96 per pollice): 190 per 277 millimetri, con un filo di sicurezza in altezza.
export const FRIDGE_PAPER = Object.freeze({ portrait: Object.freeze({ width: 718, height: 1036 }), landscape: Object.freeze({ width: 1046, height: 708 }) });
export const FRIDGE_LIMITS = Object.freeze({ title: 40, perDay: 12, shopping: 40, lines: 6, homework: 30, points: 12, pointLines: 3, late: 6, back: 30, maxSize: 21, aloneSize: 28, minSize: 10.5 });
export const FRIDGE_DEFAULT = Object.freeze({ sheets: null, groups: Object.freeze(['family', 'kids', 'home']), week: 'this', paper: 'portrait', pages: 'one', ink: 'color', title: '' });
// Le voci che hanno un foglietto loro non si ripetono nei giorni.
const OWN = new Set(['meal', 'chore', 'waste', 'shift']);
const pick = (value, list, start) => (list.includes(value) ? value : start), some = (value, list) => list.filter(x => value.includes(x));

export function normalizeFridge(value) {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {}, D = FRIDGE_DEFAULT;
  return { sheets: Array.isArray(v.sheets) ? some(v.sheets, FRIDGE_SHEETS) : null, groups: Array.isArray(v.groups) ? some(v.groups, FRIDGE_GROUPS) : [...D.groups], week: pick(v.week, ['this', 'next'], D.week), paper: pick(v.paper, ['portrait', 'landscape'], D.paper), pages: pick(v.pages, ['one', 'each'], D.pages), ink: pick(v.ink, ['color', 'light'], D.ink), title: typeof v.title === 'string' ? v.title.replace(/\s+/g, ' ').trimStart().slice(0, FRIDGE_LIMITS.title) : '' };
}
export function readFridge(storage) { try { return normalizeFridge(JSON.parse(storage?.getItem(FRIDGE_KEY) || 'null')); } catch { return normalizeFridge(null); } }
export function saveFridge(storage, value) { try { storage.setItem(FRIDGE_KEY, JSON.stringify(normalizeFridge(value))); return true; } catch { return false; } }

export const fridgeMonday = (today, week) => addDaysISO(weekStart(today), week === 'next' ? 7 : 0);
// Il periodo da leggere: la settimana, e un mese indietro per le attività rimaste.
export const fridgeRange = (today, monday) => { const back = addDaysISO(today, -FRIDGE_LIMITS.back); return { from: back < monday ? back : monday, to: addDaysISO(monday, 6) }; };

// I sette giorni con quello che c'è (senza le voci che hanno un foglietto loro, né «Come sta»: il frigo lo leggono tutti) e le attività rimaste indietro.
export function weekSheet(items = [], monday, today, groups = FRIDGE_DEFAULT.groups) {
  const kinds = new Set(groups.flatMap(g => AGENDA_GROUPS[g] || []).filter(k => !OWN.has(k))), shown = items.filter(i => kinds.has(i.kind) && i.sub !== 'homework' && i.sub !== 'check'), start = today > monday ? today : monday;
  return { days: weekDays(monday).map(date => { const list = shown.filter(i => i.date === date); return { date, items: list.slice(0, FRIDGE_LIMITS.perDay), more: Math.max(0, list.length - FRIDGE_LIMITS.perDay) }; }), late: shown.filter(i => i.kind === 'task' && i.date < start && i.date < monday).slice(0, FRIDGE_LIMITS.late) };
}
// Pranzo e cena sempre, anche vuoti: si scrivono a mano. Colazione e merenda solo se ci sono.
export function menuSheet(meals = [], monday) {
  const days = weekDays(monday), mine = meals.filter(m => days.includes(m.on_date)), slots = MEAL_SLOTS.filter(s => s === 'lunch' || s === 'dinner' || mine.some(m => m.slot === s));
  return { slots, days: days.map(date => ({ date, cells: slots.map(slot => mealsOfDay(mine, date).filter(m => m.slot === slot).map(m => m.title)) })), empty: !mine.length };
}
// A chi tocca ogni giorno, se ognuno fa la sua parte: dalla prossima data in avanti, una persona dopo l'altra. Una in ritardo parte da oggi.
export function choreSheet(chores = [], monday, today) {
  const days = weekDays(monday), last = days[6];
  return chores.map(chore => {
    const people = Array.isArray(chore.people) ? chore.people : [], step = Math.max(1, Number(chore.every_days) || 1), marks = new Map(); let date = chore.next_on < today ? today : chore.next_on, turn = Math.max(0, Number(chore.turn) || 0);
    for (let n = 0; date <= last && n < 400; n++, date = addDaysISO(date, step), turn++) if (date >= monday) marks.set(date, people.length ? people[turn % people.length]?.name || '' : '');
    return { id: chore.id, title: chore.title, cells: days.map(d => (marks.has(d) ? { who: marks.get(d) } : null)) };
  }).filter(c => c.cells.some(Boolean)).sort((a, b) => a.title.localeCompare(b.title));
}
// Una riga per persona: { id, who, cells: [{ from, to, kind } o null] }.
export const shiftSheet = (shifts = [], shiftDays = [], monday) => shiftWeek(shifts, shiftDays, monday).map(({ shift, days }) => ({ id: shift.id, who: shift.who, cells: days.map(d => (d.on ? { from: d.on.from, to: d.on.to, kind: d.on.kind } : null)) })).filter(r => r.cells.some(Boolean));
export const lessonSheets = (students = [], lessons = [], events = [], monday) => [...students].sort((a, b) => a.name.localeCompare(b.name)).map(student => ({ student, week: lessonWeek(student, lessons, events, monday) })).filter(x => x.week.rows.length);
// Che cosa passa ogni giorno: solo i giorni con un ritiro.
export const wasteSheet = (rules = [], days = [], monday) => collectionsBetween(rules, days, monday, addDaysISO(monday, 6)).map(d => ({ date: d.date, rules: d.items.map(i => i.rule), bulky: d.bulky.length > 0 })).filter(d => d.rules.length || d.bulky);
// I figli: chi li porta e chi li prende (la prima e l'ultima cosa della giornata) e da chi dormono.
export function kidsSheet(sources = {}, monday) {
  const days = weekDays(monday), { students = [], studentSlots = [], studentRides = [], studentEvents = [], custody = [], custodyDays = [] } = sources, parentOf = rideParents(custody, custodyDays);
  const rides = [...students].sort((a, b) => a.name.localeCompare(b.name)).map(student => { const cells = days.map(iso => { const list = studentDay(student, { slots: studentSlots, rides: studentRides, events: studentEvents, parentOf }, iso).filter(i => i.type !== 'event'), takes = list.filter(i => i.takes)[0], collects = list.filter(i => i.collects).at(-1); return takes || collects ? { takes: takes ? { who: takes.takes, time: takes.time } : null, collects: collects ? { who: collects.collects, time: collects.ends } : null } : null; }); return { id: student.id, name: student.name, cells }; }).filter(r => r.cells.some(Boolean));
  const nights = custody.map(c => ({ id: c.id, name: childrenOf(c, students).map(s => s.name).join(', ') || c.children, cells: days.map(iso => { const night = nightOf(c, custodyDays, iso); return night ? homeName(c, night.place) : ''; }) })).filter(r => r.cells.some(Boolean));
  return { rides, nights };
}
// I compiti della settimana ancora da fare, giorno per giorno: { days: [{ date, items: [{ id, who, subject, title }] }], more }.
export function homeworkSheet(students = [], homework = [], monday) {
  const names = new Map(students.map(s => [s.id, s.name])), days = weekDays(monday), all = homework.filter(h => !h.done_on && names.has(h.student_id) && days.includes(h.due_on)).sort((a, b) => a.due_on.localeCompare(b.due_on) || names.get(a.student_id).localeCompare(names.get(b.student_id)) || a.subject.localeCompare(b.subject)), list = all.slice(0, FRIDGE_LIMITS.homework);
  return { days: days.map(date => ({ date, items: list.filter(h => h.due_on === date).map(h => ({ id: h.id, who: names.get(h.student_id), subject: h.subject, title: h.title.split('\n').join(' ') })) })).filter(d => d.items.length), more: all.length - list.length, several: new Set(all.map(h => h.student_id)).size > 1 };
}
// La riunione: il prossimo giorno (da oggi, o dal lunedì della settimana dopo) e i punti aperti, con qualche riga per scriverne altri.
export function meetingSheet({ settings = [], meetings = [], points = [] } = {}, monday, today) {
  const open = openPoints(points), next = nextMeeting(settings[0] || null, meetings, today > monday ? today : monday); return { next, points: open.slice(0, FRIDGE_LIMITS.points).map(p => ({ id: p.id, body: p.body })), more: Math.max(0, open.length - FRIDGE_LIMITS.points) };
}
export const shoppingSheet = (rows = []) => { const list = rows.filter(r => !r.checked).slice(0, FRIDGE_LIMITS.shopping); return { list, more: Math.max(0, rows.filter(r => !r.checked).length - list.length), blank: Math.max(3, 10 - list.length) }; };

// Quali foglietti hanno senso: settimana, menu, spesa e righe da scrivere anche vuoti; gli altri solo se c'è qualcosa.
export function fridgeAvailable(data, { shared = true } = {}) {
  const has = { week: true, menu: true, shopping: shared, chores: data.chores.length > 0, kids: data.kids.rides.length + data.kids.nights.length > 0, shifts: data.shifts.length > 0, lessons: data.lessons.length > 0, homework: data.homework.days.length > 0, waste: data.waste.length > 0, party: Boolean(data.party), challenges: data.challenges.length > 0, skills: data.skills.length > 0, pacts: data.pacts.list.length > 0, meeting: Boolean(data.meeting.next) || data.meeting.points.length > 0, notes: true };
  return FRIDGE_SHEETS.filter(s => has[s]);
}
// La prima volta: tutto quello che ha qualcosa dentro; il menu se è pieno, altrimenti le righe da scrivere. I patti si scelgono: sono lunghi.
export const fridgeChosen = (prefs, available, data) => (prefs.sheets ? available.filter(s => prefs.sheets.includes(s)) : available.filter(s => (s === 'menu' ? !data.menu.empty : s === 'shopping' ? data.shopping.list.length > 0 : s !== 'pacts')));

// I fogli: uno per ognuno, oppure tutto insieme; se non ci sta, la casa davanti e i figli e i turni su un secondo foglio, e così via a
// metà finché ogni foglio ci sta. fits(elenco): true, false o niente se non è ancora stato misurato.
const SECOND = new Set(['kids', 'shifts', 'lessons', 'homework', 'waste', 'challenges', 'skills', 'pacts']);
export function fridgePages(chosen, mode, fits = () => true) {
  if (mode === 'each') return chosen.map(s => [s]); if (!chosen.length) return [];
  const parts = list => { if (list.length < 2 || fits(list) !== false) return [list]; const front = list.filter(s => !SECOND.has(s)), back = list.filter(s => SECOND.has(s)), half = Math.ceil(list.length / 2); return (front.length && back.length ? [front, back] : [list.slice(0, half), list.slice(half)]).flatMap(parts); };
  return parts(chosen);
}

// Chi prende tutta la larghezza: le tabelle dei sette giorni (sdraiato solo la prima) e un foglietto che resterebbe da solo nella sua riga.
const WIDE = new Set(['week', 'chores', 'kids', 'shifts', 'lessons', 'pacts']);
export const fridgeCells = (list, data) => list.flatMap(s => (s === 'lessons' ? data.lessons.map(l => `lessons-${l.student.id}`) : [s]));
export function fridgeFull(cells, paper) {
  const full = new Set(); let alone = null;
  cells.forEach((cell, i) => { if (WIDE.has(cell.split('-')[0]) && (paper === 'portrait' || !i)) { full.add(cell); if (alone) full.add(alone); alone = null; } else alone = alone ? null : cell; });
  if (alone) full.add(alone); return full;
}

export function fridgeData(sources = {}, { items = [], shopping = [], meeting = {}, monday, today, groups }) {
  return { week: weekSheet(items, monday, today, groups), menu: menuSheet(sources.meals, monday), chores: choreSheet(sources.chores, monday, today), shifts: shiftSheet(sources.shifts, sources.shiftDays, monday), lessons: lessonSheets(sources.students, sources.lessons, sources.studentEvents, monday), waste: wasteSheet(sources.wasteRules, sources.wasteDays, monday), kids: kidsSheet(sources, monday), shopping: shoppingSheet(shopping), homework: homeworkSheet(sources.students, sources.homework, monday), party: partySheet(sources.parties, sources.partyItems, today), challenges: challengeSheet(sources.challenges, sources.challengeLog, today), skills: skillSheet(sources.skills), pacts: pactSheet(sources.pacts), meeting: meetingSheet({ settings: sources.meetingSettings, ...meeting }, monday, today) };
}
