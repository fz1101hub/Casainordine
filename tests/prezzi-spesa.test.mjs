// Prezzi della spesa (26 dicembre 2026; migrate_v105).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupFor, itemCost, knownNames, listEstimate, listQuantity, normalizePricePoint, packOf, priceGroups, unitPrice } from '../lib/grocery-prices.mjs';

const TODAY = '2027-03-10';
let n = 0; const p = (product, shop, price, amount, unit, seen_on = '2027-03-01', extra) => ({ id: `p${++n}`, product, shop, price_cents: Math.round(price * 100), amount, unit, promo: false, seen_on, created_at: `${seen_on}T10:00:00Z`, ...extra });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

test('si confronta al chilo, non la confezione', () => {
  const [g] = priceGroups([p('Pasta', 'Coop', 0.95, 0.5, 'kg'), p('pasta ', 'Lidl', 1.6, 1, 'kg')], TODAY);
  assert.deepEqual(g.shops.map(s => [s.shop, Math.round(s.price * 100)]), [['Lidl', 160], ['Coop', 190]]); assert.deepEqual([g.best.shop, g.saving, g.points.length], ['Lidl', 16, 2]);
  assert.equal(priceGroups([p('Uova', 'Coop', 2, 6, 'pz'), p('Uova', 'Coop', 3, 1, 'kg')], TODAY).length, 2, 'unità diverse non si mescolano');
});

test('per ogni negozio vale l\'ultimo prezzo; le offerte durano tre settimane', () => {
  const list = [p('Latte', 'Coop', 1.5, 1, 'l', '2027-01-01'), p('Latte', 'COOP', 1.65, 1, 'l', '2027-03-01'), p('Latte', 'Lidl', 0.99, 1, 'l', '2027-02-20', { promo: true }), p('Latte', 'Lidl', 1.45, 1, 'l', '2026-08-01')];
  const [now] = priceGroups(list, TODAY); assert.deepEqual(now.shops.map(s => [s.shop, Math.round(s.price * 100), s.promo]), [['Lidl', 99, true], ['COOP', 165, false]]); assert.deepEqual(now.shops[1].change, { percent: 10, since: '2027-01-01' });
  const [later] = priceGroups(list, '2027-03-20'); assert.deepEqual([later.best.shop, Math.round(later.best.price * 100), later.best.stale], ['Lidl', 145, true], 'finita l\'offerta torna il prezzo pieno, vecchio di più di sei mesi');
  const [over] = priceGroups([p('Olio', 'Lidl', 5, 1, 'l', '2027-01-01', { promo: true })], TODAY); assert.deepEqual([over.best, over.shops, over.saving], [null, [], 0]);
  assert.equal(now.points[0].price_cents, 165, 'dal più nuovo');
});

test('la voce della lista trova il suo prodotto', () => {
  const groups = priceGroups([p('Latte', 'Coop', 1.5, 1, 'l'), p('Latte intero', 'Coop', 1.6, 1, 'l'), p('Tè', 'Coop', 2, 20, 'pz')], TODAY), name = title => groupFor(title, groups)?.name || null;
  assert.deepEqual([name('LATTE'), name('latte intero fresco'), name('Latte di mandorla'), name('te'), name('Biscotti al tè verde'), name('Lattuga'), name('')], ['Latte', 'Latte intero', 'Latte', 'Tè', 'Tè', null, null]);
});

test('le quantità scritte a mano', () => {
  const q = text => { const r = listQuantity(text); return r && `${Math.round(r.amount * 1000) / 1000}${r.unit}`; };
  assert.deepEqual(['2', '500 g', '1,5 kg', '3 etti', '2 × 320 g', '250ml', '6 uova', '1 lt.', 'un po\'', '', '0'].map(q), ['2pz', '0.5kg', '1.5kg', '0.3kg', '0.64kg', '0.25l', '6pz', '1l', null, null, null]);
  const pasta = p('Pasta', 'Coop', 0.95, 0.5, 'kg'), eggs = p('Uova', 'Coop', 2.4, 6, 'pz');
  near(itemCost('1', pasta), 0.95); near(itemCost('3', pasta), 2.85); near(itemCost('750 g', pasta), 1.425); near(itemCost('1 l', pasta), 0.95); near(itemCost('boh', pasta), 0.95);
  near(itemCost('2', eggs), 4.8); near(itemCost('6', eggs), 2.4); near(itemCost('12 uova', eggs), 4.8); near(itemCost('7', eggs), 4.8);
});

