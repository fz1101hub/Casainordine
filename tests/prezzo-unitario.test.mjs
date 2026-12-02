// Quanto paghi al kWh e al Smc (lib/unit-price.mjs): costo medio per unità dalle bollette con il
// consumo, variazione sui 12 mesi prima, fornitori e prezzo dell'offerta dei contratti.
import test from 'node:test';
import assert from 'node:assert/strict';
import { billUnitPrices, unitPriceSummary } from '../lib/unit-price.mjs';

const bill = (id, due, amount, value, unit = 'kWh', extra = {}) => ({ id, title: `Bolletta ${id}`, supplier: 'Luce Casa', category: unit === 'kWh' ? 'Luce' : 'Gas',
  amount, due_date: due, consumption_value: value, consumption_unit: unit, is_estimate: false, ...extra });

test('una riga per bolletta usabile: niente stime, consumi minimi, importi a zero o unità strane', () => {
  const rows = billUnitPrices([
    bill('a', '2026-10-10', 100, 400),
    bill('b', '2026-09-10', 80, 5), // 5 kWh: conguaglio, prezzo senza senso
    bill('c', '2026-08-10', 90, 300, 'kWh', { is_estimate: true }),
    bill('d', '2026-07-10', 0, 300),
    bill('e', '2026-06-10', 50, 100, 'litri'),
    bill('f', '2026-05-10', 70, 60, 'Smc', { period_end: '2026-04-30' }),
    { id: 'g', amount: 10, due_date: '2026-05-01' },
  ]);
  assert.deepEqual(rows.map(r => r.id), ['f', 'a'], 'in ordine di data');
  assert.equal(rows[0].date, '2026-04-30', 'fine del periodo prima della scadenza');
  assert.equal(rows[1].price, 0.25);
});

test('ultimi 12 mesi pesati sui consumi, variazione solo con almeno 2 bollette per periodo', () => {
  const bills = [
    // 12 mesi prima: 0,20 €/kWh
    bill('p1', '2025-03-10', 60, 300), bill('p2', '2025-07-10', 40, 200),
    // ultimi 12 mesi: (100 + 30) / (400 + 100) = 0,26 €/kWh (non la media semplice di 0,25 e 0,30)
    bill('r1', '2026-02-10', 100, 400), bill('r2', '2026-10-10', 30, 100),
    // dopo oggi: non conta
    bill('f1', '2026-12-20', 500, 100),
  ];
  const [kwh] = unitPriceSummary(bills, { today: '2026-12-01' });
  assert.equal(kwh.unit, 'kWh');
  assert.equal(Math.round(kwh.recent.price * 1000), 260);
  assert.equal(kwh.recent.count, 2);
  assert.equal(Math.round(kwh.previous.price * 1000), 200);
  assert.equal(kwh.change, 30);
  assert.equal(kwh.latest.id, 'r2');
  assert.equal(kwh.series.length, 4);
  // Una sola bolletta nei 12 mesi prima: nessuna variazione.
  assert.equal(unitPriceSummary(bills.filter(b => b.id !== 'p2'), { today: '2026-12-01' })[0].change, null);
  // Nessuna bolletta recente: resta l'ultima, senza media dei 12 mesi.
  const old = unitPriceSummary([bill('o', '2024-01-10', 50, 200)], { today: '2026-12-01' })[0];
  assert.equal(old.recent, null);
  assert.equal(old.latest.id, 'o');
});

test('luce, gas e acqua separati, nell’ordine kWh, Smc, m³', () => {
  const summary = unitPriceSummary([bill('w', '2026-09-01', 40, 20, 'm³', { category: 'Acqua' }), bill('g', '2026-10-01', 90, 80, 'Smc'), bill('l', '2026-11-01', 70, 250)], { today: '2026-12-01' });
  assert.deepEqual(summary.map(s => s.unit), ['kWh', 'Smc', 'm³']);
  assert.deepEqual(unitPriceSummary([], { today: '2026-12-01' }), []);
});

test('fornitori a confronto solo se sono più di uno, dal più economico', () => {
  const bills = [bill('a', '2026-01-10', 100, 400, 'kWh', { supplier: 'Vecchio' }), bill('b', '2026-03-10', 90, 400, 'kWh', { supplier: 'vecchio ' }),
    bill('c', '2026-09-10', 70, 400, 'kWh', { supplier: 'Nuovo' })];
  const [kwh] = unitPriceSummary(bills, { today: '2026-12-01' });
  assert.deepEqual(kwh.suppliers.map(s => [s.supplier, s.count]), [['Nuovo', 1], ['Vecchio', 2]]);
  assert.deepEqual(unitPriceSummary([bills[0]], { today: '2026-12-01' })[0].suppliers, []);
});

test('offerta del contratto: quota energia dell’ultima bolletta e resto, solo per la stessa unità', () => {
  const contracts = [{ id: 'k', supplier: 'Luce Casa', service: 'Luce', unit_price: 0.12, unit_price_unit: 'kWh' },
    { id: 'g', supplier: 'Gas', service: 'Gas', unit_price: 0.5, unit_price_unit: 'Smc' }, { id: 'n', supplier: 'Senza', service: 'x', unit_price: null, unit_price_unit: null }];
  const [kwh] = unitPriceSummary([bill('a', '2026-11-10', 84, 350)], { today: '2026-12-01', contracts });
  assert.deepEqual(kwh.offers, [{ id: 'k', supplier: 'Luce Casa', service: 'Luce', price: 0.12, energy: 42, other: 42, share: 50 }]);
  // Prezzo dell'offerta più alto della bolletta (dato sbagliato): niente resto negativo, quota al 100%.
  const [high] = unitPriceSummary([bill('a', '2026-11-10', 30, 350)], { today: '2026-12-01', contracts });
  assert.equal(high.offers[0].other, 0);
  assert.equal(high.offers[0].share, 100);
});
