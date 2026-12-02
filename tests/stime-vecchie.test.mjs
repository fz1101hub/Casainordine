// Stime vecchie da sistemare (lib/stale-estimates.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { staleEstimates, staleSummary, STALE } from '../lib/stale-estimates.mjs';

const estimate = (id, due, extra = {}) => ({ id, title: `Luce · Enel ${id}`, supplier: 'Enel', category: 'Luce', amount: 60, due_date: due, paid_at: null, is_estimate: true, source: 'recurring', utility_id: 'u1', ...extra });
const real = (id, due, extra = {}) => ({ id, title: 'Luce', supplier: 'Enel Energia', category: 'Luce', amount: 72.4, due_date: due, paid_at: null, is_estimate: false, source: 'document', ...extra });

test('solo stime non pagate con la scadenza passata da più di 7 giorni, dalla più vecchia', () => {
  assert.equal(STALE.graceDays, 7);
  const rows = staleEstimates([
    estimate('a', '2026-11-24'), // 7 giorni: non ancora
    estimate('b', '2026-11-23'), // 8 giorni
    estimate('c', '2026-10-10'),
    estimate('d', '2026-10-01', { paid_at: '2026-10-02T10:00:00Z' }),
    real('r', '2026-09-01'),
    estimate('e', 'domani'),
  ], { today: '2026-12-01' });
  assert.deepEqual(rows.map(r => [r.estimate.id, r.late]), [['c', 52], ['b', 8]]);
  assert.throws(() => staleEstimates([], { today: 'oggi' }));
});

test('bolletta vera che la sostituisce: la più vicina, secondo la frequenza dell’utenza', () => {
  const bills = [estimate('e', '2026-11-10'), real('lontana', '2026-11-19'), real('vicina', '2026-11-13'), real('gas', '2026-11-11', { category: 'Gas', supplier: 'Eni' })];
  const monthly = new Map([['u1', 'monthly']]);
  assert.equal(staleEstimates(bills, { today: '2026-12-01', frequencies: monthly })[0].replacement.id, 'vicina');
  // Mensile: 10 giorni; la bolletta a 12 giorni non conta.
  assert.equal(staleEstimates([bills[0], real('x', '2026-11-22')], { today: '2026-12-01', frequencies: monthly })[0].replacement, null);
  // Bimestrale: 20 giorni.
  assert.equal(staleEstimates([bills[0], real('x', '2026-11-22')], { today: '2026-12-01', frequencies: new Map([['u1', 'bimonthly']]) })[0].replacement.id, 'x');
});

test('riepilogo: quante, quanto in tutto (senza errori di arrotondamento) e quante già sostituite', () => {
  const rows = staleEstimates([estimate('a', '2026-10-01', { amount: 0.1 }), estimate('b', '2026-10-02', { amount: 0.2 }), real('r', '2026-10-03', { utility_id: 'u1' })], { today: '2026-12-01' });
  assert.deepEqual(staleSummary(rows), { count: 2, amount: 0.3, replaced: 2 });
  assert.deepEqual(staleSummary([]), { count: 0, amount: 0, replaced: 0 });
});