test('quanto verrebbe la lista: solo i negozi con gli stessi prezzi si confrontano', () => {
  const groups = priceGroups([p('Latte', 'Coop', 1.5, 1, 'l'), p('Latte', 'Lidl', 1.2, 1, 'l'), p('Pasta', 'Coop', 1, 0.5, 'kg'), p('Pasta', 'Lidl', 1.1, 0.5, 'kg'), p('Pasta', 'Bio', 0.8, 0.5, 'kg')], TODAY);
  const e = listEstimate([{ id: '1', title: 'Latte', quantity: '2' }, { id: '2', title: 'Pasta', quantity: '1' }, { id: '3', title: 'Pane', quantity: '1' }, { id: '4', title: 'Latte', quantity: '9', checked: true }], groups);
  assert.deepEqual([e.total, e.priced, e.best], [3, 2, 3.2]); assert.deepEqual(e.shops, [{ shop: 'Lidl', total: 3.5, count: 2, complete: true }, { shop: 'Coop', total: 4, count: 2, complete: true }, { shop: 'Bio', total: 0.8, count: 1, complete: false }]);
  assert.deepEqual(listEstimate([], groups), { items: [], total: 0, priced: 0, best: 0, shops: [] });
});

test('controlli prima di salvare, e nomi scritti sempre uguali', () => {
  const points = [p('Latte intero', 'Coop', 1.5, 1, 'l')], check = form => normalizePricePoint({ product: 'Pasta', shop: 'coop', price: '0.95', amount: '500', unit: 'g', ...form }, { today: TODAY, points });
  assert.deepEqual(check().value, { product: 'Pasta', shop: 'Coop', price_cents: 95, amount: 0.5, unit: 'kg', promo: false, seen_on: TODAY }); assert.equal(check({ product: 'LATTE  intero' }).value.product, 'Latte intero');
  assert.deepEqual([check({ product: ' ' }), check({ shop: '' }), check({ price: '0' }), check({ price: '' }), check({ amount: '0' }), check({ amount: '0.4' }), check({ seen_on: '2027-03-11' }), check({ seen_on: '2027-02-30' })].map(r => r.error?.replace('prices.error.', '')), ['product', 'shop', 'price', 'price', 'amount', 'amount', 'date', 'date']);
  assert.equal(normalizePricePoint({ ...points[0], price: 1.5, shop: 'COOP' }, { today: TODAY, points }).value.shop, 'COOP', 'modificando si può correggere il nome');
  assert.deepEqual([packOf({ amount: 0.5, unit: 'kg' }), packOf({ amount: '1.500', unit: 'l' }), packOf({ amount: 6, unit: 'pz' })], [{ amount: 500, unit: 'g' }, { amount: 1.5, unit: 'l' }, { amount: 6, unit: 'pz' }]); near(unitPrice({ price_cents: 95, amount: '0.500' }), 1.9);
  assert.deepEqual(knownNames([p('A', 'Coop', 1, 1, 'pz', '2027-01-01'), p('B', 'Lidl', 1, 1, 'pz', '2027-02-01'), p('C', 'coop', 1, 1, 'pz', '2027-01-02')]), ['Lidl', 'coop']);
});

test('collegato a backup, cestino e lista', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) assert.match(read(path), /'home_price_points'/, path);
  assert.match(read('app/HouseholdHub.jsx'), /onHints=\{setPriceHints\}/);
});
