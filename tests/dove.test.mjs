// «Dove l'ho messo» (scelta dell'utente del 29 dicembre 2026, giro 24): lib/places.mjs, e il ripristino dei posti uno dentro l'altro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findThings, insideOf, nextCode, normalizePlace, normalizeThing, pathText, placeFromUrl, placeOptions, placeTree, placeUrl, splitThings, thingsUnder } from '../lib/places.mjs';
import { outerFirst, prepareRows, restorePlan } from '../lib/backup-restore.mjs';

const PLACES = [{ id: 'natale', name: 'Natale', kind: 'box', code: '3', parent_id: 'arm' }, { id: 'cantina', name: 'Cantina', kind: 'room', code: '', parent_id: null }, { id: 'arm', name: 'Armadio grigio', kind: 'furniture', code: '', parent_id: 'cantina' }, { id: 'auto', name: 'Bagagliaio', kind: 'other', code: '', parent_id: null }];
const THINGS = [{ id: 't1', name: 'Presepe', place_id: 'natale', notes: '' }, { id: 't2', name: 'Guanti da sci', place_id: 'arm', notes: 'taglia M' }, { id: 't3', name: 'Passaporti', place_id: null, notes: '' }];

test('il posto con quello che lo contiene, l\'albero, l\'elenco', () => {
  assert.equal(pathText('natale', PLACES), 'Cantina › Armadio grigio › Natale · 3'); assert.equal(pathText('boh', PLACES), ''); assert.deepEqual(placeTree(PLACES).map(n => [n.place.id, n.children.map(c => [c.place.id, c.children.length])]), [['cantina', [['arm', 1]]], ['auto', []]]);
  assert.deepEqual(placeOptions(PLACES).map(o => o.id), ['cantina', 'arm', 'natale', 'auto']); assert.deepEqual([...insideOf('cantina', PLACES)].sort(), ['arm', 'cantina', 'natale']); assert.equal(thingsUnder('cantina', PLACES, THINGS), 2); assert.equal(nextCode(PLACES), '4'); assert.equal(nextCode([]), '1');
  const loop = [{ id: 'a', name: 'A', kind: 'box', parent_id: 'b' }, { id: 'b', name: 'B', kind: 'box', parent_id: 'a' }]; assert.equal(pathText('a', loop), 'B › A', 'un giro si ferma da solo'); assert.deepEqual(placeTree([{ id: 'x', name: 'X', kind: 'box', parent_id: 'sparito' }]).length, 1, 'chi ha perso il suo resta fuori');
});
test('cercare: accenti, plurali, il posto e le note; prima le cose con quel nome', () => {
  const find = q => findThings(q, { things: THINGS, places: PLACES, elsewhere: [{ id: 'i', type: 'inventory', name: 'Trapano', notes: '', where: 'Garage', tab: 'inventory' }] }).map(r => r.id);
  assert.deepEqual(find('passaporto'), ['t3']); assert.deepEqual(find('guanto sci'), ['t2']); assert.deepEqual(find('natale'), ['natale', 't1'], 'la scatola e quello che c\'è dentro'); assert.deepEqual(find('taglia m'), ['t2']); assert.deepEqual(find('trapano'), ['i']); assert.deepEqual(find('garage'), ['i']); assert.deepEqual(find('  '), []); assert.deepEqual(find('luna'), []);
});
test('prima di salvare; più cose insieme', () => {
  assert.deepEqual(splitThings('Passaporti, guanti\n- sale e pepe; guanti,'), ['Passaporti', 'guanti', 'sale e pepe']); assert.equal(normalizePlace({ name: ' ' }).error, 'places.error.name'); assert.equal(normalizePlace({ id: 'cantina', name: 'C', parent_id: 'natale' }, PLACES).error, 'places.error.inside'); assert.deepEqual(normalizePlace({ name: ' Box  ', kind: 'luna', parent_id: '' }).value, { name: 'Box', parent_id: null, kind: 'other', code: '', notes: '' });
  const deep = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: 'x', kind: 'box', parent_id: i ? `p${i - 1}` : null })); assert.equal(normalizePlace({ name: 'x', parent_id: 'p7' }, deep).error, 'places.error.deep'); assert.equal(normalizeThing({ name: '' }).error, 'places.error.thing'); assert.equal(normalizeThing({ name: 'x', place_id: '' }).value.place_id, null);
});
test('l\'etichetta porta solo l\'identificativo, e solo su un indirizzo sicuro', () => {
  const id = '80000000-0000-4000-8000-000000000001'; assert.equal(placeUrl('https://casa.example', id), `https://casa.example/?posto=${id}`); assert.equal(placeUrl('http://casa.example', id), ''); assert.equal(placeUrl('https://casa.example/x', id), ''); assert.equal(placeUrl('https://casa.example', 'x'), ''); assert.equal(placeFromUrl(`?posto=${id}`), id); assert.equal(placeFromUrl('?posto=<b>'), '');
});
test('ripristino: prima quello che contiene; chi manca nel file non blocca', () => {
  assert.deepEqual(outerFirst(PLACES).map(p => [p.id, p.parent_id]), [['cantina', null], ['arm', 'cantina'], ['natale', 'arm'], ['auto', null]]); assert.deepEqual(outerFirst([{ id: 'x', parent_id: 'sparito' }]), [{ id: 'x', parent_id: null }]);
  const rows = [{ id: 'a', user_id: 'u', home_id: 'h', name: 'A', parent_id: null }, { id: 'b', user_id: 'u', home_id: 'h', name: 'B', parent_id: 'a' }], ids = { home_places: { a: 'A2', b: 'B2' }, home_groups: { g: 'G2' } }; assert.deepEqual(prepareRows('home_places', rows, { homeId: 'k', userId: 'z', ids }).map(r => [r.id, r.parent_id, r.home_id, r.user_id]), [['A2', null, 'k', 'z'], ['B2', 'A2', 'k', 'z']]);
  assert.deepEqual(prepareRows('home_things', [{ id: 't', user_id: 'u', home_id: 'h', name: 'T', place_id: 'b' }], { homeId: 'k', userId: 'z', ids })[0].place_id, 'B2'); assert.deepEqual(prepareRows('home_group_costs', [{ id: 'c', group_id: 'g', created_by: 'u', home_id: 'h' }], { homeId: 'k', userId: 'z', ids })[0], { id: 'c', group_id: 'G2', created_by: 'z' });
  const plan = restorePlan({ tables: { home_places: PLACES.map(p => ({ ...p, user_id: 'u', home_id: 'h' })) }, scope: { home_id: 'h' } }, { homeId: 'h', userId: 'u' }); assert.deepEqual(plan.steps[0].rows.map(r => r.id), ['cantina', 'arm', 'natale', 'auto']);
});
