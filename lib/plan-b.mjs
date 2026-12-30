// Piano B (scelta dell'utente del 29 dicembre 2026, giro 25; migrate_v134): una giornata che salta. Si dice che cosa è successo e
// l'app guarda turni, scuola, impegni e rubrica: chi può restare, che cosa spostare, chi avvisare. Funzioni pure: planSteps dà i
// passi come chiavi e parametri, le parole le mette app/PlanB.jsx e il piano si salva come testo, da spuntare.
import { addDaysISO } from './dates.mjs';
import { fold } from './quick-add.mjs';
import { shiftOn, works } from './shifts.mjs';
import { studentDay, weekdayOf } from './school.mjs';
import { sameFirst } from './family-day.mjs';
import { eventTimes } from './family-events.mjs';

export const PLAN_KINDS = Object.freeze(['child_ill', 'school_closed', 'adult_ill', 'home_trouble', 'no_car', 'other']);
export const PLAN_LIMITS = Object.freeze({ plans: 200, steps: 40, days: 14, who: 80, notes: 500, text: 300 });
const ISO = /^\d{4}-\d{2}-\d{2}$/, clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim(), hm = t => String(t || '').slice(0, 5);
export const planDays = (from, until) => { const out = []; for (let d = from; d <= until && out.length < PLAN_LIMITS.days; d = addDaysISO(d, 1)) out.push(d); return out; };

// Gli adulti di casa: chi ha i turni e chi è nella casa, una volta sola.
export function adultsOf(members = [], shifts = []) { const out = []; for (const name of [...shifts.map(s => s.who), ...members]) if (name && !out.some(x => sameFirst(x, name))) out.push(name); return out; }
// Che cosa fa ognuno quel giorno: free (riposo o ferie), work con le ore, unknown se non ha turni segnati.
export function dayOf(name, { shifts = [], shiftDays = [] } = {}, iso) {
  const mine = shifts.filter(s => sameFirst(s.who, name)); if (!mine.length) return { name, state: 'unknown', from: '', to: '' };
  const on = mine.map(s => shiftOn(s, shiftDays, iso)).find(works); return on ? { name, state: 'work', from: hm(on.from), to: hm(on.to) } : { name, state: 'free', from: '', to: '' };
}
const RANK = { free: 0, unknown: 1, work: 2 };
export const whoCanStay = (adults, sources, iso, not = '') => adults.filter(a => !sameFirst(a, not)).map(a => dayOf(a, sources, iso)).sort((a, b) => RANK[a.state] - RANK[b.state]);
// Chi aiuta: baby-sitter e persone della rubrica che si riconoscono dal ruolo. Il telefono serve per chiamare.
const HELP = /nonn|zi[oa]\b|babysit|baby-sit|tata|vicin|grand|aunt|uncle|sitter|nanny|neighbo|abuel|ti[oa]\b|vecin|canguro|mamie|papi|tante|oncle|nounou|voisin|oma\b|opa\b|onkel|nachbar|tagesmutter|avo\b|avos|ama\b|vizinh/, DOCTOR = { child: /pediatr|kinderarzt/, adult: /medico|dottor|doctor|\bgp\b|medecin|hausarzt|arzt/ };
export const helpersOf = (contacts = [], workers = []) => [...workers.filter(w => ['babysitter', 'carer'].includes(w.role) && !w.ended_on).map(w => ({ name: w.name, phone: w.phone || '' })), ...contacts.filter(c => HELP.test(fold(`${c.name} ${c.role}`))).map(c => ({ name: c.name, phone: c.phone || '' }))].filter((h, i, all) => all.findIndex(x => x.name === h.name) === i).slice(0, 6);
const doctorOf = (contacts, kind) => contacts.find(c => DOCTOR[kind].test(fold(`${c.role} ${c.name}`))) || null;

