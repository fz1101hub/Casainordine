// Piano per le emergenze (scelta dell'utente del 28 dicembre 2026): lib/safety.mjs e lib/safety-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KIT, KIT_KINDS, OPTIONAL, SCENARIOS, checkOn, itemState, kitEvents, kitView, litres, normalizeItem, normalizePlan, pendingKit, planGaps } from '../lib/safety.mjs';
import { kitAlertCopy, processKitAlerts } from '../lib/safety-alerts.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';

const TODAY = '2027-01-10', item = more => ({ id: 'i1', user_id: 'u', home_id: 'h', kind: 'water', name: 'Acqua', qty: '', place: '', expires_on: null, ready: true, remind: true, ...more }), plan = more => ({ id: 'p1', user_id: 'u', home_id: 'h', checked_on: null, remind: true, ...more });

test('ogni voce del kit e ogni caso ha i suoi testi, in tutte le lingue', () => {
  for (const lang of LANGUAGES) { for (const k of KIT_KINDS) assert.ok(!translate(lang, `safety.kind.${k}`).startsWith('safety.'), k); for (const k of KIT) assert.ok(!translate(lang, `safety.hint.${k}`, { litres: 9, limit: 1 }).match(/safety\.|[{}]/), k); for (const s of SCENARIOS) assert.ok(!translate(lang, `safety.do.${s}`).startsWith('safety.') && !translate(lang, `safety.case.${s}`).startsWith('safety.'), s); assert.match(translate(lang, 'safety.do.gas'), /112/); }
});
test('l\'acqua: tre litri al giorno a testa, per tre giorni', () => { assert.equal(litres(4), 36); assert.equal(litres(null), 9); assert.equal(litres(99), 180); });
test('il kit: prima quello che chiede qualcosa, poi quello che è a posto', () => {
  const rows = [item({ id: 'a', name: 'Coperte', kind: 'blanket' }), item({ id: 'b', expires_on: '2027-02-05' }), item({ id: 'c', name: 'Tonno', kind: 'food', expires_on: '2027-01-09' }), item({ id: 'd', name: 'Radio', kind: 'radio', ready: false }), item({ id: 'e', name: 'Pannolini', kind: 'babies' }), item({ id: 'f', name: 'Corda', kind: 'other' })];
  const v = kitView(rows, TODAY); assert.deepEqual(v.rows.map(r => `${r.item.id} ${r.state}`), ['c expired', 'd missing', 'b soon', 'a ok', 'f ok', 'e ok']);
  assert.equal(v.needed, KIT.length - OPTIONAL.length); assert.equal(v.ready, 2, 'acqua e coperte: lo scaduto, quello da procurare e i pannolini non contano'); assert.ok(!v.missing.includes('radio') && v.missing.includes('torch') && v.missing.includes('pets')); assert.deepEqual(kitView([], TODAY).missing, [...KIT]);
  assert.equal(itemState(item({ expires_on: TODAY }), TODAY), 'soon', 'oggi si usa ancora'); assert.equal(itemState(item({ ready: false, expires_on: '2020-01-01' }), TODAY), 'missing');
});
test('il piano: che cosa manca, e il controllo dopo sei mesi', () => {
  assert.deepEqual(planGaps(null), ['meet_near', 'contact_phone', 'gas_off', 'water_off', 'power_off']); assert.deepEqual(planGaps({ meet_near: 'x', contact_phone: '1', gas_off: 'x', water_off: ' ', power_off: 'x' }), ['water_off']);
  assert.equal(checkOn(plan({ checked_on: '2026-08-31' })), '2027-02-28'); assert.equal(checkOn(plan({ checked_on: '2027-01-10' })), '2027-07-10'); assert.equal(checkOn(plan()), null); assert.equal(checkOn(null), null);
});
test('in agenda: le cose dello stesso giorno insieme, e il controllo', () => {
  const tr = (k, p) => translate('it', k, p), safetyPlans = [plan({ checked_on: '2026-07-20' })], safetyItems = [item({ id: 'b', name: 'Tonno', expires_on: '2027-01-15' }), item({ id: 'a', expires_on: '2027-01-15' }), item({ id: 'c', name: 'Pile', expires_on: '2027-01-05' }), item({ id: 'd', name: 'Radio', ready: false, expires_on: '2027-01-15' })];
  assert.deepEqual(agendaItems({ safetyPlans, safetyItems }, { today: TODAY, from: TODAY, to: '2027-02-10' }).map(i => [agendaTitle(i, tr), i.date, i.late || false, i.tab]), [['Nel kit scade: Pile', '2027-01-05', true, 'sos'], ['Nel kit scade: Acqua, Tonno', '2027-01-15', false, 'sos'], ['Ricontrollare kit e piano per le emergenze', '2027-01-20', false, 'sos']]);
  assert.deepEqual(kitEvents([plan({ checked_on: '2026-07-20', remind: false })], [], '2027-01-01', '2027-12-31'), [], 'senza promemoria');
});
test('gli avvisi: insieme per casa, due settimane prima e il giorno prima', async () => {
  const items = [item({ expires_on: '2027-01-24' }), item({ id: 'i2', name: 'Tonno', expires_on: '2027-01-24' }), item({ id: 'i3', home_id: 'altra', name: 'Pile', expires_on: '2027-01-11' }), item({ id: 'i4', home_id: null, name: 'Mia', expires_on: '2027-01-24', remind: false })];
  const out = pendingKit([plan({ checked_on: '2026-07-10' })], items, TODAY); assert.deepEqual(out.map(x => [x.home_id, x.what, x.names, x.days, x.event_date]), [['h', 'check', '', 0, TODAY], ['h', 'expires', 'Acqua, Tonno', 14, TODAY], ['altra', 'expires', 'Pile', 1, '2027-01-11']]);
  assert.deepEqual(pendingKit([plan({ checked_on: '2026-07-11' })], [], TODAY), [], 'il controllo solo nel suo giorno');
  assert.deepEqual(kitAlertCopy({ what: 'expires', names: 'Acqua', date: '2027-01-11', days: 1 }), { title: 'Nel kit per le emergenze scade: Acqua', body: 'scade domani' });
  for (const lang of LANGUAGES) for (const s of [{ what: 'check' }, ...[0, 1, 9].map(days => ({ what: 'expires', names: 'X', date: '2027-01-24', days }))]) { const c = kitAlertCopy(s, lang); assert.ok(c.body && !/server\.|[{}]/.test(c.title + c.body), lang); }
  assert.throws(() => kitAlertCopy({ what: 'expires', names: '', days: 1 }), TypeError);
  const admin = code => ({ from: () => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? ok => Promise.resolve({ data: null, error: { code, message: 'x' } }).then(ok) : () => q) }); return q; } }), counts = { errors: [] };
  await processKitAlerts(admin('42P01'), TODAY, counts); assert.deepEqual(counts.errors, []); await processKitAlerts(admin('500'), TODAY, counts); assert.equal(counts.errors.length, 1);
});
test('i controlli prima di salvare', () => {
  const ok = normalizePlan({ meet_near: ' Davanti  all\'edicola ', people: '4', contact_phone: '+39 333 123 4567', helpers: 'Nonna: Marco\n\n\n\nLuca: Anna' }).value; assert.deepEqual([ok.meet_near, ok.people, ok.helpers, ok.remind], ['Davanti all\'edicola', 4, 'Nonna: Marco\n\nLuca: Anna', true]); assert.equal(normalizePlan({}).value.people, null);
  for (const [bad, error] of [[{ people: 0 }, 'people'], [{ people: '2.5' }, 'people'], [{ people: 21 }, 'people'], [{ contact_phone: 'chiamami' }, 'phone']]) assert.equal(normalizePlan(bad).error, `safety.error.${error}`);
  assert.equal(normalizeItem({ name: ' ' }).error, 'safety.error.name'); assert.equal(normalizeItem({ name: 'x', expires_on: '2027-02-30' }).error, 'safety.error.date'); assert.deepEqual(normalizeItem({ name: ' Pile ', kind: 'boh', ready: false }).value, { kind: 'other', name: 'Pile', qty: '', place: '', expires_on: null, ready: false, notes: '', remind: true });
});
