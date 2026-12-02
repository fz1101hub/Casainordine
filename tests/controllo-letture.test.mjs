// Controllo di una lettura del contatore prima di salvarla (lib/meter-check.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReading, METER_CHECK } from '../lib/meter-check.mjs';

const r = (id, on, value, extra = {}) => ({ id, meter_name: 'Luce casa', unit: 'kWh', read_on: on, read_value: value, ...extra });
// 6 kWh al giorno: 1000 il 1° ottobre, 1360 il 30 novembre.
const history = [r('a', '2026-10-01', 1000), r('b', '2026-11-30', 1360)];
const today = '2026-12-10';
const candidate = (value, on = '2026-12-10', extra = {}) => ({ meter_name: 'Luce casa', unit: 'kWh', read_value: value, read_on: on, ...extra });

test('lettura normale: nessun problema', () => {
  assert.equal(checkReading(history, candidate(1420), { today }), null, '60 kWh in 10 giorni, come di solito');
  assert.equal(checkReading(history, candidate(1500), { today }), null, 'più del solito ma non tre volte tanto');
  assert.equal(checkReading([], candidate(5), { today }), null, 'prima lettura');
  assert.equal(checkReading(history, candidate('x'), { today }), null);
});

test('una cifra in più: molto più alta del solito, con il valore atteso', () => {
  const result = checkReading(history, candidate(14200), { today });
  assert.equal(result.issue, 'high');
  assert.equal(result.expected, 1420);
  assert.equal(result.previous.id, 'b');
  assert.equal(result.rate, 6);
  assert.equal(METER_CHECK.factor, 3);
});

test('più bassa della precedente, più alta della successiva, stesso giorno, data futura', () => {
  assert.equal(checkReading(history, candidate(136), { today }).issue, 'lower');
  assert.equal(checkReading(history, candidate(136), { today }).previous.read_on, '2026-11-30');
  const past = checkReading(history, candidate(1500, '2026-11-01'), { today });
  assert.equal(past.issue, 'higherThanNext');
  assert.equal(past.next.id, 'b');
  assert.equal(checkReading(history, candidate(1360, '2026-11-30'), { today }).issue, 'sameDay');
  assert.equal(checkReading(history, candidate(1400, '2026-12-20'), { today }).issue, 'future');
});

test('altri contatori e unità non contano; nome senza differenze di maiuscole', () => {
  const others = [...history, r('g', '2026-11-30', 99999, { meter_name: 'Gas', unit: 'Smc' })];
  assert.equal(checkReading(others, candidate(1420), { today }), null);
  assert.equal(checkReading(history, candidate(136, '2026-12-10', { meter_name: ' luce CASA ' }), { today }).issue, 'lower');
  assert.equal(checkReading(history, candidate(136, '2026-12-10', { unit: 'Smc' }), { today }), null);
});

test('storia troppo corta per dire «del solito»: solo i controlli certi', () => {
  const short = [r('a', '2026-11-28', 1000), r('b', '2026-11-30', 1010)];
  assert.equal(checkReading(short, candidate(99999), { today }), null, 'due giorni soltanto: niente media');
  // Consumo quasi nullo: serve comunque una differenza di almeno 20 unità per avvisare.
  const flat = [r('a', '2026-10-01', 500), r('b', '2026-11-30', 500)];
  assert.equal(checkReading(flat, candidate(510), { today }), null);
  assert.equal(checkReading(flat, candidate(530), { today }).issue, 'high');
});
