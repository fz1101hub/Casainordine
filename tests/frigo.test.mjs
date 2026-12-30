// Da appendere al frigo (scelta dell'utente del 29 dicembre 2026, giro 23): lib/fridge.mjs e i colori della carta (app/fridge.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FRIDGE_DEFAULT, FRIDGE_KEY, FRIDGE_SHEETS, choreSheet, fridgeAvailable, fridgeCells, fridgeChosen, fridgeData, fridgeFull, fridgeMonday, fridgePages, fridgeRange, homeworkSheet, meetingSheet, menuSheet, normalizeFridge, readFridge, saveFridge, shoppingSheet, weekSheet } from '../lib/fridge.mjs';
import { addDaysISO } from '../lib/dates.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';

// Mercoledì 13 gennaio 2027; la settimana comincia lunedì 11.
const TODAY = '2027-01-13', MONDAY = '2027-01-11', who = row => row.cells.map(c => (c ? c.who || '·' : '')).join('|');

test('le scelte: quelle di partenza, quelle strane, salvate su questo dispositivo', () => {
  assert.deepEqual(normalizeFridge('x'), { ...FRIDGE_DEFAULT, groups: ['family', 'kids', 'home'] }); assert.ok(!FRIDGE_DEFAULT.groups.includes('money'), 'i soldi si stampano solo se lo si chiede');
  assert.deepEqual(normalizeFridge({ sheets: ['menu', 'luna', 'week'], groups: ['money', 3], week: 'mai', paper: 'landscape', ink: 'light', title: `  Casa   ${'x'.repeat(60)}` }), { sheets: ['week', 'menu'], groups: ['money'], week: 'this', paper: 'landscape', pages: 'one', ink: 'light', title: `Casa ${'x'.repeat(35)}` });
  const data = {}, s = { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } }; assert.ok(saveFridge(s, { sheets: [], paper: 'landscape' })); assert.deepEqual([readFridge(s).sheets, readFridge(s).paper], [[], 'landscape']); data[FRIDGE_KEY] = '{rotto'; assert.equal(readFridge(s).sheets, null); assert.equal(saveFridge(null, {}), false); assert.equal(readFridge(null).week, 'this');
});
test('la settimana: questa o la prossima, senza ripetere quello che ha un foglietto suo', () => {
  assert.deepEqual([fridgeMonday(TODAY, 'this'), fridgeMonday(TODAY, 'next')], [MONDAY, '2027-01-18']); assert.deepEqual(fridgeRange(TODAY, MONDAY), { from: '2026-12-14', to: '2027-01-17' });
  const item = (kind, date, id = kind + date) => ({ id, kind, date }), items = [item('event', '2027-01-14'), item('bill', '2027-01-14'), item('chore', '2027-01-14'), item('meal', '2027-01-14'), item('school', '2027-01-15'), item('task', '2027-01-08'), item('health', '2027-01-07')], week = weekSheet(items, MONDAY, TODAY);
  assert.deepEqual(week.days.map(d => d.items.length), [0, 0, 0, 1, 1, 0, 0]); assert.deepEqual(week.late.map(i => i.kind), ['task']); assert.equal(weekSheet(items, MONDAY, TODAY, ['money']).days[3].items[0].kind, 'bill'); assert.equal(weekSheet(Array.from({ length: 15 }, (_, i) => item('event', '2027-01-14', `e${i}`)), MONDAY, TODAY).days[3].more, 3);
});
test('le faccende: a chi tocca ogni giorno, una persona dopo l\'altra', () => {
  const people = [{ name: 'Anna' }, { name: 'Luca' }, { name: 'Mia' }], list = choreSheet([{ id: 'p', title: 'Piatti', every_days: 1, next_on: '2027-01-13', people, turn: 1 }, { id: 'b', title: 'Bagno', every_days: 3, next_on: '2027-01-09', people: [], turn: 0 }, { id: 'z', title: 'Zerbino', every_days: 30, next_on: '2027-02-09', people, turn: 0 }], MONDAY, TODAY);
  assert.deepEqual(list.map(c => c.title), ['Bagno', 'Piatti']); assert.equal(who(list[1]), '||Luca|Mia|Anna|Luca|Mia'); assert.equal(who(list[0]), '||·|||·|', 'in ritardo: da oggi');
  assert.equal(who(choreSheet([{ id: 'p', title: 'Piatti', every_days: 2, next_on: '2027-01-13', people, turn: 0 }], '2027-01-18', TODAY)[0]), '|Anna||Luca||Mia|', 'la settimana dopo continua il giro');
});
test('il menu vuoto si stampa lo stesso; la spesa lascia righe da scrivere', () => {
  const menu = menuSheet([{ id: 1, on_date: '2027-01-12', slot: 'dinner', title: 'Minestra' }, { id: 2, on_date: '2027-01-12', slot: 'breakfast', title: 'Torta' }, { id: 3, on_date: '2027-01-20', slot: 'snack', title: 'Pane' }], MONDAY); assert.deepEqual(menu.slots, ['breakfast', 'lunch', 'dinner']); assert.deepEqual(menu.days[1].cells, [['Torta'], [], ['Minestra']]); assert.deepEqual([menuSheet([], MONDAY).slots, menuSheet([], MONDAY).empty], [['lunch', 'dinner'], true]);
  assert.deepEqual(shoppingSheet([{ checked: true }, { checked: false }]), { list: [{ checked: false }], more: 0, blank: 9 }); assert.equal(shoppingSheet(Array.from({ length: 50 }, () => ({ checked: false }))).more, 10);
});
test('tutto insieme: turni, lezioni, differenziata, figli; che cosa si propone', () => {
  const student = { id: 's', name: 'Luca', term_start: '2026-09-14', term_end: '2027-06-08', week_a_on: null }, sources = { students: [student], lessons: [{ id: 'l', student_id: 's', weekday: 1, starts_at: '08:00', ends_at: '09:00', subject: 'Storia', weeks: 'all' }], studentSlots: [{ id: 'x', student_id: 's', kind: 'school', weekday: 2, title: '', starts: '08:00', ends: '13:00', takes: 'Anna', collects: 'Nonna' }], studentRides: [], studentEvents: [], shifts: [{ id: 't', who: 'Anna', starts_on: '2026-09-07', ends_on: null, slots: ['09:00-17:00', '', '', '', '', '', ''] }], shiftDays: [{ shift_id: 't', on_date: '2027-01-12', slot: '', kind: 'leave' }], wasteRules: [{ id: 'w', kind: 'paper', weekdays: [4], every_weeks: 1, start_on: null }], wasteDays: [], custody: [], chores: [], meals: [] };
  const data = fridgeData(sources, { monday: MONDAY, today: TODAY, groups: ['family'] }); assert.deepEqual(data.shifts[0].cells.slice(0, 3).map(c => [c.kind, c.from]), [['work', '09:00'], ['leave', ''], ['rest', '']]); assert.equal(data.lessons[0].week.rows[0].cells[0][0].subject, 'Storia'); assert.deepEqual(data.waste.map(d => [d.date, d.rules.length]), [['2027-01-14', 1]]); assert.deepEqual(data.kids.rides[0].cells[1], { takes: { who: 'Anna', time: '08:00' }, collects: { who: 'Nonna', time: '13:00' } }); assert.equal(data.kids.rides[0].cells[0], null);
  const all = fridgeAvailable(data); assert.deepEqual(all, FRIDGE_SHEETS.filter(s => !['chores', 'homework', 'meeting', 'party', 'challenges', 'skills', 'pacts'].includes(s))); assert.ok(!fridgeAvailable(data, { shared: false }).includes('shopping')); assert.deepEqual(fridgeChosen(normalizeFridge(null), all, data), ['week', 'kids', 'shifts', 'lessons', 'waste', 'notes'], 'menu e spesa vuoti si scelgono a mano'); assert.deepEqual(fridgeChosen(normalizeFridge({ sheets: ['menu', 'chores'] }), all, data), ['menu']);
});
test('i fogli: uno, uno per ognuno, due se non ci sta', () => {
  const all = ['week', 'menu', 'kids', 'lessons', 'notes']; assert.deepEqual(fridgePages(all, 'one'), [all]); assert.deepEqual(fridgePages(all, 'each').length, 5); assert.deepEqual(fridgePages(all, 'one', l => (l.length > 3 ? false : undefined)), [['week', 'menu', 'notes'], ['kids', 'lessons']]); assert.deepEqual(fridgePages(all, 'one', l => l.length < 3), [['week', 'menu'], ['notes'], ['kids', 'lessons']], 'finché ogni foglio ci sta'); assert.deepEqual(fridgePages(['week'], 'one', () => false), [['week']]); assert.deepEqual([fridgePages(['week'], 'one', true), fridgePages([], 'one', false)], [[['week']], []]);
});
test('chi prende tutta la larghezza: le tabelle, e chi resterebbe da solo', () => {
  const cells = fridgeCells(['week', 'menu', 'chores', 'lessons', 'waste', 'notes'], { lessons: [{ student: { id: 'a' } }, { student: { id: 'b' } }] }); assert.deepEqual([...fridgeFull(cells, 'portrait')].sort(), ['chores', 'lessons-a', 'lessons-b', 'menu', 'week']);
  assert.deepEqual([...fridgeFull(cells, 'landscape')], ['week'], 'sdraiato: menu e faccende vicini, le due lezioni, differenziata e note'); assert.deepEqual([...fridgeFull(['menu', 'chores', 'waste'], 'landscape')], ['waste']);
});
test('testi in tutte le lingue; colori leggibili sulla carta (WCAG AA)', () => {
  for (const lang of LANGUAGES) for (const key of [...FRIDGE_SHEETS.map(s => `fridge.sheet.${s}`), ...['rest', 'leave', 'sick', 'oncall'].map(k => `fridge.shift.${k}`)]) assert.notEqual(translate(lang, key), key);
  const css = readFileSync(new URL('../app/fridge.css', import.meta.url), 'utf8'), value = name => css.match(new RegExp(`--f-${name}:(#[0-9a-f]{6})`))[1], lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const paper of ['paper', 'plain', 'yellow', 'green', 'rose', 'blue']) for (const ink of ['ink', 'soft', 'accent']) assert.ok((lum(value(paper)) + 0.05) / (lum(value(ink)) + 0.05) >= 4.5, `${ink} su ${paper}`);
  assert.match(css, /@page frigo\{size:A4 portrait/); assert.match(css, /@page frigo-lungo\{size:A4 landscape/);
});
test('i compiti e la riunione (giro 24)', () => {
  const kids = [{ id: 'l', name: 'Luca' }, { id: 'm', name: 'Mia' }], work = (id, student_id, due_on, done_on = null) => ({ id, student_id, due_on, subject: 'Storia', title: 'Pagina\n40', done_on }), sheet = homeworkSheet(kids, [work('a', 'm', addDaysISO(MONDAY, 4)), work('b', 'l', addDaysISO(MONDAY, 4)), work('c', 'l', addDaysISO(MONDAY, 9)), work('d', 'l', MONDAY, MONDAY), work('e', 'x', MONDAY)], MONDAY); assert.deepEqual(sheet.days.map(d => d.items.map(i => i.id)), [['b', 'a']]); assert.equal(sheet.days[0].items[0].title, 'Pagina 40'); assert.equal(sheet.several, true); assert.equal(homeworkSheet(kids, Array.from({ length: 40 }, (_, i) => work(`w${i}`, 'l', MONDAY)), MONDAY).more, 10);
  const settings = [{ weekday: 5, at_time: '20:30:00' }], points = [{ id: '1', kind: 'talk', body: 'Pasqua' }, { id: '2', kind: 'thanks', body: 'Grazie' }, { id: '3', kind: 'talk', body: 'Vecchio', meeting_id: 'm' }], meeting = meetingSheet({ settings, points }, MONDAY, TODAY); assert.equal(meeting.next.date, addDaysISO(MONDAY, 4)); assert.deepEqual(meeting.points.map(p => p.body), ['Pasqua']); assert.equal(meetingSheet({ settings }, addDaysISO(MONDAY, 7), TODAY).next.date, addDaysISO(MONDAY, 11)); assert.equal(meetingSheet({}, MONDAY, TODAY).next, null);
  const week = weekSheet([{ kind: 'school', sub: 'homework', date: MONDAY }, { kind: 'school', sub: 'test', date: MONDAY }], MONDAY, MONDAY, ['kids']); assert.equal(week.days[0].items.length, 1, 'i compiti hanno il loro foglietto');
});
