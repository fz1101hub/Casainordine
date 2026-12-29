// Il fascicolo dei figli con due case (scelta dell'utente del 28 dicembre 2026, giro 21): notti, cambi, spese, mantenimento e
// quaderno di un periodo, da stampare o salvare in PDF per l'avvocato o il mediatore. Funzioni pure per app/CustodyDossier.jsx.
// - Solo fatti: quello che è scritto nell'app, senza giudizi. Le note private restano fuori, a meno che la persona le chieda.
// - Le notti sono quelle del calendario con i cambi: accanto, quelle che sarebbero state senza i cambi fatti a mano.
// - Una voce scritta più di una settimana dopo il giorno a cui si riferisce lo dice: chi legge deve poterne tenere conto.
import { addDaysISO, daysInMonth } from './dates.mjs';
import { balance, costParts, countNights, monthGrid, nightOf, patternOf } from './custody.mjs';
import { costStage, sortLog, supportMonths } from './custody-deals.mjs';
import { daysBetween } from './school.mjs';

export const DOSSIER_PARTS = Object.freeze(['nights', 'requests', 'costs', 'support', 'log']);
export const DOSSIER_LIMITS = Object.freeze({ months: 60, late: 7 });
const ISO = /^\d{4}-\d{2}-\d{2}$/, valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const mine = (list = [], custody) => list.filter(x => x.custody_id === custody.id), written = row => String(row.created_at || '').slice(0, 10), monthsBetween = (from, to) => { const out = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7) && out.length < DOSSIER_LIMITS.months;) { out.push(m); const [y, n] = m.split('-').map(Number); m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; } return out; };
// Il periodo proposto: gli ultimi dodici mesi, o da quando comincia il calendario.
export const usualRange = (custody, today) => { const year = addDaysISO(`${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`, 0); return { from: custody.starts_on > year ? custody.starts_on : year, to: today }; };
export function normalizeRange(form = {}) { if (!valid(form.from) || !valid(form.to) || form.to < form.from) return { error: 'custody.error.date' }; if (monthsBetween(form.from, form.to).at(-1) < form.to.slice(0, 7)) return { error: 'custody.dossier.tooLong' }; return { value: { from: form.from, to: form.to } }; }

// found: le righe del calendario, come in app/Custody.jsx. private: anche le note che l'altro genitore non vede.
export function custodyDossier(custody, found = {}, { from, to, today, parts = DOSSIER_PARTS, private: secret = false }) {
  const has = key => parts.includes(key), inside = iso => iso >= from && iso <= to, days = mine(found.days, custody), end = to < today ? to : today, out = { from, to, pattern: patternOf(custody.nights) };
  if (has('nights')) {
    const months = monthsBetween(from, to).map(month => { const first = month === from.slice(0, 7) ? from : `${month}-01`, last = month === to.slice(0, 7) ? to : `${month}-${String(daysInMonth(...month.split('-').map(Number))).padStart(2, '0')}`; return { month, ...countNights(custody, days, first, last), usual: countNights(custody, [], first, last) }; }), sum = key => months.reduce((n, m) => n + m[key], 0), a = sum('a'), b = sum('b'), usualA = months.reduce((n, m) => n + m.usual.a, 0), usualB = months.reduce((n, m) => n + m.usual.b, 0);
    const changed = days.filter(d => inside(d.on_date)).flatMap(d => { const usual = nightOf(custody, [], d.on_date); return usual && usual.place !== d.place ? [{ date: d.on_date, from: usual.place, to: d.place, note: d.note || '' }] : []; }).sort((x, y) => x.date.localeCompare(y.date));
    // Un calendario di piccoli quadrati, mese per mese: dove hanno dormito ogni notte.
    out.nights = { months, a, b, usual: { a: usualA, b: usualB }, share: a + b ? Math.round(a * 1000 / (a + b)) / 10 : null, changed, grids: months.length <= 12 ? months.map(m => ({ month: m.month, weeks: monthGrid(custody, days, m.month).map(week => week.map(c => (c && inside(c.date) ? { day: Number(c.date.slice(8)), place: c.place, changed: Boolean(c.change && nightOf(custody, [], c.date)?.place !== c.place) } : c ? { day: Number(c.date.slice(8)), place: null } : null))) })) : [] };
  }
  if (has('requests')) { const rows = mine(found.requests, custody).filter(r => inside(r.from_on) || inside(written(r))).sort((x, y) => x.from_on.localeCompare(y.from_on)); out.requests = { rows: rows.map(r => ({ ...r, asked_on: written(r), wait: r.answered_on && written(r) ? Math.max(0, daysBetween(written(r), r.answered_on)) : null, unanswered: r.state === 'open' && r.to_on < today })), count: { yes: rows.filter(r => r.state === 'yes').length, no: rows.filter(r => r.state === 'no').length, open: rows.filter(r => r.state === 'open').length } }; }
  if (has('costs')) {
    const rows = mine(found.costs, custody).filter(c => inside(c.on_date)).sort((x, y) => x.on_date.localeCompare(y.on_date)).map(c => ({ ...c, part: costParts(c, custody), stage: costStage(c, custody, today), late: afterwards(c) })), done = rows.filter(c => !c.planned), total = done.reduce((sum, c) => ({ all: sum.all + Number(c.amount_cents), a: sum.a + c.part.a, b: sum.b + c.part.b, paidA: sum.paidA + (c.paid_by === 'a' ? Number(c.amount_cents) : 0), paidB: sum.paidB + (c.paid_by === 'b' ? Number(c.amount_cents) : 0) }), { all: 0, a: 0, b: 0, paidA: 0, paidB: 0 });
    out.costs = { done, planned: rows.filter(c => c.planned), total, balance: balance(done, custody) };
  }
  if (has('support')) {
    const list = mine(found.support, custody).sort((x, y) => x.starts_on.localeCompare(y.starts_on)), months = supportMonths(list, mine(found.payments, custody), end).filter(m => m.month >= from.slice(0, 7) && m.month <= to.slice(0, 7)).reverse().map(m => ({ ...m, payments: [...m.payments].sort((x, y) => x.paid_on.localeCompare(y.paid_on)), lateDays: m.date && m.payments.length && m.payments.at(-1).paid_on > m.date && !m.missing ? daysBetween(m.date, [...m.payments].map(p => p.paid_on).sort().at(-1)) : 0 }));
    out.support = { amounts: list.filter(s => s.starts_on <= to && (!s.ends_on || s.ends_on >= from)), months, due: months.reduce((n, m) => n + m.due, 0), paid: months.reduce((n, m) => n + m.paid, 0), missing: months.filter(m => m.state === 'late' || m.state === 'part').reduce((n, m) => n + m.missing, 0), late: months.filter(m => m.lateDays > 0).length };
  }
  if (has('log')) out.log = sortLog(found.log, custody).filter(l => inside(l.on_date) && (secret || l.shared)).reverse().map(l => ({ ...l, late: afterwards(l) }));
  return out;
}
// Scritta molto dopo: il giorno in cui è stata scritta, oppure ''.
function afterwards(row) { const on = written(row); return on && daysBetween(row.on_date, on) > DOSSIER_LIMITS.late ? on : ''; }
