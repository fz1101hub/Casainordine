// Prossima bolletta dalle autoletture (lib/meter-forecast.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { meterForecasts, METER_FORECAST } from '../lib/meter-forecast.mjs';

const reading = (id, on, value, extra = {}) => ({ id, meter_name: 'Luce casa', utility_type: 'Luce', unit: 'kWh', read_value: value, read_on: on, ...extra });
const today = '2026-12-01';

test('consumo al giorno dalle letture degli ultimi 120 giorni, periodo dall’ultima bolletta, costo al prezzo medio', () => {
  const readings = [reading('a', '2026-06-01', 1000), reading('b', '2026-10-01', 1300), reading('c', '2026-11-30', 1660)];
  const bills = [{ id: 'x', category: 'Luce', is_estimate: false, period_start: '2026-09-01', period_end: '2026-10-31' }];
  const [f] = meterForecasts(readings, bills, { today, prices: { kWh: 0.25 }, utilities: [{ id: 'u', category: 'Luce', supplier: 'Enel', estimated_amount: 60 }] });
  // 1° ottobre → 30 novembre: 360 kWh in 60 giorni = 6 al giorno (la lettura di giugno è oltre i 120 giorni).
  assert.deepEqual([f.from, f.to, f.days, f.rate], ['2026-10-01', '2026-11-30', 60, 6]);
  // Ultima bolletta: 61 giorni (1 set-31 ott) → prossimo periodo 1 nov-31 dic, 366 kWh, 91,50 €.
  assert.deepEqual([f.periodFrom, f.periodTo, f.periodDays, f.fromBill, f.consumption, f.cost], ['2026-11-01', '2026-12-31', 61, true, 366, 91.5]);
  assert.deepEqual(f.utility, { id: 'u', supplier: 'Enel', estimate: 60, far: true }, 'stima dell’utenza lontana più del 20%');
});

test('senza bolletta con il periodo: i prossimi 30 giorni; senza prezzo: solo il consumo', () => {
  const [f] = meterForecasts([reading('a', '2026-11-01', 100, { utility_type: 'Gas', unit: 'Smc', meter_name: 'Gas' }), reading('b', '2026-11-21', 140, { utility_type: 'Gas', unit: 'Smc', meter_name: 'Gas' })], [], { today });
  assert.equal(METER_FORECAST.defaultPeriod, 30);
  assert.deepEqual([f.periodFrom, f.periodDays, f.consumption, f.cost, f.price, f.utility], [today, 30, 60, null, null, null]);
});

test('letture troppo vicine, una sola, contatore che torna indietro, letture future o con unità sbagliata', () => {
  assert.equal(meterForecasts([reading('a', '2026-11-28', 10), reading('b', '2026-11-30', 20)], [], { today })[0].problem, 'few', 'due giorni soltanto');
  assert.equal(meterForecasts([reading('a', '2026-11-28', 10)], [], { today })[0].problem, 'few');
  assert.equal(meterForecasts([reading('a', '2026-10-01', 500), reading('b', '2026-11-20', 20)], [], { today })[0].problem, 'lower');
  assert.deepEqual(meterForecasts([reading('a', '2026-12-05', 10), reading('b', '2026-11-01', 5, { unit: 'Smc' })], [], { today }), []);
  // Letture vicine all'ultima: si usa quella prima, ad almeno 7 giorni.
  const [f] = meterForecasts([reading('a', '2026-10-01', 100), reading('b', '2026-11-27', 400), reading('c', '2026-11-30', 410)], [], { today });
  assert.equal(f.from, '2026-10-01', 'la più vecchia nei 120 giorni');
  const [g] = meterForecasts([reading('a', '2026-05-01', 100), reading('b', '2026-11-27', 400), reading('c', '2026-11-30', 410)], [], { today });
  assert.equal(g.from, '2026-05-01', 'nessuna nei 120 giorni a più di 7: quella prima');
  assert.throws(() => meterForecasts([], [], { today: 'oggi' }));
});

test('più contatori: un risultato per contatore, luce prima di gas e acqua', () => {
  const list = meterForecasts([
    reading('w1', '2026-10-01', 10, { meter_name: 'Acqua', utility_type: 'Acqua', unit: 'm³' }), reading('w2', '2026-11-01', 16, { meter_name: 'Acqua', utility_type: 'Acqua', unit: 'm³' }),
    reading('a', '2026-10-01', 100), reading('b', '2026-11-01', 400),
    reading('c', '2026-10-01', 5, { meter_name: 'Luce cantina' }), reading('d', '2026-11-01', 35, { meter_name: 'Luce cantina' }),
  ], [], { today });
  assert.deepEqual(list.map(f => f.meter), ['Luce cantina', 'Luce casa', 'Acqua']);
});
