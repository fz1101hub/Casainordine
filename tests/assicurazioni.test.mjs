// Assicurazioni e sinistri (lib/policies.mjs, lib/policy-alerts.mjs; migrate_v112).
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimState, nextExpiry, normalizeClaim, normalizePolicy, pendingPolicies, policyCharges, policyEvents, policyState, policySummary, renewal, yearlyPremium } from '../lib/policies.mjs';
import { policyAlertCopy, processPolicyAlerts } from '../lib/policy-alerts.mjs';
import { alreadyListed, budgetPlanned, recurringCharges } from '../lib/planned-costs.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';

const TODAY = '2027-06-15';
const car = (extra = {}) => ({ id: 'a', user_id: 'u', home_id: 'h', name: 'Panda', kind: 'car', company: 'Alfa', premium_cents: 52000, pay_months: 12, expires_on: '2027-07-10', auto_renew: false, notice_days: 0, remind_days: 30, ended_on: null, claim_phone: '800 123456', created_at: '2026-07-01T10:00:00Z', ...extra });
const home = extra => car({ id: 'b', name: 'Casa', kind: 'home', company: '', auto_renew: true, notice_days: 60, expires_on: '2026-09-01', premium_cents: 10000, pay_months: 6, ...extra });
const claim = extra => ({ id: 'c', policy_id: 'a', what: 'Tamponamento', happened_on: '2027-06-13', status: 'todo', next_step: '', next_on: null, ...extra });

