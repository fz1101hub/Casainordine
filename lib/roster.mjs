// Turni di lavoro, il mese (scelta dell'utente del 28 dicembre 2026, giro 20; migrate_v122). Funzioni pure per
// app/ShiftsPage.jsx, per il calendario del telefono e per i figli con due case. Il turno di un giorno è in lib/shifts.mjs.
// - Una sigla (M, P, N…) è un turno scritto una volta per tutte: orario, pausa, colore. Un giorno la prende con un tocco.
// - Le ore sono quelle del turno meno la pausa, più o meno quelle segnate quel giorno. Il notturno e il festivo si contano a
//   minuti: una notte fra sabato e domenica è festiva solo dalla mezzanotte.
// - Le indennità sono una stima lorda con le cifre scritte dalla persona, non la busta paga.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { isHoliday } from './installments.mjs';
import { daysBetween, weekdayOf } from './school.mjs';
import { DAY_KINDS, shiftOn, slotMinutes, slotText, works } from './shifts.mjs';

export const ROSTER_LIMITS = Object.freeze({ code: 4, name: 40, types: 24, leaves: 200, swaps: 500, colleague: 40, note: 80, breakMinutes: 240, extraMinutes: 960, amount: 2000, rest: 660, streak: 7, tones: 8 });
export const LEAVE_KINDS = Object.freeze(['leave', 'permit']), LEAVE_UNITS = Object.freeze(['days', 'hours']);
// Le sigle con cui si comincia; nome e lettera sono nella lingua di chi le crea (roster.type.<chiave>, roster.code.<chiave>).
export const FIRST_TYPES = Object.freeze([['morning', '06:00-14:00', 'work', 0, 1], ['afternoon', '14:00-22:00', 'work', 0, 2], ['night', '22:00-06:00', 'work', 0, 3], ['day', '08:00-17:00', 'work', 60, 4], ['rest', '', 'rest', 0, 0], ['leave', '', 'leave', 0, 5], ['sick', '', 'sick', 0, 6]].map(([key, slot, kind, break_minutes, tone]) => Object.freeze({ key, slot, kind, break_minutes, tone })));
// Gli orari di un giro, uno per ogni sigla con cui si comincia: chi finisce il giorno dopo fa la notte, chi lavora più di otto
// ore e mezza la giornata, gli altri mattina o pomeriggio secondo l'inizio.
export function ownTimes(slots = []) {
  const out = {}; for (const slot of slots.filter(Boolean)) { const from = slot.slice(0, 5), to = slot.slice(6), key = to <= from ? 'night' : slotMinutes(slot) > 510 ? 'day' : from < '10:30' ? 'morning' : 'afternoon'; out[key] ||= slot; } return out;
}
// I giri più comuni. week: caselle di lunedì in lunedì.
const M = '06:00-14:00', P = '14:00-22:00', N = '22:00-06:00', D = '07:00-19:00', K = '19:00-07:00', five = s => [s, s, s, s, s, '', ''];
export const CYCLES = Object.freeze({ fifth: [M, P, N, '', ''], eight: [M, M, P, P, N, N, '', ''], threeWeeks: [...five(M), ...five(P), ...five(N)], twelve: [D, K, '', ''], twelveEight: [D, D, K, K, '', '', '', ''] });
export const cycleIsWeekly = key => key === 'threeWeeks';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)), clock = n => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
export const isFestive = iso => weekdayOf(iso) === 7 || isHoliday(iso);
export const monthEnd = month => `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`;
export const addMonth = (month, k) => { const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + k; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };

