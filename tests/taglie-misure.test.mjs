// Taglie e misure (lib/sizes.mjs, migrate_v114).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSize, normalizeSpace, peopleSizes, placeSpaces, roomNumbers, sizesFor, whereItFits } from '../lib/sizes.mjs';

const TODAY = '2027-06-15';
const size = (who, kind, value, extra) => ({ id: `${who}-${kind}`, who, kind, size: value, note: '', growing: false, measured_on: '2027-06-01', ...extra });
const space = (id, kind, width_cm, depth_cm, height_cm, extra) => ({ id, kind, place: 'Cucina', name: id, width_cm, depth_cm, height_cm, notes: '', paint_code: '', paint_hex: null, ...extra });

test('persona per persona, in ordine; quelle dei bambini invecchiano', () => {
  const people = peopleSizes([size('Luca', 'shoes', '34', { growing: true, measured_on: '2027-02-14' }), size('luca ', 'top', '140'), size('Anna', 'ring', '14', { measured_on: '2020-01-01' })], TODAY);
  assert.deepEqual(people.map(p => [p.who, p.rows.map(r => r.kind), p.check]), [['Anna', ['ring'], false], ['Luca', ['top', 'shoes'], true]]); assert.equal(peopleSizes([size('Luca', 'shoes', '34', { growing: true, measured_on: '2027-02-15' })], TODAY)[0].check, false, 'centoventi giorni esatti');
});
test('le taglie per un regalo: il nome tutto intero', () => {
  const rows = [size('Luca', 'shoes', '34'), size('Luca', 'top', '140'), size('Anna', 'top', 'M'), size('Zia Rosa', 'top', 'L')];
  assert.deepEqual(sizesFor(rows, 'Compleanno di LUCA').map(r => r.size), ['140', '34']); assert.deepEqual(sizesFor(rows, 'Gianluca'), []); assert.deepEqual(sizesFor(rows, 'zia rosa').length, 1); assert.deepEqual(sizesFor(rows, 'Zia Pina'), []); assert.deepEqual(sizesFor(rows, ''), []);
});
test('stanza per stanza, e i conti di una stanza', () => {
  assert.deepEqual(placeSpaces([space('b', 'paint'), space('a', 'gap', 60), { ...space('c', 'window', 100), place: 'Bagno' }]).map(p => [p.place, p.rows.map(r => r.id)]), [['Bagno', ['c']], ['Cucina', ['a', 'b']]]);
  assert.deepEqual(roomNumbers(space('s', 'room', '400', '300', '270')), { floor: 12, around: 14, walls: 37.8, litres: 8 }); assert.equal(roomNumbers(space('s', 'room', 400, 300, null)).litres, null); assert.equal(roomNumbers(space('s', 'gap', 400, 300, 270)), null);
});
test('ci sta? in uno spazio, girato, e per una porta', () => {
  const all = [space('nicchia', 'gap', 61, 60, 90), space('bassa', 'gap', 61, 60, 80), space('stretta', 'gap', 56, 62, 90), space('senza', 'gap', 61, null, 90), space('porta', 'door', 70, null, 200), space('finestra', 'window', 200, null, 200)];
  const fit = item => Object.fromEntries(whereItFits(all, item).map(f => [f.space.id, f.turned ? `${f.fits} girato` : f.fits]));
  assert.deepEqual(fit({ width: '60', depth: '55', height: '85' }), { nicchia: true, stretta: 'true girato', porta: true, senza: null, bassa: false }); assert.deepEqual(whereItFits(all, { width: 60, depth: 55, height: 85 }).map(f => f.fits), [true, true, true, null, false], 'prima dove ci sta');
  assert.equal(fit({ width: 60.5, depth: 55, height: 85 }).nicchia, false, 'serve un centimetro d\'aria'); assert.equal(fit({ width: 200, depth: 90, height: 80 }).porta, false); assert.equal(fit({ width: 220, depth: 60, height: 90 }).porta, true, 'di taglio passa'); assert.equal(fit({ width: 60, depth: '', height: 85 }).nicchia, null); assert.deepEqual(whereItFits(all, { width: '', depth: 5, height: 5 }), []);
});
test('controlli prima di salvare', () => {
  assert.deepEqual(normalizeSize({ who: ' Luca ', kind: 'shoes', size: ' 34 ', growing: true }, { today: TODAY }).value, { who: 'Luca', kind: 'shoes', size: '34', note: '', growing: true, measured_on: TODAY });
  assert.deepEqual([normalizeSize({ who: '', size: 'M' }, { today: TODAY }).error, normalizeSize({ who: 'A', size: '' }, { today: TODAY }).error, normalizeSize({ who: 'A', size: 'M', measured_on: '2027-07-01' }, { today: TODAY }).error], ['sizes.error.who', 'sizes.error.size', 'sizes.error.date']);
  assert.deepEqual(normalizeSpace({ place: 'Cucina', kind: 'gap', width: '60,55', depth: '', height: 85, paint_code: 'RAL' }).value, { place: 'Cucina', kind: 'gap', name: '', width_cm: 60.6, depth_cm: null, height_cm: 85, paint_code: '', paint_hex: null, notes: '' });
  assert.deepEqual(normalizeSpace({ place: 'Salotto', kind: 'paint', paint_code: 'RAL 9010', paint_hex: '#F1ECE1', width: 5 }).value, { place: 'Salotto', kind: 'paint', name: '', width_cm: null, depth_cm: null, height_cm: null, paint_code: 'RAL 9010', paint_hex: '#f1ece1', notes: '' });
  assert.deepEqual([{ place: '' }, { place: 'A', kind: 'gap' }, { place: 'A', kind: 'gap', width: '0' }, { place: 'A', kind: 'paint' }].map(f => normalizeSpace(f).error), ['sizes.error.place', 'sizes.error.measure', 'sizes.error.measure', 'sizes.error.paint']);
});