// I passi: { id, key, params, date, choose (chi), phone, message }. choose: i nomi tra cui scegliere, il più adatto per primo.
export function planSteps({ kind, who = '', student_id = '', from_on, until_on }, { sources = {}, adults = [], contacts = [], workers = [], professionals = [], policies = [], today }) {
  const out = [], days = planDays(from_on, until_on), { students = [], studentSlots: slots = [], studentRides: rides = [], studentEvents = [], events = [], chores = [], meals = [], carBookings = [], condos = [] } = sources, helpers = helpersOf(contacts, workers);
  const push = (key, params = {}, more = {}) => { if (out.length < PLAN_LIMITS.steps) out.push({ id: `s${out.length + 1}`, key, params, date: more.date || '', choose: more.choose || [], phone: more.phone || '', message: more.message || '', people: more.people || [] }); };
  const kids = students.filter(s => (student_id ? s.id === student_id : kind === 'school_closed')), day = iso => kids.flatMap(k => studentDay(k, { slots, rides, events: studentEvents }, iso)), open = iso => weekdayOf(iso) <= 5;
  const stay = (iso, not) => { const people = whoCanStay(adults, sources, iso, not); push('stay', { child: kids.map(k => k.name).join(', ') || who }, { date: iso, people, choose: [...people.filter(p => p.state !== 'work').map(p => p.name), ...helpers.map(h => h.name), ...people.filter(p => p.state === 'work').map(p => p.name)] }); };
  const timed = (iso, only = () => true) => events.filter(e => eventTimes(e, iso, iso).length).filter(only).forEach(e => push('move', { title: e.title, time: hm(e.at_time) }, { date: iso }));

  if (kind === 'child_ill' || kind === 'school_closed') {
    if (kind === 'child_ill') { push('school', { child: who }, { message: 'school' }); const doctor = doctorOf(contacts, 'child'); push('pediatrician', { name: doctor?.name || '' }, { phone: doctor?.phone }); }
    for (const iso of days) {
      if (open(iso)) stay(iso, '');
      for (const i of day(iso)) { if (i.type === 'event' && !['closed'].includes(i.sub)) push(kind === 'child_ill' ? 'schoolEvent' : 'schoolEventCheck', { title: i.title, child: i.student.name }, { date: iso }); else if (i.type !== 'event' && i.type !== 'school' && kind === 'child_ill') push('activity', { title: i.title, time: i.time, child: i.student.name }, { date: iso }); }
      if (kind === 'school_closed' && open(iso) && !meals.some(m => m.on_date === iso && m.slot === 'lunch')) push('lunch', {}, { date: iso });
    }
    if (kind === 'child_ill') { if (days.some(open)) push('homework', { child: who }); if (days.some(iso => adults.some(a => dayOf(a, sources, iso).state === 'work'))) push('leave'); }
    if (helpers.length) push('helper', { name: helpers.map(h => h.name).join(', ') }, { phone: helpers.find(h => h.phone)?.phone, choose: helpers.map(h => h.name) });
  }
  if (kind === 'adult_ill') {
    const others = adults.filter(a => !sameFirst(a, who)); if (days.some(iso => dayOf(who, sources, iso).state === 'work')) push('work', { name: who }); const doctor = doctorOf(contacts, 'adult'); push('doctor', { name: doctor?.name || '' }, { phone: doctor?.phone });
    for (const iso of days) {
      for (const s of students) for (const i of studentDay(s, { slots, rides, events: studentEvents }, iso)) { if (sameFirst(i.takes, who)) push('takes', { child: s.name, time: i.time, name: who }, { date: iso, choose: [...others, ...helpers.map(h => h.name)] }); if (sameFirst(i.collects, who)) push('collects', { child: s.name, time: i.ends || i.time, name: who }, { date: iso, choose: [...others, ...helpers.map(h => h.name)] }); }
      timed(iso, e => (e.people || []).some(p => sameFirst(p, who)));
      if (!meals.some(m => m.on_date === iso && m.slot === 'dinner')) push('dinner', {}, { date: iso, choose: others });
    }
    for (const c of chores) { const turn = c.people?.[c.turn]?.name; if (turn && sameFirst(turn, who) && c.next_on <= until_on) push('chore', { title: c.title, name: who }, { date: c.next_on < from_on ? from_on : c.next_on, choose: others }); }
  }
  if (kind === 'home_trouble') {
    push('safe'); push('photos'); const pro = professionals.filter(p => p.phone); push('technician', { name: pro.length ? pro.slice(0, 3).map(p => p.name).join(', ') : '' }, { phone: pro.length === 1 ? pro[0].phone : '' });
    for (const iso of days.slice(0, 5)) { const people = whoCanStay(adults, sources, iso); push('waitTechnician', {}, { date: iso, people, choose: people.map(p => p.name) }); }
    const home = policies.find(p => p.kind === 'home'); if (home) push('insurance', { name: [home.name, home.company].filter(Boolean).join(', ') }); if (condos.length) push('condo', { name: condos[0].name });
  }
  if (kind === 'no_car') {
    const car = policies.find(p => p.kind === 'car'); push('roadside', { name: car ? [car.name, car.company].filter(Boolean).join(', ') : '' });
    for (const iso of days) {
      for (const b of carBookings) if (b.starts_at.slice(0, 10) <= iso && b.ends_at.slice(0, 10) >= iso) push('carBooking', { name: b.who, title: b.purpose || '' }, { date: iso });
      const seen = new Set(); for (const s of students) for (const i of studentDay(s, { slots, rides, events: studentEvents }, iso)) if ((i.takes || i.collects) && !seen.has(`${s.id}${i.time}`)) { seen.add(`${s.id}${i.time}`); push('ride', { child: s.name, time: i.time, title: i.type === 'school' ? '' : i.title }, { date: iso, choose: [...adults, ...helpers.map(h => h.name)] }); }
      timed(iso, e => Boolean(e.place));
    }
  }
  if (kind === 'other') for (const iso of days) timed(iso);
  if (out.length < 2) push('tell'); void today; return out;
}

