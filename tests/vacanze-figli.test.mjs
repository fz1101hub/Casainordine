// Vacanze dei figli (scelta dell'utente del 29 dicembre 2026, giro 22): lib/breaks.mjs e lib/break-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { breakEvents, breaksOf, careOn, homeOn, leaveDays, leavesIn, normalizePlan, pendingBreaks, planBreak, schoolOn } from '../lib/breaks.mjs';
import { breakAlertCopy, processBreakAlerts } from '../lib/break-alerts.mjs';
import { LANGUAGES } from '../lib/i18n.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { translate } from '../lib/i18n.mjs';

// Gennaio 2027: il 4 è un lunedì. Luca e Mia, a scuola dal lunedì al venerdì; Anna e Bruno lavorano.
const LUCA = { id: 'luca', name: 'Luca', term_start: '2026-09-14', term_end: '2027-06-08' }, MIA = { id: 'mia', name: 'Mia', term_start: '2026-09-14', term_end: '2027-06-08' }, KIDS = [LUCA, MIA];
const closed = (student, from, until, title = 'Carnevale') => ({ id: `c-${student}-${from}`, student_id: student, kind: 'closed', title, on_date: from, until_on: until });
const both = (from, until, title) => KIDS.map(k => closed(k.id, from, until, title));
const office = (id, who, slot = '09:00-17:00', more = {}) => ({ id, who, starts_on: '2027-01-04', ends_on: null, slots: [slot, slot, slot, slot, slot, '', ''], margin_minutes: 30, roster: false, ...more });
const plan = more => ({ id: 'p', student_id: null, from_on: '2027-02-08', until_on: '2027-02-10', kind: 'person', who: 'Nonna Rosa', starts_at: null, ends_at: null, state: 'yes', cost_cents: null, notes: '', ...more });
const base = { students: KIDS, studentEvents: both('2027-02-08', '2027-02-12'), shifts: [office('a', 'Anna'), office('b', 'Bruno')] };
const carnival = more => { const sources = { ...base, ...more }, [brk] = breaksOf(KIDS, sources, '2027-02-01', '2027-02-28'); return planBreak(brk, sources, '2027-01-10'); };

