// Chi sta con i figli quando chi li ha è al lavoro (lib/covers.mjs), chi manca a tavola e le faccende (lib/family-day.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { coverEvents, coverFor, coverHours, coverMinutes, hoursToLog, isCovered, isOver, kidsAway, needFor, nextCovers, nobodyHome, normalizeCover } from '../lib/covers.mjs';
import { cannot, choreHint, sameFirst, tableOn } from '../lib/family-day.mjs';
import { alsoHome, clashEvents, clashesBetween, planMonth } from '../lib/family-shifts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { translate } from '../lib/i18n.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

// Lunedì 7 giugno 2027. Anna fa mattina, pomeriggio, notte, smonto, riposo; Marco lavora in ufficio.
const anna = { id: 'x', who: 'Anna', starts_on: '2027-06-07', ends_on: null, slots: ['06:00-14:00', '14:00-22:00', '22:00-06:00', '', ''], margin_minutes: 30 }, marco = { id: 'y', who: 'Marco', starts_on: '2027-06-07', ends_on: null, slots: ['09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', '', ''], margin_minutes: 30 };
const plan = { id: 'c', children: 'Luca e Sara', home_a: 'Mamma', home_b: 'Papà', here: 'a', parent_a: 'Anna', parent_b: 'Giorgio', starts_on: '2027-06-07', ends_on: null, nights: [...'aaaaaaabbbbbbb'], swap_time: null, swap_school: false };
const cover = (id, on_date, starts_at, ends_at, more = {}) => ({ id, on_date, starts_at, ends_at, who: 'Marta', worker_id: 'w', logged: false, children: 'Luca', state: 'yes', notes: '', ...more });