test('la prossima scadenza e com\'è adesso', () => {
  assert.equal(nextExpiry(home(), TODAY), '2027-09-01'); assert.equal(nextExpiry(home({ expires_on: '2020-02-29' }), '2023-03-01'), '2024-02-29'); assert.equal(nextExpiry(car({ expires_on: '2027-06-01' }), TODAY), '2027-06-01');
  assert.deepEqual(policyState(car(), TODAY), { state: 'soon', expires: '2027-07-10', days: 25, deadline: null, covered: null }); assert.equal(policyState(car({ expires_on: '2027-07-16' }), TODAY).state, 'ok');
  assert.deepEqual(policyState(car({ expires_on: '2027-05-31' }), TODAY), { state: 'grace', expires: '2027-05-31', days: -15, deadline: null, covered: '2027-06-15' }, 'il quindicesimo giorno copre ancora');
  assert.equal(policyState(car({ expires_on: '2027-05-30' }), TODAY).state, 'expired'); assert.equal(policyState(car({ kind: 'travel', expires_on: '2027-06-14' }), TODAY).state, 'expired', 'i quindici giorni solo per l\'RC auto');
  const h = policyState(home(), TODAY); assert.deepEqual([h.state, h.deadline], ['soon', '2027-07-03']); assert.equal(policyState(home(), '2027-07-04').state, 'ok', 'passato il termine non c\'è niente da fare'); assert.equal(policyState(car({ ended_on: '2027-01-01' }), TODAY).state, 'ended');
});
test('in ordine di scadenza, e quanto costano', () => {
  const s = policySummary([home(), car(), car({ id: 'z', ended_on: '2026-01-01' })], TODAY); assert.deepEqual(s.active.map(x => x.policy.id), ['a', 'b']); assert.equal(s.ended.length, 1); assert.equal(yearlyPremium(home()), 20000); assert.equal(s.yearly, 72000);
  assert.deepEqual(renewal(car(), TODAY), { expires_on: '2028-07-10', premium: 520 }); assert.equal(renewal(car({ expires_on: '2025-01-31' }), TODAY).expires_on, '2028-01-31');
});
test('sinistri: i tre giorni e da quanto si aspetta', () => {
  assert.deepEqual(claimState(claim(), TODAY), { open: true, reportBy: '2027-06-16', late: false, waiting: 2 }); assert.equal(claimState(claim({ happened_on: '2027-06-11' }), TODAY).late, true); assert.deepEqual([claimState(claim({ status: 'survey', reported_on: '2027-06-01' }), TODAY).waiting, claimState(claim({ status: 'paid' }), TODAY).open], [14, false]);
});
test('i premi fra le uscite previste, una volta sola', () => {
  const days = (p, from = '2026-01-01', to = '2028-12-31') => policyCharges([p], from, to).map(x => [x.date, x.cents]);
  assert.deepEqual(days(car({ created_at: '2026-08-01T10:00:00Z' })), [['2027-07-10', 52000], ['2028-07-10', 52000]], 'non prima di averla segnata'); assert.equal(days(car()).length, 3); assert.deepEqual(days(home({ created_at: '2026-09-01T00:00:00Z' }), '2026-01-01', '2027-04-01'), [['2026-09-01', 10000], ['2027-03-01', 10000]]);
  assert.deepEqual(days(car({ old_premium_cents: 50000, premium_changed_on: '2027-08-01' }), '2027-01-01'), [['2027-07-10', 50000], ['2028-07-10', 52000]]); assert.deepEqual(days(car({ ended_on: '2027-12-31' }), '2027-01-01'), [['2027-07-10', 52000]]); assert.deepEqual(days(car({ premium_cents: 0 })), []);
  const charge = policyCharges([car()], '2027-07-01', '2027-07-31')[0]; assert.ok(alreadyListed(charge, [{ label: 'Assicurazione auto', cents: 50000, date: '2027-07-08' }])); assert.ok(!alreadyListed(charge, [{ label: 'Meccanico', cents: 52000, date: '2027-07-08' }]));
  assert.deepEqual(recurringCharges({ policies: [car()], subscriptions: [{ id: 's', name: 'Netflix', price_cents: 1300, every_months: 1, renews_on: '2027-07-01', created_at: '2027-01-01T00:00:00Z' }] }, '2027-07-01', '2027-07-31').map(x => x.label), ['Netflix', 'Panda']);
  assert.equal(budgetPlanned({ policies: [car()] }, [], '2027-07', '2027-07-20').policies, 520);
});
test('Agenda e Home', () => {
  const claims = [claim(), claim({ id: 'd', status: 'survey', what: 'Vetro rotto', next_step: 'Viene il perito', next_on: '2027-06-18' }), claim({ id: 'e', status: 'paid', next_on: '2027-06-18' })];
  assert.deepEqual(policyEvents([car(), home()], claims, TODAY, '2027-12-31', TODAY).map(e => [e.sub, e.date, e.title]), [['expires', '2027-07-10', 'Panda'], ['renews', '2027-09-01', 'Casa'], ['notice', '2027-07-03', 'Casa'], ['report', '2027-06-16', 'Tamponamento'], ['step', '2027-06-18', 'Viene il perito']]);
  const items = agendaItems({ policies: [car({ expires_on: '2027-06-10' })], claims }, { from: TODAY, to: '2027-06-30', today: TODAY }).filter(i => i.kind === 'policy'); assert.deepEqual(items.map(i => [i.sub, i.late, i.tab]), [['expires', true, 'contracts'], ['report', false, 'contracts'], ['step', false, 'contracts']]);
  assert.deepEqual(homeToday({ policies: [car({ expires_on: '2027-06-10' })], claims }, TODAY).map(i => [i.group, i.sub]), [['late', 'expires'], ['tomorrow', 'report'], ['soon', 'step']]); assert.deepEqual(policyEvents([car({ ended_on: '2027-01-01' })], claims, TODAY, '2027-12-31', TODAY), []);
});
test('avvisi: scadenza, disdetta, RC auto scaduta, denuncia, prossimo passo', () => {
  const what = (p, c, day) => pendingPolicies(p, c, day).map(d => [d.what, d.date, d.event_date, d.days]);
  assert.deepEqual(what([car()], [], '2027-06-10'), [['expires', '2027-07-10', '2027-06-10', 30]]); assert.deepEqual(what([car()], [], '2027-06-20'), [['expires', '2027-07-10', '2027-06-10', 20]], 'lo stesso avviso'); assert.deepEqual(what([car()], [], '2027-07-09'), [['expires', '2027-07-10', '2027-07-10', 1]]); assert.deepEqual(what([car()], [], '2027-06-09'), []);
  assert.deepEqual(what([car()], [], '2027-07-11'), [['grace', '2027-07-25', '2027-07-11', 14]]); assert.deepEqual(what([car()], [], '2027-07-12'), [], 'una volta sola'); assert.deepEqual(what([car({ remind_days: null })], [], '2027-07-09'), []);
  assert.deepEqual(what([home()], [], TODAY), [['notice', '2027-07-03', '2027-06-03', 18]]); assert.deepEqual(what([home()], [], '2027-07-04'), [], 'il prossimo termine è fra un anno'); assert.deepEqual(what([home({ notice_days: 0 })], [], '2027-08-10'), [['renews', '2027-09-01', '2027-08-02', 22]]);
  assert.deepEqual(what([car({ expires_on: '2028-01-01' })], [claim()], TODAY), [['report', '2027-06-16', '2027-06-16', 1]]); assert.deepEqual(what([car({ expires_on: '2028-01-01' })], [claim({ status: 'reported', next_on: '2027-06-16' })], TODAY), [['step', '2027-06-16', '2027-06-16', 1]]);
});
test('testo degli avvisi nelle sei lingue, e invio', async () => {
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) for (const what of ['expires', 'renews', 'notice', 'grace', 'report', 'step']) { const copy = policyAlertCopy({ name: 'Panda', claim: 'Tamponamento', step: 'Perito', phone: '800 1', what, date: '2027-06-16', expires: '2027-09-01', days: 1 }, lang); assert.ok(copy.title && copy.body && !/server\.policy|\{/.test(copy.title + copy.body), `${lang} ${what}`); }
  assert.equal(policyAlertCopy({ name: 'Casa', what: 'notice', date: '2027-07-03', expires: '2027-09-01', days: 18 }).body, 'Entro il 3 lug 2027 · altrimenti si rinnova il 1 set 2027'); assert.throws(() => policyAlertCopy({ name: '', what: 'expires', days: 1 })); assert.throws(() => policyAlertCopy({ name: 'x', what: 'boh', days: 1 }));
  assert.equal(pushKindAllowed({ push_policies: false }, 'policy'), false); assert.equal(pushKindAllowed({}, 'policy'), true);
  const counts = { errors: [] }, admin = { from: () => { const q = new Proxy({}, { get: (_, name) => (name === 'then' ? (ok, no) => Promise.resolve({ data: null, error: { code: '42P01', message: 'manca' } }).then(ok, no) : () => q) }); return q; } };
  await processPolicyAlerts(admin, TODAY, counts); assert.deepEqual(counts.errors, [], 'senza la tabella non è un errore');
});
test('controlli prima di salvare', () => {
  const ok = { name: ' Panda ', kind: 'car', premium: '520,50', limit: '6450000', deductible: '', expires_on: '2027-07-10', auto_renew: true, notice_days: 60, remind_days: 30 }, v = normalizePolicy(ok).value;
  assert.deepEqual([v.name, v.premium_cents, v.limit_cents, v.deductible_cents, v.auto_renew, v.notice_days], ['Panda', 52050, 645000000, null, false, 0], 'l\'RC auto non si rinnova da sola'); assert.deepEqual([normalizePolicy({ ...ok, kind: 'home' }).value.auto_renew, normalizePolicy({ ...ok, kind: 'home' }).value.notice_days, normalizePolicy({ ...ok, remind_days: '' }).value.remind_days, normalizePolicy({ ...ok, premium: '' }).value.premium_cents], [true, 60, null, 0]);
  for (const [bad, error] of [[{ name: '' }, 'name'], [{ premium: '-1' }, 'amount'], [{ limit: 'x' }, 'amount'], [{ expires_on: '2027-02-30' }, 'date'], [{ claim_phone: 'boh' }, 'phone'], [{ claim_email: 'boh' }, 'email']]) assert.equal(normalizePolicy({ ...ok, ...bad }).error, `policy.error.${error}`);
  const c = { what: 'Perdita', happened_on: '2027-06-10', status: 'todo', reported_on: '2027-06-11', next_step: 'Perito', next_on: '2027-06-20', asked: '300', paid: '200' };
  const open = normalizeClaim(c, { today: TODAY }).value; assert.deepEqual([open.reported_on, open.next_on, open.asked_cents, open.paid_cents, open.closed_on], [null, '2027-06-20', 30000, null, null]);
  const paid = normalizeClaim({ ...c, status: 'paid' }, { today: TODAY }).value; assert.deepEqual([paid.reported_on, paid.next_step, paid.next_on, paid.paid_cents, paid.closed_on], ['2027-06-11', '', null, 20000, TODAY]);
  for (const [bad, error] of [[{ what: ' ' }, 'what'], [{ happened_on: '2027-06-16' }, 'date'], [{ status: 'reported', reported_on: '2027-06-01' }, 'reported'], [{ asked: '-3' }, 'amount']]) assert.equal(normalizeClaim({ ...c, ...bad }, { today: TODAY }).error, `policy.error.${error}`);
});