test('quando la scuola è chiusa: chiusure, festivi, fine dell\'anno scolastico', () => {
  assert.equal(schoolOn(LUCA, base, '2027-02-13'), null, 'sabato');
  assert.deepEqual(schoolOn(LUCA, base, '2027-02-09'), { closed: true, why: 'event', title: 'Carnevale' });
  assert.equal(schoolOn(LUCA, {}, '2027-01-06').why, 'holiday'); assert.equal(schoolOn(LUCA, {}, '2027-01-07').closed, false);
  assert.equal(schoolOn(LUCA, {}, '2027-06-09').why, 'term'); assert.equal(schoolOn(LUCA, {}, '2027-09-10').guess, true); assert.equal(schoolOn(LUCA, {}, '2027-09-13').closed, false, 'dopo non si sa: niente');
  assert.equal(schoolOn(LUCA, { studentSlots: [{ student_id: 'luca', kind: 'school', weekday: 6 }] }, '2027-02-13').closed, false, 'chi va a scuola di sabato');
  const list = breaksOf(KIDS, base, '2027-01-01', '2027-09-30'); assert.deepEqual(list.map(b => [b.from, b.until, b.why, b.title, b.days.length]), [['2027-01-01', '2027-01-01', 'holiday', '', 1], ['2027-01-06', '2027-01-06', 'holiday', '', 1], ['2027-02-08', '2027-02-12', 'event', 'Carnevale', 5], ['2027-03-29', '2027-03-29', 'holiday', '', 1], ['2027-06-02', '2027-06-02', 'holiday', '', 1], ['2027-06-09', '2027-09-10', 'term', '', 68]]);
});
test('un fine settimana in mezzo non spezza la vacanza; chi va all\'università non conta', () => {
  const [brk, ...more] = breaksOf(KIDS, { studentEvents: both('2026-12-23', '2027-01-06', 'Natale') }, '2026-12-20', '2027-01-20'); assert.equal(more.length, 0); assert.deepEqual([brk.from, brk.until, brk.days.length], ['2026-12-23', '2027-01-06', 11]);
  assert.deepEqual(breaksOf([{ ...LUCA, level: 'university' }], base, '2027-02-01', '2027-02-28'), []);
  const [one] = breaksOf(KIDS, { studentEvents: [closed('mia', '2027-02-08', '2027-02-08')] }, '2027-02-01', '2027-02-28'); assert.deepEqual(one.days.map(d => d.students.map(s => s.id)), [['mia']]);
});
test('scoperti: quando in casa non c\'è nessuno di chi ha i turni', () => {
  const all = carnival(); assert.deepEqual(all.counts, { open: 5, asked: 0, plan: 0, home: 0, other: 0 }); assert.deepEqual(all.stretches.map(s => [s.from, s.until, s.days.length]), [['2027-02-08', '2027-02-12', 5]]);
  assert.deepEqual(all.days[0].kids[0].gaps, [{ from: '08:30', to: '17:00', whole: false }]);
  assert.equal(carnival({ shifts: [] }).counts.open, 5, 'senza turni non si sa: meglio dirlo');
  const leave = carnival({ shiftDays: ['2027-02-08', '2027-02-09'].map(on_date => ({ shift_id: 'a', on_date, slot: '', kind: 'leave' })) }); assert.equal(leave.counts.home, 2); assert.equal(leave.days[0].kids[0].who, 'Anna');
  const turns = carnival({ shifts: [office('a', 'Anna', '06:00-13:00', { margin_minutes: 0 }), office('b', 'Bruno', '14:00-22:00', { margin_minutes: 0 })] }); assert.equal(turns.counts.home, 5, 'si danno il cambio: un\'ora di buco non c\'è');
  assert.deepEqual(homeOn([office('a', 'Anna', '06:00-14:00', { margin_minutes: 0 }), office('b', 'Bruno', '12:00-20:00', { margin_minutes: 0 })], [], '2027-02-08').gaps, [[720, 840]], 'due ore senza nessuno');
  assert.deepEqual(homeOn([office('a', 'Anna', '22:00-06:00', { margin_minutes: 0, sleep_until: '13:00' })], [], '2027-02-09').gaps, [[480, 780]], 'dopo una notte si dorme');
});
test('i festivi: chi lavora dal lunedì al venerdì è a casa, chi fa i turni no', () => {
  const none = { breakPlans: [] }, on = (sources, iso = '2027-01-06') => careOn(LUCA, iso, { ...none, ...sources }).state;
  assert.equal(on({ shifts: [office('a', 'Anna')] }), 'home'); assert.equal(on({}), 'home', 'senza turni, in un festivo si è a casa'); assert.equal(on({}, '2027-01-07'), 'open');
  assert.equal(on({ shifts: [office('a', 'Anna', '06:00-14:00', { slots: Array(7).fill('06:00-14:00') })] }), 'open'); assert.equal(on({ shifts: [office('a', 'Anna')], shiftDays: [{ shift_id: 'a', on_date: '2027-01-06', slot: '09:00-17:00', kind: 'work' }] }), 'open', 'scritto apposta');
  assert.deepEqual(leaveDays(office('a', 'Anna'), [], ['2027-01-06', '2027-01-07']).map(d => d.on_date), ['2027-01-07']);
});
test('chi ci pensa: sì, chiesto, no, a certe ore, per un figlio solo', () => {
  assert.deepEqual(carnival({ breakPlans: [plan()] }).counts, { open: 2, asked: 0, plan: 3, home: 0, other: 0 });
  const asked = carnival({ breakPlans: [plan({ state: 'asked' })] }); assert.deepEqual(asked.stretches.map(s => [s.state, s.from, s.until]), [['asked', '2027-02-08', '2027-02-10'], ['open', '2027-02-11', '2027-02-12']]);
  assert.equal(carnival({ breakPlans: [plan({ state: 'no' })] }).counts.open, 5);
  assert.equal(carnival({ breakPlans: [plan({ student_id: 'luca' })] }).counts.open, 5, 'Mia resta senza'); assert.equal(careOn(LUCA, '2027-02-08', { ...base, breakPlans: [plan({ student_id: 'luca' })] }).state, 'plan');
  assert.equal(carnival({ breakPlans: [plan({ starts_at: '08:30', ends_at: '10:00' })] }).counts.open, 5, 'un\'ora e mezza non basta'); assert.equal(carnival({ breakPlans: [plan({ starts_at: '08:30:00', ends_at: '14:00:00' })] }).counts.plan, 3);
  assert.equal(carnival({ covers: [{ id: 'k', on_date: '2027-02-12', starts_at: '08:00', ends_at: '17:00', who: 'Sara', state: 'yes', children: 'Luca e Mia' }] }).counts.plan, 1, 'la babysitter dei turni vale anche qui');
  const paid = carnival({ breakPlans: [plan({ cost_cents: 12000 }), plan({ id: 'q', who: 'Centro estivo', state: 'asked', cost_cents: 5000, from_on: '2027-02-11', until_on: '2027-02-12' }), plan({ id: 'z', state: 'no', cost_cents: 9900 })] }); assert.equal(paid.cents, 17000); assert.equal(paid.plans.length, 3);
});
test('due case: i giorni con l\'altro genitore sono a posto', () => {
  const custody = [{ id: 'k', children: 'Luca, Mia', home_a: 'Da Anna', home_b: 'Da Bruno', here: 'a', starts_on: '2027-02-01', ends_on: null, nights: [...'aaaaaaabbbbbbb'], periods: [] }], all = carnival({ custody, shifts: [office('a', 'Anna')] });
  assert.deepEqual(all.counts, { open: 0, asked: 0, plan: 0, home: 0, other: 5 }); assert.deepEqual(all.homes, [{ name: 'Da Bruno', days: 5 }]);
  const moved = carnival({ custody, custodyDays: [{ custody_id: 'k', on_date: '2027-02-12', place: 'a' }], shifts: [office('a', 'Anna')] }); assert.equal(moved.counts.open, 1); assert.deepEqual(moved.homes, [{ name: 'Da Anna', days: 1 }, { name: 'Da Bruno', days: 4 }]);
  // I turni dell'altro genitore ci sono, ma quando è libero sta a casa sua.
  const known = [{ ...custody[0], parent_a: 'Anna', parent_b: 'bruno ' }], free = { ...office('b', 'Bruno'), slots: Array(7).fill('') }, moves = [{ custody_id: 'k', on_date: '2027-02-12', place: 'a' }]; assert.equal(carnival({ custody: known, custodyDays: moves, shifts: [office('a', 'Anna'), free] }).counts.open, 1); assert.equal(carnival({ custody, custodyDays: moves, shifts: [office('a', 'Anna'), free] }).counts.home, 1);
});
test('le ferie da prendere: solo i giorni in cui si lavorerebbe', () => {
  const days = ['2027-02-12', '2027-02-13', '2027-02-15']; assert.deepEqual(leaveDays(office('a', 'Anna'), [], days).map(d => d.on_date), ['2027-02-12', '2027-02-15']); assert.deepEqual(leaveDays(office('a', 'Anna'), [], days)[0], { shift_id: 'a', on_date: '2027-02-12', slot: '', kind: 'leave', code: '', note: '' });
  assert.equal(leavesIn({ id: 'a' }, [{ shift_id: 'a', kind: 'leave', on_date: '2027-02-09' }, { shift_id: 'b', kind: 'leave', on_date: '2027-02-09' }], { from: '2027-02-08', until: '2027-02-12' }), 1);
});
test('i giorni passati non contano più', () => { const [brk] = breaksOf(KIDS, base, '2027-02-01', '2027-02-28'), all = planBreak(brk, base, '2027-02-11'); assert.equal(all.counts.open, 2); assert.equal(all.stretches[0].from, '2027-02-11'); });
test('Agenda: chi sta con loro e i giorni scoperti, in tutte le lingue', () => {
  const sources = { ...base, breakPlans: [plan({ student_id: 'luca' }), plan({ id: 'q', state: 'asked', from_on: '2027-02-11', until_on: '2027-02-11' })] }, events = breakEvents(sources, '2027-02-01', '2027-02-28', '2027-01-10');
  assert.deepEqual(events.map(e => [e.sub, e.date, e.who, e.name]), [['open', '2027-02-08', '', ''], ['plan', '2027-02-08', 'Nonna Rosa', 'Luca'], ['asked', '2027-02-11', 'Nonna Rosa', ''], ['open', '2027-02-12', '', '']]);
  const items = agendaItems(sources, { from: '2027-02-01', to: '2027-02-28', today: '2027-01-10' }).filter(i => i.kind === 'break'); assert.equal(items.length, 4); for (const lang of LANGUAGES) for (const item of items) { const text = agendaTitle(item, (key, params) => translate(lang, key, params)); assert.ok(text && !text.includes('{') && !text.startsWith('agenda.'), text); }
});
test('avviso: due settimane prima e tre giorni prima, una volta sola', async () => {
  assert.equal(pendingBreaks(base, '2027-01-24'), null); assert.deepEqual(pendingBreaks(base, '2027-01-25'), { from: '2027-02-08', until: '2027-02-12', count: 5, title: 'Carnevale', days: 14, event_date: '2027-01-25' });
  assert.equal(pendingBreaks(base, '2027-02-01').event_date, '2027-01-25', 'un giro saltato si recupera'); assert.equal(pendingBreaks(base, '2027-02-05').event_date, '2027-02-05'); assert.equal(pendingBreaks({ ...base, breakPlans: [plan({ until_on: '2027-02-12' })] }, '2027-01-25'), null);
  for (const lang of LANGUAGES) for (const count of [1, 5]) { const { title, body } = breakAlertCopy({ title: 'Carnevale', from: '2027-02-08', until: count > 1 ? '2027-02-12' : '2027-02-08', count, days: 14 }, lang); assert.ok(title && body && !/[{}]|server\./.test(title + body), title + body); }
  assert.equal(pendingBreaks({ ...base, shifts: [] }, '2027-01-25'), null, 'chi non ha scritto niente non riceve avvisi');
  assert.throws(() => breakAlertCopy({ count: 0 }), TypeError);
  const counts = { errors: [] }, admin = { from: () => { const q = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : key === 'range' ? async () => ({ data: null, error: { code: '42P01', message: 'x' } }) : () => q) }); return q; } }; await processBreakAlerts(admin, '2027-01-25', counts); assert.deepEqual(counts.errors, [], 'senza la tabella si va avanti');
});
test('prima di salvare', () => {
  const good = { who: ' Nonna  Rosa ', from_on: '2027-02-08', until_on: '', kind: 'person', state: 'asked', cost: '12,50', student_id: 'luca' }; assert.deepEqual(normalizePlan(good, KIDS).value, { student_id: 'luca', from_on: '2027-02-08', until_on: '2027-02-08', kind: 'person', who: 'Nonna Rosa', starts_at: null, ends_at: null, state: 'asked', cost_cents: 1250, notes: '' });
  for (const [bad, key] of [[{ who: ' ' }, 'who'], [{ from_on: '' }, 'dates'], [{ until_on: '2027-02-01' }, 'dates'], [{ until_on: '2027-12-01' }, 'dates'], [{ starts_at: '08:00' }, 'times'], [{ starts_at: '10:00', ends_at: '08:00' }, 'times'], [{ cost: '-1' }, 'cost']]) assert.equal(normalizePlan({ ...good, ...bad }, KIDS).error, `breaks.error.${key}`);
  assert.equal(normalizePlan({ ...good, student_id: 'altro' }, KIDS).value.student_id, null);
});