test('quando serve qualcuno: la notte con il viaggio, la sera dalle quattro, la mattina fino alle otto', () => {
  assert.deepEqual(needFor({ kind: 'night', date: '2027-06-09', from: '22:00', to: '06:00' }), { on_date: '2027-06-09', starts_at: '21:30', ends_at: '06:30' });
  assert.deepEqual(needFor({ kind: 'evening', date: '2027-06-08', from: '14:00', to: '22:00' }), { on_date: '2027-06-08', starts_at: '16:00', ends_at: '22:30' });
  assert.deepEqual(needFor({ kind: 'early', date: '2027-06-08', from: '06:00', to: '14:00' }, 15), { on_date: '2027-06-09', starts_at: '05:45', ends_at: '08:00' });
});
test('una notte è coperta solo con un sì e per almeno metà del tempo', () => {
  const night = { kind: 'night', date: '2027-06-09', from: '22:00', to: '06:00' }; assert.equal(isCovered([cover('1', '2027-06-09', '21:30:00', '07:00:00')], night), true); assert.equal(isCovered([cover('1', '2027-06-09', '20:00', '23:00')], night), false, 'solo la sera non basta'); assert.equal(isCovered([cover('1', '2027-06-10', '00:30', '06:30')], night), true, 'cominciata dopo mezzanotte');
  assert.equal(isCovered([cover('1', '2027-06-09', '21:30', '07:00', { state: 'asked' })], night), false); assert.equal(coverFor([cover('1', '2027-06-09', '21:30', '07:00', { state: 'asked' })], needFor(night)).asked.id, '1'); assert.equal(isCovered([cover('1', '2027-06-09', '21:30', '07:00', { state: 'no' })], night), false); assert.equal(isCovered([cover('1', '2027-06-09', '10:00', '20:00')], { ...night, kind: 'swap' }), false);
});
test('durata, ore al quarto d\'ora, quando è finita, che cosa resta da segnare', () => {
  assert.equal(coverMinutes({ starts_at: '21:30', ends_at: '06:30' }), 540); assert.equal(coverHours({ starts_at: '20:00', ends_at: '23:20' }), 3.25); assert.equal(isOver(cover('1', '2027-06-08', '21:00', '06:00'), '2027-06-09'), false, 'finisce stamattina'); assert.equal(isOver(cover('1', '2027-06-08', '18:00', '22:00'), '2027-06-09'), true);
  const list = [cover('a', '2027-06-01', '18:00', '22:00'), cover('b', '2027-06-02', '18:00', '22:00', { logged: true }), cover('c', '2027-06-03', '18:00', '22:00', { worker_id: null }), cover('d', '2027-06-04', '18:00', '22:00', { state: 'asked' }), cover('e', '2027-04-04', '18:00', '22:00'), cover('f', '2027-06-20', '18:00', '22:00')];
  assert.deepEqual(hoursToLog(list, '2027-06-09').map(c => c.id), ['a']); assert.deepEqual(nextCovers(list, '2027-06-09').map(c => c.id), ['f']); assert.deepEqual(coverEvents(list, '2027-06-01', '2027-06-30').map(e => [e.id, e.sub, e.until]), [['a', 'yes', '22:00'], ['b', 'yes', '22:00'], ['c', 'yes', '22:00'], ['d', 'asked', '22:00'], ['f', 'yes', '22:00']]);
});
test('le notti coperte spariscono dagli avvisi e dal mese da sistemare', () => {
  const sources = { custody: [plan], shifts: [anna] }, covers = [cover('1', '2027-06-09', '21:30', '06:30')]; assert.deepEqual(clashEvents(sources, '2027-06-07', '2027-06-13').map(e => e.date), ['2027-06-09']); assert.deepEqual(clashEvents({ ...sources, covers }, '2027-06-07', '2027-06-13'), []);
  assert.deepEqual(clashEvents({ custody: [{ ...plan, home_id: 'h' }], shifts: [{ ...anna, home_id: 'h' }], covers: [{ ...covers[0], home_id: 'z' }] }, '2027-06-07', '2027-06-13').length, 1, 'quella di un\'altra casa non conta');
  assert.equal(planMonth(plan, [], [anna], [], '2027-06-07', '2027-06-13', '2027-06-07').pairs.length, 1); assert.equal(planMonth(plan, [], [anna], [], '2027-06-07', '2027-06-13', '2027-06-07', covers).pairs.length, 0);
  const [, night] = clashesBetween(plan, [], [anna, marco], [], '2027-06-08', '2027-06-09'); assert.equal(night.margin, 30); assert.deepEqual(alsoHome(plan, [anna, marco], [], night), ['Marco'], 'chi vive con lei e quella notte è libero');
});
test('quando a casa non c\'è nessuno di voi: fuori dalla scuola, viaggio compreso', () => {
  const far = { ...marco, slots: ['14:00-22:00', '14:00-22:00', '22:00-06:00', '', '', '', ''] }, list = nobodyHome([anna, far], [], '2027-06-07', { count: 7 }).map(w => [w.on_date.slice(8), w.starts_at, w.ends_at]);
  assert.deepEqual(list, [['08', '16:30', '22:30'], ['09', '21:30', '06:30']], 'martedì dalle 16:30, quando escono da scuola; mercoledì notte'); assert.deepEqual(nobodyHome([anna], [], '2027-06-07'), [], 'una persona sola: degli altri non si sa');
  assert.deepEqual(nobodyHome([anna, far], [], '2027-06-07', { count: 2, school: [480, 780] }).map(w => w.starts_at), ['13:30', '13:30'], 'escono all\'una'); assert.deepEqual(nobodyHome([anna, { ...far, roster: true }], [], '2027-06-07'), [], 'turni non scritti: non si sa');
  assert.equal(kidsAway([plan], [], [{ name: 'Luca' }], '2027-06-15'), true); assert.equal(kidsAway([plan], [], [{ name: 'Luca' }], '2027-06-08'), false); assert.equal(kidsAway([plan], [], [{ name: 'Luca' }, { name: 'Tea' }], '2027-06-15'), false, 'Tea è sempre qui'); assert.equal(kidsAway([], [], [], '2027-06-15'), false);
});
test('controlli prima di salvare', () => {
  assert.deepEqual(normalizeCover({ worker_id: 'w', who: 'altro', on_date: '2027-06-09', starts_at: '21:30:00', ends_at: '06:30', children: ' Luca ', state: 'boh' }, [{ id: 'w', name: 'Marta' }]).value, { on_date: '2027-06-09', starts_at: '21:30', ends_at: '06:30', who: 'Marta', worker_id: 'w', children: 'Luca', state: 'asked', notes: '' });
  for (const [form, error] of [[{ who: ' ' }, 'who'], [{ who: 'Pia', on_date: '2027-02-30' }, 'date'], [{ who: 'Pia', on_date: '2027-06-09', starts_at: '21:00', ends_at: '21:00' }, 'times'], [{ who: 'Pia', on_date: '2027-06-09', starts_at: '21:00', ends_at: '' }, 'times']]) assert.equal(normalizeCover(form).error, `covers.error.${error}`);
});
test('a tavola: chi manca a pranzo e a cena, e dove sono i figli', () => {
  const s = { shifts: [anna, marco], custody: [plan] }; assert.deepEqual(tableOn(s, '2027-06-08'), { lunch: [], dinner: ['Anna'], here: ['Luca e Sara'], away: [] }, 'di chi è sempre in ufficio a pranzo non si dice'); assert.deepEqual(tableOn(s, '2027-06-07').lunch, ['Anna']); assert.deepEqual(tableOn(s, '2027-06-15').away, ['Luca e Sara']); assert.deepEqual(tableOn({}, '2027-06-08'), { lunch: [], dinner: [], here: [], away: [] });
});
test('le faccende: chi non può, e con chi scambiare', () => {
  const s = { shifts: [anna, marco], custody: [plan] }, chore = { next_on: '2027-06-09', turn: 0, people: [{ name: 'anna' }, { name: 'Marco' }, { name: 'Luca' }] }; assert.equal(cannot(s, 'Anna R.', '2027-06-09'), 'night'); assert.equal(cannot(s, 'Sara', '2027-06-15'), 'away'); assert.equal(cannot(s, 'Sara', '2027-06-14'), '', 'il giorno del cambio c\'è ancora'); assert.equal(cannot(s, 'Nonna', '2027-06-09'), '');
  assert.deepEqual(choreHint(chore, s, '2027-06-09'), { why: 'night', day: '2027-06-09', name: 'anna', swap: { index: 1, name: 'Marco' } }); assert.equal(choreHint(chore, s, '2027-06-05'), null, 'troppo presto per dirlo'); assert.equal(choreHint({ ...chore, turn: 1 }, s, '2027-06-09'), null); assert.equal(choreHint({ ...chore, people: [{ name: 'Anna' }] }, s, '2027-06-09'), null);
  assert.equal(choreHint({ ...chore, next_on: '2027-06-15', turn: 2, people: [{ name: 'Sara' }, { name: 'Luca' }, { name: 'Luca' }] }, s, '2027-06-15').swap, null); assert.equal(sameFirst('Zoë B.', 'zoe'), true); assert.equal(sameFirst('', ''), false);
});
test('nell\'Agenda e nella Home, in tutte le lingue', () => {
  const sources = { covers: [cover('1', '2027-06-09', '21:30:00', '06:30:00'), cover('2', '2027-06-20', '20:00', '23:00', { state: 'asked' })] }, items = agendaItems(sources, { from: '2027-06-08', to: '2027-06-30', today: '2027-06-08' }); assert.deepEqual(items.map(i => [i.kind, i.sub, i.time, i.tab]), [['cover', 'yes', '21:30', 'shifts'], ['cover', 'asked', '20:00', 'shifts']]);
  assert.deepEqual(homeToday(sources, '2027-06-08').map(i => i.group), ['tomorrow']); for (const { code } of LANGUAGES.map(l => (typeof l === 'string' ? { code: l } : l))) for (const i of items) assert.match(agendaTitle(i, (k, p) => translate(code, k, p)), /Marta/);
});