// Le sigle di una persona, nell'ordine dei colori; e quella di un giorno: per lettera, oppure per orario uguale.
export const typesOf = (types = [], shiftId) => types.filter(t => t.shift_id === shiftId).sort((a, b) => (a.tone || 99) - (b.tone || 99) || a.code.localeCompare(b.code));
export function typeFor(types = [], on) {
  if (!on) return null; if (on.code) return types.find(t => t.code === on.code) || null;
  return types.find(t => t.kind === on.kind && (on.from ? t.slot === `${on.from}-${on.to}` : true)) || null;
}
// Un giorno di una persona: turno, sigla, ore. null: non si sa.
export function dayInfo(shift, types = [], days = [], iso) {
  const on = shiftOn(shift, days, iso); if (!on) return null;
  const type = typeFor(typesOf(types, shift.id), on), extra = works(on) ? Number(on.change?.extra_minutes) || 0 : 0, start = on.from ? minutes(on.from) : 0, end = start + (on.from ? slotMinutes(`${on.from}-${on.to}`) : 0);
  const nf = minutes(String(shift.night_from || '22:00').slice(0, 5)), nt = minutes(String(shift.night_to || '06:00').slice(0, 5)), windows = nf > nt ? [[nf - 1440, nt], [nf, nt + 1440]] : [[nf, nt], [nf + 1440, nt + 1440]];
  const night = works(on) ? windows.reduce((sum, [a, b]) => sum + overlap(start, end, a, b), 0) : 0, festive = works(on) ? (isFestive(iso) ? overlap(start, end, 0, 1440) : 0) + (isFestive(addDaysISO(iso, 1)) ? overlap(start, end, 1440, 2880) : 0) : 0;
  return { date: iso, on, type, label: on.code || type?.code || on.from, tone: type ? Number(type.tone) || 0 : works(on) ? 7 : 0, extra, start, end, night, festive, isNight: night >= 180, minutes: works(on) ? Math.max(0, end - start - (Number(type?.break_minutes) || 0) + extra) : 0 };
}
// Il mese a settimane che cominciano di lunedì: caselle vuote prima e dopo.
export function rosterGrid(shift, types, days, month) {
  const first = `${month}-01`, cells = [...Array(weekdayOf(first) - 1).fill(null), ...Array.from({ length: daysInMonth(...month.split('-').map(Number)) }, (_, i) => { const date = addDaysISO(first, i); return { date, festive: isFestive(date), info: dayInfo(shift, types, days, date) }; })];
  while (cells.length % 7) cells.push(null); return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
// Il riassunto di un periodo. average: ore a settimana, senza contare i giorni di ferie e di malattia né quelli non scritti.
export function rosterSummary(shift, types = [], days = [], from, to) {
  const out = { shifts: 0, minutes: 0, nights: 0, night: 0, festives: 0, festive: 0, over: 0, under: 0, leave: 0, sick: 0, oncall: 0, known: 0, unknown: 0 };
  for (let day = from, n = 0; day <= to && n < 800; day = addDaysISO(day, 1), n++) {
    const d = dayInfo(shift, types, days, day); if (!d) { out.unknown++; continue; } out.known++;
    if (['leave', 'sick', 'oncall'].includes(d.on.kind)) out[d.on.kind]++;
    if (!works(d.on)) continue;
    out.shifts++; out.minutes += d.minutes; out.night += d.night; out.festive += d.festive; if (d.isNight) out.nights++; if (d.festive) out.festives++; if (d.extra > 0) out.over += d.extra; else out.under -= d.extra;
  }
  const useful = out.known - out.leave - out.sick, pay = (mins, cents) => Math.round(mins * (Number(cents) || 0) / 60), cents = { night: pay(out.night, shift.night_cents), festive: pay(out.festive, shift.holiday_cents), over: pay(out.over, shift.overtime_cents) };
  return { ...out, average: useful >= 7 ? Math.round(out.minutes * 7 / useful) : null, cents: { ...cents, total: cents.night + cents.festive + cents.over } };
}
// Riposo fra un turno e l'altro sotto le 11 ore, e sette giorni di lavoro di fila o più. Un promemoria: i contratti possono
// prevedere altro (decreto 66/2003, articoli 7, 9 e 17).
export function restWarnings(shift, days = [], from, to) {
  const out = []; let last = null, streak = 0;
  for (let day = addDaysISO(from, -ROSTER_LIMITS.streak), n = 0; day <= to && n < 420; day = addDaysISO(day, 1), n++) {
    const on = shiftOn(shift, days, day); if (!works(on)) { streak = 0; continue; }
    const base = daysBetween(from, day) * 1440, start = base + minutes(on.from), end = start + slotMinutes(`${on.from}-${on.to}`) + (Number(on.change?.extra_minutes) > 0 ? Number(on.change.extra_minutes) : 0); streak++;
    if (last !== null && day >= from && start - last < ROSTER_LIMITS.rest) out.push({ date: day, kind: 'rest', minutes: Math.max(0, start - last) });
    if (streak === ROSTER_LIMITS.streak && day >= from) out.push({ date: day, kind: 'streak', count: streak });
    last = end;
  }
  return out;
}

// Ferie e permessi di un anno: usati fino a oggi, già segnati più avanti, quanti ne restano. Un giorno di ferie che sarebbe
// stato comunque di riposo non si conta. I permessi sono le ore in meno segnate nei giorni di lavoro.
export function leaveUse(shift, types = [], days = [], leave, today) {
  const own = typesOf(types, shift.id), daily = usual => (usual ? Math.max(0, slotMinutes(usual) - (Number(own.find(t => t.slot === usual)?.break_minutes) || 0)) : Number(shift.week_minutes) ? Number(shift.week_minutes) / 5 : 480); let used = 0, planned = 0;
  for (const d of days) {
    if (d.shift_id !== shift.id || d.on_date.slice(0, 4) !== String(leave.year)) continue;
    let mins = 0; const on = shiftOn(shift, [d], d.on_date); if (!on) continue;
    if (leave.kind === 'leave') { if (on.kind !== 'leave') continue; const plain = shift.roster ? null : shiftOn(shift, [], d.on_date); if (plain && !plain.from) continue; mins = daily(plain?.from ? `${plain.from}-${plain.to}` : ''); if (leave.unit === 'days') mins = 60; }
    else { if (!works(on) || !(Number(d.extra_minutes) < 0)) continue; mins = leave.unit === 'days' ? 60 : -Number(d.extra_minutes); }
    if (d.on_date <= today) used += mins; else planned += mins;
  }
  const round = n => Math.round(n / 60 * 100) / 100, amount = Number(leave.amount); return { amount, used: round(used), planned: round(planned), left: Math.round((amount - round(used) - round(planned)) * 100) / 100 };
}
// I turni incollati da un messaggio o dal foglio dei turni: «M M P N R», «MMPNR», una sigla per giorno. «-» lascia il giorno com'è.
export function parseRoster(text, types = []) {
  const codes = types.map(t => t.code).sort((a, b) => b.length - a.length), find = token => codes.find(c => c === token) || codes.find(c => c.toLowerCase() === token.toLowerCase());
  const tokens = String(text ?? '').trim().split(/[\s,;|]+/).filter(Boolean).slice(0, 400), out = [], unknown = new Set();
  for (const token of tokens) {
    if (/^[-–—./]+$/.test(token)) { out.push(null); continue; }
    const whole = find(token); if (whole) { out.push(whole); continue; } if (/^\d+$/.test(token)) continue;
    // Sigle attaccate: la più lunga che va bene, una dopo l'altra.
    const parts = []; let rest = token; while (rest) { const code = codes.find(c => rest.startsWith(c)) || codes.find(c => rest.toLowerCase().startsWith(c.toLowerCase())); if (!code) break; parts.push(code); rest = rest.slice(code.length); }
    if (rest || !parts.length) { unknown.add(token); out.push(null); } else out.push(...parts);
  }
  return { codes: out, unknown: [...unknown] };
}
// Quello che si scrive in un giorno scegliendo una sigla.
export const typeDay = type => ({ slot: type.slot, kind: type.kind, code: type.code });

// Cambi turno con i colleghi. given_on: il giorno che il collega ha fatto al posto mio; taken_on: quello che ho fatto io per lui.
export function swapBalance(swaps = [], shiftId) {
  const out = new Map();
  for (const s of swaps) { if (s.shift_id !== shiftId || s.closed_on || Boolean(s.given_on) === Boolean(s.taken_on)) continue; const key = s.colleague.toLowerCase(), row = out.get(key) || { colleague: s.colleague, count: 0 }; row.count += s.given_on ? 1 : -1; out.set(key, row); }
  return [...out.values()].filter(r => r.count).sort((a, b) => a.colleague.localeCompare(b.colleague));
}

// Le ore in cui sono liberi tutti, fra le 8 e le 23: null se di qualcuno non si sa. Il viaggio e il sonno dopo la notte contano.
const DAY_FROM = 480, DAY_TO = 1380;
export function togetherOn(shifts = [], days = [], iso) {
  const people = new Map(); for (const s of shifts) people.set(s.who.toLowerCase(), [...(people.get(s.who.toLowerCase()) || []), s]);
  if (people.size < 2) return null; const busy = [];
  for (const mine of people.values()) {
    let known = false;
    for (const shift of mine) for (const [date, back] of [[iso, 0], [addDaysISO(iso, -1), 1440]]) {
      const on = shiftOn(shift, days, date); if (!on) continue; if (!back) known = true; if (!works(on) || (back && !on.overnight)) continue;
      const margin = Number(shift.margin_minutes) || 0, start = minutes(on.from) - back, end = minutes(on.to) + (on.overnight ? 1440 : 0) - back;
      busy.push([start - margin, Math.max(end + margin, back && shift.sleep_until ? minutes(String(shift.sleep_until).slice(0, 5)) : 0)]);
    }
    if (!known) return null;
  }
  const out = []; let at = DAY_FROM; for (const [a, b] of busy.sort((x, y) => x[0] - y[0])) { if (a > at) out.push([at, Math.min(a, DAY_TO)]); at = Math.max(at, b); if (at >= DAY_TO) break; } if (at < DAY_TO) out.push([at, DAY_TO]);
  return { whole: !busy.some(([a, b]) => overlap(a, b, DAY_FROM, DAY_TO)), windows: out.filter(([a, b]) => b - a >= 120).map(([a, b]) => ({ from: clock(a), to: clock(b), minutes: b - a })) };
}
export const nextTogether = (shifts, days, from, count = 28) => Array.from({ length: count }, (_, i) => addDaysISO(from, i)).flatMap(date => { const t = togetherOn(shifts, days, date); return t && (t.whole || t.windows.some(w => w.minutes >= 180)) ? [{ date, ...t }] : []; });

// Nel calendario del telefono: turni, reperibilità e ferie di chi l'ha chiesto. Uno per giorno.
export const rosterEvents = (shifts = [], types = [], days = [], from, to) => shifts.filter(s => s.in_calendar).flatMap(shift => { const out = []; for (let day = from, n = 0; day <= to && n < 500; day = addDaysISO(day, 1), n++) { const d = dayInfo(shift, types, days, day); if (d && ['work', 'oncall', 'leave'].includes(d.on.kind)) out.push({ id: `${shift.id}-${day}`, date: day, who: shift.who, kind: d.on.kind, code: d.on.code || d.type?.code || '', name: d.type?.name || '', from: d.on.from, to: d.on.to, overnight: d.on.overnight, note: d.on.change?.note || '' }); } return out; });

// ===== Controlli prima di salvare: { value } oppure { error } (chiave del testo) =====
const hours = (value, max) => { const text = String(value ?? '').trim().replace(',', '.'); if (!text) return 0; const n = Number(text); return Number.isFinite(n) && Math.abs(n) * 60 <= max ? Math.round(n * 60) : NaN; };
export function normalizeType(form = {}, others = []) {
  const L = ROSTER_LIMITS, code = clean(form.code, L.code + 1).replace(/\s/g, ''), kind = DAY_KINDS.includes(form.kind) ? form.kind : 'work', timed = kind === 'work' || kind === 'oncall', slot = timed ? slotText(form) : { value: '' }, rest = timed ? Number(form.break_minutes || 0) : 0, tone = Number(form.tone);
  if (!code || code.length > L.code || /[,;|]/.test(code) || /^[-–—./]+$/.test(code)) return { error: 'roster.error.code' };
  if (others.some(t => t.id !== form.id && t.code.toLowerCase() === code.toLowerCase())) return { error: 'roster.error.sameCode' };
  if (slot.error || (timed && !slot.value)) return { error: 'shifts.error.times' };
  if (!Number.isInteger(rest) || rest < 0 || rest > L.breakMinutes || (slot.value && rest >= slotMinutes(slot.value))) return { error: 'roster.error.break' };
  return { value: { code, name: clean(form.name, L.name), slot: slot.value, kind, break_minutes: rest, tone: Number.isInteger(tone) && tone >= 0 && tone < L.tones ? tone : 0 } };
}
export function normalizeLeave(form = {}, others = []) {
  const year = Number(form.year), amount = Number(String(form.amount ?? '').replace(',', '.')), kind = LEAVE_KINDS.includes(form.kind) ? form.kind : 'leave', unit = LEAVE_UNITS.includes(form.unit) ? form.unit : 'days';
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: 'roster.error.year' };
  if (String(form.amount ?? '').trim() === '' || !(amount >= 0 && amount <= ROSTER_LIMITS.amount)) return { error: 'roster.error.amount' };
  if (others.some(l => l.id !== form.id && Number(l.year) === year && l.kind === kind)) return { error: 'roster.error.sameLeave' };
  return { value: { year, kind, unit, amount: Math.round(amount * 100) / 100 } };
}
export function normalizeSwap(form = {}) {
  const colleague = clean(form.colleague, ROSTER_LIMITS.colleague), given_on = form.given_on || null, taken_on = form.taken_on || null;
  if (!colleague) return { error: 'roster.error.colleague' };
  if ((!given_on && !taken_on) || (given_on && !valid(given_on)) || (taken_on && !valid(taken_on))) return { error: 'roster.error.swapDay' };
  return { value: { colleague, given_on, taken_on, note: clean(form.note, ROSTER_LIMITS.note) } };
}
// Orario e paga: le parti in più del modulo di una persona (le altre sono in normalizeShift).
export function normalizePay(form = {}) {
  const cents = value => { const text = String(value ?? '').trim().replace(',', '.'); return !text ? null : Number.isFinite(Number(text)) ? Math.round(Number(text) * 100) : NaN; }, time = value => (/^([01]\d|2[0-3]):[0-5]\d/.test(value || '') ? String(value).slice(0, 5) : null);
  const week = hours(form.week_hours, 4800), rates = [form.night_rate, form.holiday_rate, form.overtime_rate].map(cents), night_from = time(form.night_from), night_to = time(form.night_to);
  if (Number.isNaN(week) || week < 0) return { error: 'roster.error.week' };
  if (rates.some(r => Number.isNaN(r) || (r !== null && (r < 0 || r > 100000)))) return { error: 'roster.error.rate' };
  if (!night_from || !night_to || night_from === night_to) return { error: 'roster.error.night' };
  return { value: { week_minutes: week || null, sleep_until: time(form.sleep_until), night_from, night_to, night_cents: rates[0], holiday_cents: rates[1], overtime_cents: rates[2], in_calendar: Boolean(form.in_calendar), roster: Boolean(form.roster) } };
}
// Le ore in più o in meno di un giorno, in minuti.
export function extraMinutes(form = {}) { const value = hours(form.extra, ROSTER_LIMITS.extraMinutes); return Number.isNaN(value) ? { error: 'roster.error.extra' } : { value: form.less ? -Math.abs(value) : Math.abs(value) }; }
