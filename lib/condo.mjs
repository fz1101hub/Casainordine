// Condominio (migrate_v86_condominio.sql): amministratore, millesimi, assemblee, verbali, decisioni e lavori
// approvati. Funzioni pure: le usano la sezione (app/Condo.jsx), l'Agenda, il calendario del telefono, il
// riepilogo e l'avviso delle assemblee (lib/condo-alerts.mjs).
import { addDaysISO, daysInMonth } from './dates.mjs';

export const MEETING_KINDS = Object.freeze(['ordinary', 'extraordinary']);
export const ATTENDANCE = Object.freeze(['undecided', 'going', 'proxy', 'absent']);
export const DECISION_KINDS = Object.freeze(['decision', 'work']);
export const VOTES = Object.freeze(['favor', 'against', 'abstained', 'absent']);
export const DECISION_STATUS = Object.freeze(['approved', 'in_progress', 'done', 'cancelled']);
export const MEETING_REMIND = Object.freeze([0, 1, 3, 7, 14]);
export const CONDO_LIMITS = Object.freeze({ condos: 10, meetings: 300, decisions: 500, shares: 12, name: 120, address: 200, phone: 40, email: 160, hours: 200, notes: 1000, place: 200, agenda: 3000, proxy: 80, minutes: 8000,
  title: 160, contractor: 120, decisionNotes: 1500, shareName: 40, maxTotal: 1000000, maxCents: 100000000000, contestDays: 30, rates: 120, soonDays: 60 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = value => typeof value === 'string' && ISO.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const line = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const block = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const number = value => (value === '' || value === null || value === undefined ? null : Number(String(value).replace(',', '.')));
const time = value => (/^([01]\d|2[0-3]):[0-5]\d/.test(value || '') ? String(value).slice(0, 5) : null);
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const cents = value => { const n = number(value); return n === null ? null : Number.isFinite(n) ? Math.round(n * 100) : NaN; };

export function normalizeCondo(input = {}) {
  const name = line(input.name, CONDO_LIMITS.name);
  if (name.length < 2) return { error: 'condo.error.name' };
  for (const key of ['admin_email', 'admin_pec']) if (line(input[key], 200) && !EMAIL.test(line(input[key], 200))) return { error: 'condo.error.email' };
  const code = line(input.tax_code, 20).replace(/\s/g, '').toUpperCase();
  if (code && !/^(\d{11}|[A-Z0-9]{16})$/.test(code)) return { error: 'condo.error.taxCode' };
  const shares = [], names = new Set();
  for (const row of input.shares || []) {
    const label = line(row?.name, CONDO_LIMITS.shareName), value = number(row?.value), total = number(row?.total === '' || row?.total === undefined ? 1000 : row.total);
    if (!label && value === null) continue;
    if (!label || names.has(label.toLowerCase())) return { error: 'condo.error.shareName' };
    if (!(value > 0) || !(total > 0) || value > total || total > CONDO_LIMITS.maxTotal) return { error: 'condo.error.shareValue' };
    names.add(label.toLowerCase());
    shares.push({ name: label, value: Math.round(value * 1000) / 1000, total: Math.round(total * 1000) / 1000 });
  }
  if (shares.length > CONDO_LIMITS.shares) return { error: 'condo.error.shareLimit' };
  return { value: { name, address: line(input.address, CONDO_LIMITS.address), tax_code: code, admin_name: line(input.admin_name, CONDO_LIMITS.name), admin_phone: line(input.admin_phone, CONDO_LIMITS.phone),
    admin_email: line(input.admin_email, CONDO_LIMITS.email), admin_pec: line(input.admin_pec, CONDO_LIMITS.email), admin_hours: line(input.admin_hours, CONDO_LIMITS.hours), shares, notes: block(input.notes, CONDO_LIMITS.notes) } };
}

export function normalizeMeeting(input = {}) {
  if (!validDate(input.first_on)) return { error: 'condo.error.meetingDate' };
  const second = input.second_on || null;
  if (second && (!validDate(second) || second <= input.first_on)) return { error: 'condo.error.secondDate' };
  const received = input.minutes_on || null;
  if (received && !validDate(received)) return { error: 'condo.error.minutesDate' };
  const remind = input.remind_days === '' || input.remind_days === null || input.remind_days === undefined ? null : Number(input.remind_days);
  const attendance = ATTENDANCE.includes(input.attendance) ? input.attendance : 'undecided';
  return { value: { kind: MEETING_KINDS.includes(input.kind) ? input.kind : 'ordinary', first_on: input.first_on, first_time: time(input.first_time), second_on: second, second_time: second ? time(input.second_time) : null,
    place: line(input.place, CONDO_LIMITS.place), agenda: block(input.agenda, CONDO_LIMITS.agenda), attendance, proxy_to: attendance === 'proxy' ? line(input.proxy_to, CONDO_LIMITS.proxy) : '',
    remind_days: remind !== null && Number.isInteger(remind) && remind >= 0 && remind <= 30 ? remind : null, minutes: block(input.minutes, CONDO_LIMITS.minutes), minutes_on: received, document_id: input.document_id || null } };
}

// La propria parte di una spesa con una tabella dei millesimi.
export function shareOf(totalCents, share) {
  if (!Number.isFinite(Number(totalCents)) || !share || !(Number(share.total) > 0)) return null;
  return Math.round(Number(totalCents) * Number(share.value) / Number(share.total));
}

export function normalizeDecision(input = {}, condo = {}) {
  const title = line(input.title, CONDO_LIMITS.title);
  if (title.length < 2) return { error: 'condo.error.title' };
  if (!validDate(input.decided_on)) return { error: 'condo.error.decidedOn' };
  const total = cents(input.total), own = cents(input.share);
  if (total !== null && !(total > 0 && total <= CONDO_LIMITS.maxCents)) return { error: 'condo.error.amount' };
  if (own !== null && !(own >= 0 && own <= 1000000000)) return { error: 'condo.error.amount' };
  const table = (condo.shares || []).find(s => s.name === input.share_table) || null;
  if (total !== null && own !== null && own > total) return { error: 'condo.error.shareOver' };
  const starts = input.starts_on || null, ends = input.ends_on || null;
  if ((starts && !validDate(starts)) || (ends && !validDate(ends)) || (starts && ends && ends < starts)) return { error: 'condo.error.workDates' };
  const kind = DECISION_KINDS.includes(input.kind) ? input.kind : 'decision', work = kind === 'work';
  return { value: { kind, title, meeting_id: input.meeting_id || null, decided_on: input.decided_on, vote: VOTES.includes(input.vote) ? input.vote : null,
    status: DECISION_STATUS.includes(input.status) ? input.status : 'approved', total_cents: total, share_table: table ? table.name : '',
    // Senza un importo scritto a mano, la parte si calcola dai millesimi.
    share_cents: own !== null ? own : table && total !== null ? shareOf(total, table) : null,
    starts_on: work ? starts : null, ends_on: work ? ends : null, contractor: work ? line(input.contractor, CONDO_LIMITS.contractor) : '', notes: block(input.notes, CONDO_LIMITS.decisionNotes) } };
}

// Il giorno in cui di solito l'assemblea si tiene davvero: la seconda convocazione, se c'è.
export const meetingDay = m => m.second_on || m.first_on;
export const meetingTime = m => String((m.second_on ? m.second_time : m.first_time) || '').slice(0, 5);

// Termine per impugnare (art. 1137 c.c.): 30 giorni dalla delibera per chi ha votato contro o si è astenuto,
// dal giorno in cui arriva il verbale per chi era assente. { on } | { waiting: true } | null.
export function contestDeadline(decision, meeting = null) {
  if (['against', 'abstained'].includes(decision?.vote)) return { on: addDaysISO(decision.decided_on, CONDO_LIMITS.contestDays) };
  if (decision?.vote === 'absent') return meeting?.minutes_on ? { on: addDaysISO(meeting.minutes_on, CONDO_LIMITS.contestDays) } : { waiting: true };
  return null;
}

// Rate uguali della propria parte (l'ultima prende i centesimi che avanzano), ogni N mesi nello stesso
// giorno, o nell'ultimo del mese se è più corto.
export function splitRates(totalCents, count, firstOn, everyMonths = 1) {
  const n = Number(count), step = Number(everyMonths), total = Number(totalCents);
  if (!Number.isInteger(n) || n < 1 || n > CONDO_LIMITS.rates || !Number.isInteger(step) || step < 1 || step > 12 || !validDate(firstOn) || !(total >= n)) return [];
  const [year, month, day] = firstOn.split('-').map(Number), base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => {
    const index = month - 1 + i * step, y = year + Math.floor(index / 12), m = (index % 12) + 1;
    return { number: i + 1, due_on: `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, daysInMonth(y, m))).padStart(2, '0')}`, amount_cents: i === n - 1 ? total - base * (n - 1) : base };
  });
}

// Voci con una data tra from e to: assemblee (le due convocazioni), inizio e fine dei lavori, termine per
// impugnare. Le decisioni annullate no.
export function condoEvents({ condos = [], meetings = [], decisions = [] } = {}, from, to) {
  const names = new Map(condos.map(c => [c.id, c.name])), byMeeting = new Map(meetings.map(m => [m.id, m])), out = [];
  const add = (sub, id, date, extra) => { if (date && date >= from && date <= to) out.push({ sub, id, date, ...extra }); };
  for (const m of meetings) {
    const base = { condo: names.get(m.condo_id) || '', place: m.place || '', meeting: m };
    if (m.second_on) {
      add('first', `${m.id}-1`, m.first_on, { ...base, time: String(m.first_time || '').slice(0, 5) });
      add('second', m.id, m.second_on, { ...base, time: String(m.second_time || '').slice(0, 5) });
    } else add('meeting', m.id, m.first_on, { ...base, time: String(m.first_time || '').slice(0, 5) });
  }
  for (const d of decisions) {
    if (d.status === 'cancelled') continue;
    const base = { condo: names.get(d.condo_id) || '', title: d.title, decision: d };
    if (d.kind === 'work' && d.status !== 'done') { add('start', `${d.id}-start`, d.starts_on, base); add('end', `${d.id}-end`, d.ends_on, base); }
    const limit = contestDeadline(d, byMeeting.get(d.meeting_id));
    if (limit?.on) add('contest', `${d.id}-contest`, limit.on, base);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99').localeCompare(String(b.time || '99')) || a.id.localeCompare(b.id));
}
