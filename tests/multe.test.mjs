// Multe e verbali (scelta dell'utente del 28 dicembre 2026): lib/fines.mjs e lib/fine-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fineCharges, fineEvents, fineGroups, fineState, movedTo, normalizeFine, normalizeFinePayment, pendingFines, proposal } from '../lib/fines.mjs';
import { fineAlertCopy, processFineAlerts } from '../lib/fine-alerts.mjs';
import { spendingForecast } from '../lib/spending-forecast.mjs';
import { yearReport } from '../lib/year-report.mjs';
import { budgetPlanned } from '../lib/planned-costs.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const today = '2026-12-28';
const fine = patch => ({ id: 'f1', user_id: 'u', home_id: 'h', authority: 'Comune di Milano', kind: 'speed', number: 'V/1', vehicle: 'Panda', driver: '', happened_on: '2026-12-01', received_on: '2026-12-26', full_cents: 17300, reduced_cents: 12110, reduced_by: '2026-12-31', pay_by: '2027-02-24', judge_by: '2027-01-25', prefect_by: '2027-02-24', driver_by: '2027-02-24', driver_sent_on: null, points: 3, appeal: '', appealed_on: null, appeal_result: '', paid_on: null, paid_cents: null, remind: true, ...patch });

test('le date proposte: si conta dal giorno dopo l\'arrivo', () => {
  assert.deepEqual(proposal({ received_on: '2026-12-26', full: '173', points: 3 }), { reduced: 121.1, reduced_by: '2026-12-31', pay_by: '2027-02-24', judge_by: '2027-01-25', prefect_by: '2027-02-24', driver_by: '2027-02-24' });
  const none = proposal({ received_on: '2026-12-26', full: '', points: 0 }); assert.equal(none.reduced, ''); assert.equal(none.driver_by, ''); assert.equal(proposal({ received_on: '' }), null);
});
test('l\'ultimo giorno festivo si sposta: domenica, feste, Pasquetta, San Francesco dal 2026', () => {
  assert.equal(movedTo('2026-12-25'), '2026-12-28', 'Natale, Santo Stefano, domenica'); assert.equal(movedTo('2027-03-29'), '2027-03-30', 'Pasquetta'); assert.equal(movedTo('2027-10-04'), '2027-10-05'); assert.equal(movedTo('2025-10-04'), null, 'prima era un sabato normale'); assert.equal(movedTo('2026-12-30'), null); assert.equal(movedTo(''), null);
});
test('a che punto è: sconto, intero, scaduta, ricorso, pagata', () => {
  assert.deepEqual([fineState(fine(), today).state, fineState(fine(), today).pay, fineState(fine(), today).days], ['reduced', 12110, 3]);
  assert.deepEqual([fineState(fine(), '2027-01-01').state, fineState(fine(), '2027-01-01').pay], ['full', 17300]);
  assert.equal(fineState(fine(), '2027-02-25').state, 'late'); assert.equal(fineState(fine({ appeal: 'judge', appealed_on: today }), '2027-03-01').state, 'appeal');
  assert.equal(fineState(fine({ appeal: 'judge', appealed_on: today, appeal_result: 'won' }), '2027-03-01').driver, null); assert.equal(fineState(fine({ appeal: 'judge', appealed_on: today, appeal_result: 'lost' }), '2027-01-01').state, 'full');
  const paid = fineState(fine({ paid_on: today, paid_cents: 12110 }), today); assert.equal(paid.state, 'paid'); assert.equal(paid.driver.by, '2027-02-24', 'pagare non basta: chi guidava va comunicato lo stesso');
  assert.equal(fineState(fine({ happened_on: '2026-08-01' }), today).tooLate, true); assert.equal(fineState(fine({ happened_on: '2026-09-27' }), today).tooLate, false, 'novanta giorni giusti');
});
test('in ordine di urgenza, con il totale e i punti di ognuno', () => {
  const g = fineGroups([fine({ id: 'a', driver: 'Anna' }), fine({ id: 'b', reduced_cents: null, reduced_by: null, pay_by: '2026-12-29', driver_by: null, points: 0 }), fine({ id: 'c', paid_on: today, paid_cents: 100, driver_sent_on: today, driver: 'Anna' }), fine({ id: 'd', appeal: 'prefect', appealed_on: today, driver_by: null, points: 0 })], today);
  assert.deepEqual(g.todo.map(x => x.fine.id), ['b', 'a', 'd']); assert.deepEqual(g.done.map(x => x.fine.id), ['c']); assert.equal(g.due, 17300 + 12110); assert.equal(g.points.get('Anna'), 6);
});
test('nell\'Agenda le scadenze, e quelle passate restano', () => {
  assert.deepEqual(fineEvents([fine()], today, '2027-03-01', today).map(e => [e.sub, e.date]), [['reduced', '2026-12-31'], ['pay', '2027-02-24'], ['driver', '2027-02-24']]);
  assert.deepEqual(fineEvents([fine()], '2027-03-01', '2027-03-31', '2027-03-01').map(e => e.sub), ['pay', 'driver']); assert.deepEqual(fineEvents([fine({ paid_on: today, paid_cents: 1, driver_sent_on: today })], today, '2027-03-01', today), []);
  assert.deepEqual(agendaItems({ fines: [fine()] }, { from: today, to: '2027-01-05', today }).map(i => [i.kind, i.tab, i.cents]), [['fine', 'vehicles', 12110]]);
});
test('gli avvisi: due giorni prima e l\'ultimo giorno dello sconto, poi una settimana e un giorno prima', () => {
  const at = (day, patch) => pendingFines([fine(patch)], day).map(x => `${x.what} ${x.event_date} ${x.days}`);
  assert.deepEqual(at(today), []); assert.deepEqual(at('2026-12-29'), ['reduced 2026-12-29 2']); assert.deepEqual(at('2026-12-30'), ['reduced 2026-12-29 1'], 'un giro saltato si recupera, con la stessa data'); assert.deepEqual(at('2026-12-31'), ['reduced 2026-12-31 0']);
  assert.deepEqual(at('2027-02-14'), ['driver 2027-02-14 10']); assert.deepEqual(at('2027-02-17', { driver_sent_on: today }), ['pay 2027-02-17 7']); assert.deepEqual(at('2027-02-23', { driver_sent_on: today }), ['pay 2027-02-23 1']); assert.deepEqual(at('2027-02-25'), []);
  assert.deepEqual(at('2026-12-29', { remind: false }), []); assert.deepEqual(at('2027-02-17', { paid_on: today, paid_cents: 1, driver_sent_on: today }), []);
});
test('il testo dell\'avviso nelle sei lingue', () => {
  const mine = fineAlertCopy({ authority: 'Comune di Milano', vehicle: 'Panda', what: 'reduced', date: '2026-12-31', days: 0, cents: 12110 }); assert.equal(mine.title, 'Multa: lo sconto sta per finire. Comune di Milano'); assert.equal(mine.body.replace(/\s/g, ' '), '121,10 € · ultimo giorno: oggi · Panda');
  for (const lang of LANGUAGES) for (const what of ['reduced', 'pay', 'driver']) for (const days of [0, 1, 5]) { const c = fineAlertCopy({ authority: 'X', what, date: '2026-12-31', days, cents: 0 }, lang); assert.ok(!/server\.|[{}]/.test(c.title + c.body), lang); }
  assert.throws(() => fineAlertCopy({ authority: '', what: 'pay', days: 1 }), TypeError);
});
test('senza la tabella non succede niente; un altro errore si annota', async () => {
  const admin = code => ({ from: () => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? ok => Promise.resolve({ data: null, error: { code, message: 'x' } }).then(ok) : () => q) }); return q; } });
  const counts = { errors: [] }; await processFineAlerts(admin('42P01'), today, counts); assert.deepEqual(counts.errors, []); await processFineAlerts(admin('500'), today, counts); assert.equal(counts.errors.length, 1);
});
test('nelle uscite: da pagare nella previsione, pagata nel resoconto e nel budget, una volta sola', () => {
  const forecast = spendingForecast({ fines: [fine()], months: 6, today }); assert.equal(forecast.months[0].bills, 12110); assert.equal(forecast.total, 12110);
  assert.equal(spendingForecast({ fines: [fine()], bills: [{ id: 'b', title: 'Comune di Milano', amount: 121.1, due_date: '2026-12-31' }], months: 6, today }).total, 12110, 'c\'è già la bolletta');
  const paid = fine({ paid_on: '2026-12-27', paid_cents: 12110 }); assert.deepEqual(yearReport({ fines: [paid] }, 2026, today).areas.map(a => [a.area, a.cents]), [['fines', 12110]]); assert.equal(yearReport({ fines: [fine()] }, 2026, today).total, 0, 'non ancora pagata');
  assert.equal(budgetPlanned({ fines: [paid] }, [], '2026-12', today).fines, 121.1); assert.equal(budgetPlanned({ fines: [fine()] }, [], '2026-12', today).fines, 0);
  assert.equal(fineCharges([fine()], '2027-03-10')[0].date, '2027-03-10', 'scaduta: da pagare subito');
});
test('i controlli prima di salvare', () => {
  const form = { authority: ' Comune  di Milano ', kind: 'speed', happened_on: '2026-12-01', received_on: '2026-12-26', full: '173', reduced: '121,10', reduced_by: '2026-12-31', pay_by: '2027-02-24', points: '3' };
  const ok = normalizeFine(form, { today }).value; assert.equal(ok.authority, 'Comune di Milano'); assert.equal(ok.reduced_cents, 12110); assert.equal(ok.points, 3); assert.equal(ok.driver_by, null);
  const bare = normalizeFine({ ...form, reduced: '' }, { today }).value; assert.equal(bare.reduced_cents, null); assert.equal(bare.reduced_by, null, 'senza importo scontato non c\'è nemmeno la data');
  for (const [patch, error] of [[{ authority: ' ' }, 'authority'], [{ full: '0' }, 'amount'], [{ received_on: '2027-01-02' }, 'date'], [{ received_on: '2026-11-30' }, 'received'], [{ pay_by: '' }, 'payBy'], [{ reduced: '200' }, 'reduced'], [{ reduced_by: '2027-03-01' }, 'reduced'], [{ points: 40 }, 'points']]) assert.equal(normalizeFine({ ...form, ...patch }, { today }).error, `fines.error.${error}`);
  assert.deepEqual(normalizeFinePayment({ amount: '121.10', on: '2026-12-27' }, fine(), { today }), { value: { paid_on: '2026-12-27', paid_cents: 12110 } }); assert.ok(normalizeFinePayment({ amount: '1', on: '2026-12-29' }, fine(), { today }).error);
});
