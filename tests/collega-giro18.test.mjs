// Collegamenti del giro 18 (scelta dell'utente del 28 dicembre 2026): entrate nel Resoconto dell'anno e nella sua email, turni
// che cambiano nella Home e nell'avviso della sera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { yearIncome } from '../lib/income.mjs';
import { shiftNotes } from '../lib/shifts.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { recapLines } from '../lib/year-recap.mjs';
import { yearReport } from '../lib/year-report.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const salary = { id: 'i1', name: 'Stipendio', kind: 'salary', amount_cents: 200000, every_months: 1, starts_on: '2026-01-27', ends_on: null };
const rent = { id: 'i2', name: 'Affitto', kind: 'rent', amount_cents: 60000, every_months: 3, starts_on: '2026-02-05', ends_on: null };

test('le entrate di un anno finito: previsti, importi veri e fotovoltaico', () => {
  const sources = { incomes: [salary, rent], incomeEntries: [{ income_id: 'i1', month: '2026-12-01', amount_cents: 350000 }], solarReadings: [{ month: '2026-05-01', earned_cents: 4000 }, { month: '2025-05-01', earned_cents: 9000 }] };
  const y = yearIncome(sources, 2026, '2027-01-03', 2000000);
  assert.equal(y.total, 11 * 200000 + 350000 + 4 * 60000 + 4000);
  assert.deepEqual(y.kinds.map(k => k.kind), ['salary', 'rent', 'solar']);
  assert.equal(y.left, y.total - 2000000); assert.equal(y.share, Math.round((y.left / y.total) * 100));
});
test('nell\'anno in corso solo quello che è già arrivato, o che è segnato', () => {
  assert.equal(yearIncome({ incomes: [salary] }, 2026, '2026-03-26', 0).total, 400000, 'marzo arriva il 27');
  assert.equal(yearIncome({ incomes: [salary], incomeEntries: [{ income_id: 'i1', month: '2026-03-01', amount_cents: 210000 }] }, 2026, '2026-03-26', 0).total, 610000, 'già segnato');
  assert.equal(yearIncome({ incomes: [salary] }, 2025, '2026-03-26', 0), null, 'prima non c\'era niente');
  assert.equal(yearIncome({}, 2026, '2026-03-26', 500), null);
  assert.equal(yearIncome({ incomes: [salary] }, 2026, '2026-02-28', 500000).left, -100000);
});

const shift = (id, who, slots) => ({ id, who, starts_on: '2026-12-28', ends_on: null, slots, margin_minutes: 30 });
test('chi lavora con un turno che cambia; un orario sempre uguale non è una notizia', () => {
  const turning = shift('s1', 'Marco', ['06:00-14:00', '14:00-22:00', '22:00-06:00', '']), fixed = shift('s2', 'Anna', ['09:00-18:00', '09:00-18:00', '09:00-18:00', '09:00-18:00', '09:00-18:00', '', '']);
  assert.deepEqual(shiftNotes([turning, fixed], [], '2026-12-29').map(w => [w.title, w.sub, w.time, w.until]), [['Marco', 'day', '14:00', '22:00']]);
  assert.equal(shiftNotes([turning], [], '2026-12-30')[0].sub, 'night');
  assert.deepEqual(shiftNotes([turning], [], '2026-12-31'), [], 'è a casa');
  assert.deepEqual(shiftNotes([fixed], [{ shift_id: 's2', on_date: '2026-12-29', slot: '07:00-13:00' }], '2026-12-29').map(w => w.until), ['13:00'], 'un giorno diverso dal solito');
});
test('nella Home oggi e domani, nell\'avviso della sera domani', () => {
  const sources = { shifts: [shift('s1', 'Marco', ['06:00-14:00', '14:00-22:00', '22:00-06:00', ''])], shiftDays: [] };
  const home = homeToday(sources, '2026-12-28').filter(i => i.kind === 'work');
  assert.deepEqual(home.map(i => [i.group, i.time]), [['today', '06:00'], ['tomorrow', '14:00']]);
  assert.equal(new Set(home.map(i => i.id)).size, 2);
  const items = eveningItems(sources, '2026-12-29');
  assert.equal(eveningCopy(items, 'it').body, '22:00 Marco fa la notte, fino alle 06:00');
  for (const lang of LANGUAGES) assert.ok(!/agenda\.|[{}]/.test(eveningCopy(items, lang).body), lang);
});
test('una riga con le entrate nell\'email del resoconto, nelle sei lingue', () => {
  const report = yearReport({ bills: [{ id: 'b', amount: 100, category: 'Luce', due_date: '2026-03-01', paid_at: '2026-03-01T10:00:00Z' }] }, 2026, '2027-01-02');
  for (const lang of LANGUAGES) {
    const left = recapLines({ ...report, income: { total: 50000, left: 40000 } }, lang), short = recapLines({ ...report, income: { total: 5000, left: -5000 } }, lang);
    assert.equal(left.length, recapLines(report, lang).length + 1);
    assert.ok(![...left, ...short].some(l => /server\.|[{}]/.test(l)), lang);
  }
  assert.ok(recapLines({ ...report, income: { total: 5000, left: -5000 } }, 'it').some(l => l.includes('in meno delle uscite')));
});