export function normalizePlan(form = {}, students = []) {
  const kind = PLAN_KINDS.includes(form.kind) ? form.kind : '', from = form.from_on, until = form.until_on || form.from_on, student = students.find(s => s.id === form.student_id); if (!kind) return { error: 'planb.error.kind' };
  if (!ISO.test(from || '') || !ISO.test(until || '') || until < from || until > addDaysISO(from, PLAN_LIMITS.days - 1)) return { error: 'planb.error.dates' }; const who = clean(student?.name || form.who, PLAN_LIMITS.who); if (['child_ill', 'adult_ill'].includes(kind) && !who) return { error: 'planb.error.who' };
  return { value: { kind, who, student_id: student?.id || null, from_on: from, until_on: until, notes: clean(form.notes, PLAN_LIMITS.notes) } };
}
export const cleanSteps = (steps = []) => steps.map((s, i) => ({ id: s.id || `s${i + 1}`, text: clean(s.text, PLAN_LIMITS.text), who: clean(s.who, 60), on: ISO.test(s.on || '') ? s.on : '', phone: clean(s.phone, 40), done: Boolean(s.done) })).filter(s => s.text).slice(0, PLAN_LIMITS.steps);
export const planOpen = plan => (Array.isArray(plan.steps) ? plan.steps : []).filter(s => !s.done).length;
export const activePlans = (plans = [], today) => plans.filter(p => !p.closed_on && p.until_on >= today).sort((a, b) => a.from_on.localeCompare(b.from_on));
export const oldPlans = (plans = [], today) => plans.filter(p => p.closed_on || p.until_on < today).sort((a, b) => b.from_on.localeCompare(a.from_on));
// Per l'Agenda e la Home: il piano di oggi (o del primo giorno, se deve ancora cominciare).
export const planEvents = (plans = [], from, to, today) => activePlans(plans, today).map(p => ({ id: p.id, date: p.from_on > today ? p.from_on : today, kind: p.kind, who: p.who, count: planOpen(p) })).filter(e => e.date >= from && e.date <= to);
