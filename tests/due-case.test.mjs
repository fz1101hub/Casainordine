// Figli con due case (scelta dell'utente del 28 dicembre 2026): lib/custody.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, balance, costParts, countNights, custodyEvents, monthGrid, monthPeriods, nightOf, normalizeCost, normalizeCustody, normalizeNights, patternOf, swapsBetween } from '../lib/custody.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const c = { id: 'c', children: 'Luca e Sara', home_a: 'Mamma', home_b: 'Papà', starts_on: '2026-12-28', ends_on: null, nights: PATTERNS.week, swap_time: '18:00:00', swap_place: 'a casa', share_a: 50 };
const change = (on_date, place) => ({ id: on_date, custody_id: 'c', on_date, place, note: '' });

test('i modi pronti: due settimane con le stesse notti, o quasi', () => {
  for (const k of ['week', 'twoTwoThree', 'twoTwoFive']) assert.deepEqual([PATTERNS[k].length, PATTERNS[k].filter(n => n === 'a').length], [14, 7], k);
  assert.equal(PATTERNS.weekends.filter(n => n === 'b').length, 2); assert.deepEqual([PATTERNS.weekends[4], PATTERNS.weekends[5]], ['b', 'b'], 'venerdì e sabato'); assert.equal(patternOf(PATTERNS.twoTwoThree), 'twoTwoThree'); assert.equal(patternOf(['a', 'a', 'b']), 'own');
});
test('dove dormono: l\'elenco ricomincia, e una notte diversa vince', () => {
  assert.equal(nightOf(c, [], '2026-12-27'), null); assert.deepEqual(['2026-12-28', '2027-01-03', '2027-01-04', '2027-01-11'].map(d => nightOf(c, [], d).place), ['a', 'a', 'b', 'a']); assert.equal(nightOf(c, [change('2026-12-31', 'b')], '2026-12-31').place, 'b'); assert.equal(nightOf({ ...c, ends_on: '2027-01-02' }, [], '2027-01-03'), null);
});
test('i cambi di casa, anche quelli fuori programma', () => {
  assert.deepEqual(swapsBetween(c, [], '2026-12-28', '2027-01-20').map(s => [s.date, s.to]), [['2027-01-04', 'b'], ['2027-01-11', 'a'], ['2027-01-18', 'b']]); assert.deepEqual(swapsBetween(c, [change('2026-12-31', 'b')], '2026-12-28', '2027-01-05').map(s => [s.date, s.to]), [['2026-12-31', 'b'], ['2027-01-01', 'a'], ['2027-01-04', 'b']]);
  assert.deepEqual(custodyEvents({ custody: [c] }, '2027-01-01', '2027-01-05'), [{ id: 'c-2027-01-04', date: '2027-01-04', time: '18:00', title: 'Luca e Sara', home: 'Papà', place: 'a casa', school: false, parent: '', bring: '' }]);
});
test('il mese a settimane, le notti di ognuno e i periodi da mandare', () => {
  const grid = monthGrid(c, [], '2027-01'); assert.equal(grid.length, 5); assert.ok(grid.every(w => w.length === 7)); assert.equal(grid[0][4].date, '2027-01-01', 'è venerdì'); assert.equal(grid[0][0], null); assert.equal(grid[1][0].swap, true);
  assert.deepEqual(countNights(c, [], '2027-01-01', '2027-01-31'), { a: 17, b: 14 });
  assert.deepEqual(monthPeriods(c, [], '2027-01').map(p => [p.place, p.from, p.to]), [['a', '2027-01-01', '2027-01-03'], ['b', '2027-01-04', '2027-01-10'], ['a', '2027-01-11', '2027-01-17'], ['b', '2027-01-18', '2027-01-24'], ['a', '2027-01-25', '2027-01-31']]);
});
test('la parte di ognuno e chi deve quanto a chi', () => {
  const cost = patch => ({ id: 'x', custody_id: 'c', amount_cents: 18000, paid_by: 'a', share_a: null, settled_on: null, ...patch });
  assert.deepEqual(costParts(cost(), c), { a: 9000, b: 9000 }); assert.deepEqual(costParts(cost({ amount_cents: 101 }), c), { a: 50, b: 51 }, 'il centesimo a chi non ha pagato'); assert.deepEqual(costParts(cost({ amount_cents: 101, paid_by: 'b' }), c), { a: 51, b: 50 }); assert.deepEqual(costParts(cost({ share_a: 0 }), c), { a: 0, b: 18000 });
  const b = balance([cost(), cost({ id: 'y', paid_by: 'b', amount_cents: 5000 }), cost({ id: 'z', settled_on: '2026-12-01' }), cost({ id: 'w', custody_id: 'altro' })], c); assert.deepEqual([b.from, b.to, b.cents, b.open.length], ['b', 'a', 6500, 2]); assert.equal(balance([], c).cents, 0); assert.deepEqual([balance([cost({ paid_by: 'b' })], c).from, balance([cost({ paid_by: 'b' })], c).to], ['a', 'b']);
});
test('nella Home solo oggi e domani, nell\'avviso della sera domani', () => {
  assert.deepEqual(homeToday({ custody: [c] }, '2027-01-03').filter(i => i.kind === 'custody').map(i => [i.group, i.home]), [['tomorrow', 'Papà']]); assert.deepEqual(homeToday({ custody: [c] }, '2027-01-01').filter(i => i.kind === 'custody'), []);
  assert.equal(eveningCopy(eveningItems({ custody: [c] }, '2027-01-03'), 'it').body, '18:00 Luca e Sara: si va da Papà (a casa)'); for (const lang of LANGUAGES) assert.ok(!/agenda\.|[{}]/.test(eveningCopy(eveningItems({ custody: [c] }, '2027-01-03'), lang).body), lang);
});
test('i controlli prima di salvare', () => {
  const form = { children: 'Luca', home_a: 'Mamma', home_b: 'Papà', pattern: 'weekends', starts_on: '2026-12-28', swap_time: '18:00', share_a: '60' }; const ok = normalizeCustody(form).value; assert.deepEqual([ok.nights.length, ok.share_a, ok.swap_time, ok.ends_on], [14, 60, '18:00', null]);
  assert.deepEqual(normalizeCustody({ ...form, pattern: 'own', nights: ['a', 'x', 'b'] }).value.nights, ['a', 'b']); for (const [patch, error] of [[{ children: '' }, 'children'], [{ home_b: 'mamma' }, 'homes'], [{ starts_on: '' }, 'date'], [{ pattern: 'own', nights: [] }, 'nights'], [{ share_a: 120 }, 'share']]) assert.equal(normalizeCustody({ ...form, ...patch }).error, `custody.error.${error}`);
  assert.deepEqual(normalizeNights({ on_date: '2026-12-31', until_on: '2027-01-02', place: 'b' }).value.dates, ['2026-12-31', '2027-01-01', '2027-01-02']); assert.equal(normalizeNights({ on_date: '2026-12-31', until_on: '2027-06-02', place: 'b' }).error, 'custody.error.range');
  assert.equal(normalizeCost({ title: 'Gita', amount: '45,50', on_date: '2026-12-20', paid_by: 'a', share_a: '' }, { today: '2026-12-28' }).value.share_a, null); assert.equal(normalizeCost({ title: 'Gita', amount: '0', on_date: '2026-12-20', paid_by: 'a' }, { today: '2026-12-28' }).error, 'custody.error.amount'); assert.equal(normalizeCost({ title: 'Gita', amount: '1', on_date: '2026-12-29', paid_by: 'a' }, { today: '2026-12-28' }).error, 'custody.error.date');
});
