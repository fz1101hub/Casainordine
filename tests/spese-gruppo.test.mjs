// Spese di gruppo (scelta dell'utente del 29 dicembre 2026, giro 24): lib/groups.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { US, addPeople, balances, groupOrder, groupText, groupTotals, newestFirst, normalizeCost, normalizeGroup, settle, splitCents, splitNames, transferFor, usedPeople } from '../lib/groups.mjs';
import { menuGroupOf, MENU_GROUPS } from '../lib/menu-groups.mjs';

const GROUP = { id: 'g', title: 'Sardegna', people: [{ id: 'p1', name: 'Francesca', ours: true }, { id: 'p2', name: 'Luca', ours: true }, { id: 'p3', name: 'Marco', ours: false }, { id: 'p4', name: 'Giulia', ours: false }] };
const cost = (amount_cents, paid_by, shares, over = {}) => ({ id: `c${amount_cents}`, kind: 'cost', title: 'x', on_date: '2027-08-01', amount_cents, paid_by, shares, ...over }), ALL = { p1: 1, p2: 1, p3: 1, p4: 1 };
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

test('al centesimo: la somma torna sempre', () => {
  assert.deepEqual(splitCents(1000, { p1: 1, p2: 1, p3: 1 }), { p1: 334, p2: 333, p3: 333 }); assert.deepEqual(splitCents(900, { p1: 2, p2: 1 }), { p1: 600, p2: 300 }); assert.deepEqual(splitCents(1, { p1: 1, p2: 1 }), { p1: 1, p2: 0 }); assert.deepEqual(splitCents(100, {}), {});
  for (let i = 1; i < 400; i += 1) { const shares = Object.fromEntries(Array.from({ length: 1 + i % 9 }, (_, k) => [`p${k + 1}`, [1, 2, 0.5, 1.25, 3][(i + k) % 5]])), parts = splitCents(i * 37 + 1, shares); assert.equal(sum(parts), i * 37 + 1); assert.ok(Object.values(parts).every(Number.isInteger)); }
});
test('i saldi, e chi deve dare quanto a chi: quelli di casa contano come uno', () => {
  const costs = [cost(40000, 'p1', ALL), cost(8000, 'p3', { p3: 1, p4: 1 }), cost(2000, 'p2', { p4: 1 })], rows = balances(GROUP, costs);
  assert.deepEqual(rows.map(r => [r.id, r.paid, r.part, r.net]), [['p1', 40000, 10000, 30000], ['p2', 2000, 10000, -8000], ['p3', 8000, 14000, -6000], ['p4', 0, 16000, -16000]]); assert.equal(rows.reduce((s, r) => s + r.net, 0), 0);
  const moves = settle(rows); assert.deepEqual(moves, [{ from: 'p4', to: US, cents: 16000 }, { from: 'p3', to: US, cents: 6000 }]); const t = groupTotals(GROUP, costs); assert.deepEqual([t.total, t.part, t.paid, t.net], [50000, 20000, 42000, 22000]);
  const paid = transferFor(moves[0], rows, '2027-08-20'); assert.deepEqual(paid, { kind: 'transfer', title: '', on_date: '2027-08-20', amount_cents: 16000, paid_by: 'p4', shares: { p1: 1 } }); const after = groupTotals(GROUP, [...costs, { id: 't', ...paid }]); assert.deepEqual(after.moves, [{ from: 'p3', to: US, cents: 6000 }]); assert.equal(after.total, 50000, 'i soldi restituiti non sono una spesa'); assert.equal(after.part, 20000);
  assert.deepEqual(groupTotals(GROUP, []).moves, []); const reverse = balances(GROUP, [cost(4000, 'p3', ALL)]); assert.equal(transferFor(settle(reverse).find(m => m.from === US), reverse, '2027-08-20').shares.p3, 1);
});
test('pochi passaggi, e i conti vanno a zero', () => {
  const people = Array.from({ length: 7 }, (_, i) => ({ id: `p${i + 1}`, name: `N${i}`, ours: i < 2 })), group = { people };
  for (let seed = 1; seed < 60; seed += 1) {
    const costs = Array.from({ length: 12 }, (_, i) => cost(((seed * 7919 + i * 104729) % 50000) + 1, `p${1 + (seed * 3 + i * 5) % 7}`, Object.fromEntries(people.filter((_, k) => (seed + i + k) % 3).map((p, k) => [p.id, 1 + (k + seed) % 3])))), rows = balances(group, costs), moves = settle(rows);
    assert.ok(moves.length <= 5, 'al massimo uno in meno delle parti'); const net = new Map([[US, 0]]); for (const r of rows) net.set(r.ours ? US : r.id, (r.ours ? net.get(US) : 0) + r.net); for (const m of moves) { assert.ok(m.cents > 0); net.set(m.from, net.get(m.from) + m.cents); net.set(m.to, net.get(m.to) - m.cents); } assert.ok([...net.values()].every(v => v === 0), `seme ${seed}`);
  }
});
test('i nomi, e prima di salvare', () => {
  assert.deepEqual(splitNames('Anna, Marco e Giulia\n- marco; Élise ed Emma'), ['Anna', 'Marco', 'Giulia', 'Élise', 'Emma']); assert.deepEqual(splitNames('Elena, Edoardo'), ['Elena', 'Edoardo']); assert.deepEqual(splitNames(' '), []);
  const people = addPeople(GROUP.people, ['Paolo', 'marco'], [{ paid_by: 'p5', shares: { p6: 1 } }]); assert.deepEqual(people.slice(4), [{ id: 'p7', name: 'Paolo', ours: false }], 'il codice di chi è già in una spesa non si riusa'); assert.deepEqual([...usedPeople([cost(1, 'p1', { p3: 1 })])], ['p1', 'p3']);
  const bad = over => normalizeGroup({ ...GROUP, ...over }).error; assert.equal(bad({ title: ' ' }), 'groups.error.title'); assert.equal(bad({ people: GROUP.people.slice(0, 1) }), 'groups.error.people'); assert.equal(bad({ people: GROUP.people.map(p => ({ ...p, ours: false })) }), 'groups.error.ours'); assert.equal(bad({ people: [...GROUP.people, { id: 'p5', name: 'LUCA' }] }), 'groups.error.twin'); assert.deepEqual(Object.keys(normalizeGroup(GROUP).value), ['title', 'people', 'notes']);
  const form = { title: 'Traghetto', amount: '1.234,50', on_date: '2027-08-01', paid_by: 'p1', who: ['p1', 'p3', 'boh'] }; assert.deepEqual(normalizeCost(form, GROUP).value, { kind: 'cost', title: 'Traghetto', on_date: '2027-08-01', amount_cents: 123450, paid_by: 'p1', shares: { p1: 1, p3: 1 } }); assert.deepEqual(normalizeCost({ ...form, uneven: true, weights: { p1: '2,5' } }, GROUP).value.shares, { p1: 2.5, p3: 1 });
  const wrong = over => normalizeCost({ ...form, ...over }, GROUP).error; assert.equal(wrong({ amount: '0' }), 'groups.error.amount'); assert.equal(wrong({ amount: 'x' }), 'groups.error.amount'); assert.equal(wrong({ who: [] }), 'groups.error.who'); assert.equal(wrong({ paid_by: 'p9' }), 'groups.error.payer'); assert.equal(wrong({ title: '' }), 'groups.error.cost'); assert.equal(wrong({ uneven: true, weights: { p1: 0 } }), 'groups.error.weight'); assert.equal(wrong({ kind: 'transfer', who: ['p1'] }), 'groups.error.to'); assert.equal(wrong({ on_date: '' }), 'groups.error.date');
});
test('l\'ordine, il testo da mandare, il menu', () => {
  assert.deepEqual(newestFirst([{ id: 'a', on_date: '2027-01-01', created_at: '1' }, { id: 'b', on_date: '2027-01-02' }, { id: 'c', on_date: '2027-01-01', created_at: '2' }]).map(c => c.id), ['b', 'c', 'a']); assert.deepEqual(groupOrder([{ id: 'a', closed_on: '2027-01-01' }, { id: 'b', created_at: '1' }, { id: 'c', created_at: '2' }]).map(g => g.id), ['c', 'b', 'a']);
  const text = groupText(GROUP, [cost(40000, 'p1', ALL, { title: 'Traghetto' })], { tr: (k, p) => `${k}${p ? ' ' + Object.values(p).join(' ') : ''}`, money: v => `${v}€`, day: d => d.slice(8), us: 'Noi' }); assert.ok(text.includes('• 01: Traghetto, 400€ (Francesca)') && text.includes('groups.move Marco Noi 100€') && !text.includes('undefined')); assert.ok(groupText(GROUP, [], { tr: k => k, money: String, day: String, us: '' }).includes('groups.even'));
  assert.equal(menuGroupOf('groups'), 'together'); assert.ok(MENU_GROUPS.every(g => g.items.length <= 12));
});
