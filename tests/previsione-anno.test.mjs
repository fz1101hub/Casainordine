import test from 'node:test';
import assert from 'node:assert/strict';
import { nextYearForecast, comparableSpending, forecastChange } from '../lib/year-forecast.mjs';
import { yearReport } from '../lib/year-report.mjs';

test('previsione: tutto l\'anno prossimo, mese per mese, con utenze, storico, rate e bollette già arrivate', () => {
  const f = nextYearForecast({
    today: '2026-12-01',
    utilities: [{ id: 'u1', active: true, frequency: 'bimonthly', next_due_date: '2026-12-15', estimated_amount: 60, supplier: 'Luxe', category: 'Luce' }],
    bills: [
      // Internet ogni mese senza utenza: stima dallo storico (30 €).
      ...['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((m, i) => ({ id: `i${i}`, title: 'Fibra', supplier: 'Rete', category: 'Internet', amount: 30, due_date: `${m}-05` })),
      // Una bolletta del 2027 già arrivata.
      { id: 'x', title: 'Assicurazione', supplier: 'Assic', category: 'Assicurazione', amount: 400, due_date: '2027-03-01' },
    ],
    plans: [{ id: 'p1', title: 'Retta' }],
    installments: [{ plan_id: 'p1', due_on: '2027-09-05', amount_cents: 25000, label: 'Settembre' }, { plan_id: 'p1', due_on: '2027-10-05', amount_cents: null, label: 'Ottobre' }],
  });
  assert.equal(f.year, 2027);
  assert.equal(f.months.length, 12);
  assert.deepEqual(f.months.map(m => m.month.slice(5)), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
  assert.equal(f.parts.utilities, 6 * 6000, 'luce ogni due mesi da dicembre: 6 volte nel 2027');
  assert.equal(f.parts.estimated, 12 * 3000, 'internet ogni mese');
  assert.equal(f.parts.bills, 40000);
  assert.equal(f.parts.installments, 25000);
  assert.equal(f.unknown, 1, 'la rata senza importo non si conta e si dice');
  assert.equal(f.total, 36000 + 36000 + 40000 + 25000);
  assert.deepEqual(f.peak, { month: '2027-03', cents: 40000 + 3000 });
});

test('previsione: a gennaio guarda 24 mesi (fino a dicembre dell\'anno dopo); senza dati niente', () => {
  const f = nextYearForecast({ today: '2027-01-10', utilities: [{ id: 'u', active: true, frequency: 'monthly', next_due_date: '2027-01-20', estimated_amount: 10, supplier: 'S', category: 'Altro' }] });
  assert.equal(f.year, 2028);
  assert.equal(f.months.length, 12);
  assert.equal(f.parts.utilities, 12 * 1000);
  const empty = nextYearForecast({ today: '2026-12-01' });
  assert.equal(empty.total, 0);
  assert.equal(empty.peak, null);
});

test('previsione: confronto con bollette e rate registrate nell\'anno, non con tutte le uscite', () => {
  const report = yearReport({ bills: [{ id: 'b', category: 'Luce', amount: 100, due_date: '2026-05-01', paid_at: '2026-04-30T10:00:00Z' }],
    installments: [{ id: 'i', plan_id: 'p', paid_cents: 5000, paid_on: '2026-06-01' }], plans: [{ id: 'p', title: 'Retta' }],
    projectExpenses: [{ id: 'x', amount: 5000, paid_on: '2026-07-01' }] }, 2026, '2026-12-01');
  assert.equal(comparableSpending(report), 15000, 'i lavori non contano');
  assert.equal(forecastChange({ total: 18000 }, report), 20);
  assert.equal(forecastChange({ total: 100 }, { areas: [] }), null);
});
