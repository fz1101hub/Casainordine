// Mappa della casa, chi pensa a tutto, banca dei favori, albero di famiglia e linea del tempo (29 dicembre 2026, giro 26).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, floorsOf, freeSpot, mapRows, nudge, roomContent, sameRoom, samePlan, tidyPlan, unplaced } from '../lib/house-map.mjs';
import { mindIdeas, mindPeople, mindShares, normalizeMind, writtenBy, MIND_AREAS, MIND_IDEAS } from '../lib/minds.mjs';
import { favorBalances, normalizeFavor, span, FAVOR_KINDS } from '../lib/favors.mjs';
import { generations, normalizeRelative, readBorn, relation, treeRows, treeSuggestions, yearsOf } from '../lib/family-tree.mjs';
import { aroundToday, byYear, normalizeMoment, timelineItems, TIMELINE_TYPES } from '../lib/timeline.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';
import * as search from '../lib/search.mjs';

const TODAY = '2026-12-29', it = TRANSLATIONS.it;

test('mappa: la stanza resta nella griglia, la nuova trova posto, i piani dal più alto', () => {
  assert.deepEqual(tidyPlan({ x: 19, y: -4, w: 6, h: 5, floor: 0 }), { x: 14, y: 0, w: 6, h: 5, floor: 0 });
  const kitchen = { id: 'a', kind: 'room', name: 'Cucina', plan: { x: 0, y: 0, w: 6, h: 5, floor: 0 } }, attic = { id: 'b', kind: 'room', name: 'Mansarda', plan: { x: 0, y: 0, w: 20, h: 5, floor: 2 } }, bath = { id: 'c', kind: 'room', name: 'Bagno', plan: null }, shelf = { id: 'd', kind: 'furniture', name: 'Scaffale', parent_id: 'a' };
  const places = [kitchen, attic, bath, shelf];
  assert.deepEqual(freeSpot(places, 0), { x: 6, y: 0, w: 6, h: 5, floor: 0 }); assert.deepEqual(freeSpot(places, 2), { x: 0, y: 5, w: 6, h: 5, floor: 2 });
  assert.deepEqual(floorsOf(places), [2, 0]); assert.deepEqual(unplaced(places).map(p => p.name), ['Bagno']); assert.equal(mapRows([kitchen]), 12);
  assert.deepEqual(nudge(kitchen.plan, 'left'), kitchen.plan); assert.equal(nudge(kitchen.plan, 'right').x, 1); assert.equal(nudge({ ...kitchen.plan, x: 14 }, 'wider').x, 13); assert.equal(nudge({ ...kitchen.plan, w: MAP.min }, 'narrower').w, MAP.min);
  assert.ok(samePlan(kitchen.plan, { ...kitchen.plan })); assert.ok(!samePlan(kitchen.plan, null));
});
test('mappa: che cosa c’è in una stanza, anche scritto altrove con parole vicine', () => {
  assert.ok(sameRoom('Camera di Luca', 'camera Luca')); assert.ok(sameRoom('Cucina', 'la cucina')); assert.ok(!sameRoom('Camera', 'Cameretta')); assert.ok(!sameRoom('', 'Cucina'));
  const room = { id: 'a', kind: 'room', name: 'Cucina' }, places = [room, { id: 'd', kind: 'furniture', name: 'Credenza', parent_id: 'a' }];
  const found = roomContent(room, { places, things: [{ id: 't', name: 'Metro', place_id: 'd' }, { id: 'u', name: 'Tenda', place_id: null }], spaces: [{ id: 's', kind: 'paint', name: 'Parete lunga', room: 'cucina', paint_code: 'RAL 9010', paint_hex: '#f1ece1' }], materials: [{ id: 'm', name: 'Lampadina', place: 'Cucina', spec: 'E14' }], assets: [{ id: 'x', name: 'Forno', room: 'Cucina', warranty_until: '2027-05-01' }, { id: 'y', name: 'Caldaia', room: 'Bagno' }], inventory: [] }, TODAY);
  assert.deepEqual(found.things.map(t => t.name), ['Metro']); assert.equal(found.count, 1); assert.deepEqual(found.furniture.map(f => f.name), ['Credenza']);
  assert.deepEqual(found.others.map(o => [o.type, o.title, o.detail, o.hex]), [['paint', 'Parete lunga', 'RAL 9010', '#f1ece1'], ['material', 'Lampadina', 'E14', ''], ['warranty', 'Forno', '2027-05-01', '']]);
});
test('chi pensa a tutto: quote, e che cosa passare solo quando pesa tutto su uno', () => {
  const mind = (title, thinks, does, weight = 2) => ({ id: title, title, thinks, does, weight, area: 'home' });
  const rows = [mind('Visite', 'Anna', 'Anna', 3), mind('Menu', 'Anna', 'Marco', 3), mind('Regali', 'anna', 'Anna', 1), mind('Auto', 'Marco', 'Marco', 1)], people = mindPeople(rows, ['Anna', 'Marco']);
  assert.deepEqual(people, ['Anna', 'Marco']); assert.deepEqual(mindShares(rows, people).map(p => [p.name, p.thinks, p.load, p.does]), [['Anna', 3, 7, 2], ['Marco', 1, 1, 2]]);
  const idea = mindIdeas(rows, people); assert.equal(idea.from, 'Anna'); assert.equal(idea.to, 'Marco'); assert.deepEqual(idea.items.map(i => i.title), ['Menu']);
  assert.equal(mindIdeas([mind('A', 'Anna', '', 2), mind('B', 'Marco', '', 2)], people), null); assert.equal(mindIdeas(rows, ['Anna']), null); assert.equal(mindIdeas(rows, [...people, 'Carla']).to, 'Marco', 'a chi già la fa, non a chi non ne ha nessuna');
  assert.deepEqual(normalizeMind({ title: '  Gita ', area: 'boh', weight: 9 }).value, { title: 'Gita', area: 'other', thinks: '', does: '', weight: 2, notes: '' }); assert.equal(normalizeMind({ title: ' ' }).error, 'minds.error.title');
  assert.deepEqual(writtenBy([[{ user_id: 'a', created_at: '2026-12-20T10:00:00Z' }, { user_id: 'b', created_at: '2026-12-21T10:00:00Z' }], [{ user_id: 'b', created_at: '2026-12-22T10:00:00Z' }, { user_id: 'a', created_at: '2026-10-01T10:00:00Z' }]], '2026-11-29'), [{ id: 'b', count: 2 }, { id: 'a', count: 1 }]);
  for (const a of MIND_AREAS) assert.ok(it[`minds.area.${a}`], a); for (const [, id] of MIND_IDEAS) assert.ok(it[`minds.idea.${id}`], id);
});
test('favori: chi aspetta di più da noi viene prima; un favore di domani non conta ancora', () => {
  const f = (who, direction, minutes, on_date) => ({ who, direction, minutes, on_date }), rows = [f('Bianchi', 'given', 60, '2026-12-01'), f('bianchi', 'received', 240, '2026-12-10'), f('Verdi', 'given', 30, '2026-12-05'), f('Verdi', 'given', 600, '2026-12-30')];
  const list = favorBalances(rows, TODAY); assert.deepEqual(list.map(x => [x.who, x.given, x.received, x.balance]), [['bianchi', 60, 240, -180], ['Verdi', 30, 0, 30]]);
  assert.deepEqual(span(-210), { days: 0, hours: 3, minutes: 30 }); assert.equal(span(4320).days, 3);
  assert.equal(normalizeFavor({ who: '', minutes: 30, on_date: TODAY }, TODAY).error, 'favors.error.who'); assert.equal(normalizeFavor({ who: 'V', minutes: 5, on_date: TODAY }, TODAY).error, 'favors.error.minutes'); assert.equal(normalizeFavor({ who: 'V', minutes: 30, on_date: '2026-02-30' }, TODAY).error, 'favors.error.date');
  for (const k of FAVOR_KINDS) assert.ok(it[`favors.kind.${k}`] && it[`favors.for.${k}`], k);
});
const P = (id, name, more = {}) => ({ id, name, born: '', died: '', partner_id: null, parent1_id: null, parent2_id: null, ...more });
const FAMILY = [P('n1', 'Nonna Pina', { partner_id: 'n2', born: '1940' }), P('n2', 'Nonno Aldo', { died: '2010' }), P('m', 'Francesca', { parent1_id: 'n1', parent2_id: 'n2' }), P('z', 'Zia Rosa', { parent1_id: 'n1' }), P('b', 'Paolo', { partner_id: 'm' }), P('s', 'Suocera Ada'), P('l', 'Luca', { parent1_id: 'm', parent2_id: 'b', born: '2015-03-08' }), P('c', 'Marta', { parent1_id: 'z' }), P('k', 'Gino', { partner_id: 'z' })];
FAMILY.find(p => p.id === 'b').parent1_id = 's';
test('albero: chi è chi, dalla parte di ognuno', () => {
  const r = (a, b) => relation(a, b, FAMILY); assert.equal(r('l', 'n1'), 'grandparent'); assert.equal(r('l', 'z'), 'uncle'); assert.equal(r('l', 'k'), 'uncle'); assert.equal(r('l', 'c'), 'cousin'); assert.equal(r('l', 's'), 'grandparent'); assert.equal(r('m', 's'), 'parentInlaw'); assert.equal(r('m', 'k'), 'siblingInlaw'); assert.equal(r('s', 'm'), 'childInlaw'); assert.equal(r('m', 'b'), 'partner'); assert.equal(r('b', 'm'), 'partner'); assert.equal(r('n1', 'l'), 'grandchild'); assert.equal(r('z', 'l'), 'nephew'); assert.equal(r('l', 'l'), 'self'); assert.equal(relation('x', 'l', FAMILY), '');
  for (const key of ['parent', 'grandparent', 'greatGrandparent', 'child', 'grandchild', 'greatGrandchild', 'sibling', 'uncle', 'greatUncle', 'nephew', 'cousin', 'relative', 'partner', 'parentPartner', 'childInlaw', 'siblingInlaw', 'parentInlaw', 'partnerChild', 'partnerSide']) assert.ok(it[`tree.rel.${key}`], key);
});
test('albero: righe per generazione, anche i rami entrati con un matrimonio, e le coppie vicine', () => {
  const gen = generations(FAMILY); assert.equal(gen.get('n1'), 0); assert.equal(gen.get('s'), 0); assert.equal(gen.get('b'), gen.get('m')); assert.equal(gen.get('l'), 2); assert.equal(gen.get('c'), 2);
  const rows = treeRows(FAMILY, 'l'); assert.deepEqual(rows.map(x => x.level), [-2, -1, 0]); assert.ok(rows[1].groups.some(g => g.length === 2 && g.map(p => p.id).sort().join() === 'b,m')); assert.equal(rows.flatMap(x => x.groups.flat()).length, FAMILY.length);
  assert.deepEqual(treeRows([], ''), []);
});
test('albero: date scritte in tanti modi, legami impossibili, idee dai compleanni', () => {
  assert.equal(readBorn('8/3/1942'), '1942-03-08'); assert.equal(readBorn('1942'), '1942'); assert.equal(readBorn('1942-3-8'), '1942-03-08'); assert.equal(readBorn(''), ''); assert.equal(readBorn('31/2/1942'), null); assert.equal(readBorn('ieri'), null);
  assert.equal(normalizeRelative({ name: 'X', born: '2030' }, [], TODAY).error, 'tree.error.date'); assert.equal(normalizeRelative({ ...FAMILY[0], parent1_id: 'l' }, FAMILY, TODAY).error, 'tree.error.links'); assert.equal(normalizeRelative({ name: 'X', parent1_id: 'm', parent2_id: 'm' }, FAMILY, TODAY).error, 'tree.error.links'); assert.equal(normalizeRelative({ name: ' Pina ', parent1_id: '' }, [], TODAY).value.parent1_id, null);
  assert.deepEqual(yearsOf({ born: '2015-03-08' }, TODAY), { years: 11, about: false }); assert.deepEqual(yearsOf({ born: '1930', died: '2010' }, TODAY), { years: 80, about: true });
  assert.deepEqual(treeSuggestions({ occasions: [{ kind: 'birthday', name: 'Luca', month: 3, day: 8 }, { kind: 'birthday', name: 'Bea', month: 1, day: 2, since_year: 2012 }], contacts: [{ name: 'Rosaria', role: 'zia' }, { name: 'Idraulico', role: 'tecnico' }] }, FAMILY), [{ name: 'Bea', born: '2012-01-02' }, { name: 'Rosaria', born: '' }]);
});
test('linea del tempo: in fila da sola, solo quello che è successo, e «qualche anno fa»', () => {
  const items = timelineItems({ moments: [{ id: '1', title: 'Casa nuova', on_date: '2020-12-30' }], trips: [{ id: '1', title: 'Sicilia', place: 'Noto', starts_on: '2024-07-10' }, { id: '2', title: 'Futuro', starts_on: '2027-07-10' }], projects: [{ id: '1', title: 'Bagno', status: 'done', end_on: '2025-05-02' }, { id: '2', title: 'Tetto', status: 'open', end_on: '2025-05-02' }], decisions: [{ id: '1', title: 'Cane sì', status: 'closed', created_at: '2026-01-02T10:00:00Z' }], relatives: [{ id: '1', name: 'Luca', born: '2015-03-08' }, { id: '2', name: 'Pina', born: '1940' }], students: [{ id: 's', name: 'Bea' }], exams: [{ id: '1', kind: 'exam', title: 'Analisi 1', on_date: '2026-02-01', grade: '28', student_id: 's' }] }, TODAY);
  assert.deepEqual(items.map(i => i.title), ['Analisi 1', 'Cane sì', 'Bagno', 'Sicilia', 'Casa nuova', 'Luca']); assert.equal(items[0].detail, 'Bea · 28'); assert.deepEqual(byYear(items).map(g => g.year), ['2026', '2025', '2024', '2020', '2015']);
  assert.deepEqual(aroundToday(items, TODAY).map(i => [i.title, i.years]), [['Casa nuova', 6]]); assert.deepEqual(aroundToday([{ id: 'x', date: '2020-01-01', title: 'Capodanno' }], TODAY).map(i => i.years), [7]);
  assert.equal(normalizeMoment({ title: 'X', on_date: '2027-01-01' }, TODAY).error, 'timeline.error.date'); for (const t of TIMELINE_TYPES) assert.ok(it[`timeline.type.${t}`] && it[`timeline.types.${t}`], t);
});
test('ricerca: la data è il nome di una colonna letta, altrimenti la richiesta al database non parte', () => {
  const sources = Object.values(search).find(v => Array.isArray(v) && v[0]?.table); assert.ok(sources.length > 40);
  for (const x of sources) if (x.date) { assert.equal(typeof x.date, 'string', x.type); assert.ok(x.fields.split(',').includes(x.date), x.type); }
});
