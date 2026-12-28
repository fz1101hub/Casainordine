// Colori, materiali e ricambi (scelta dell'utente del 28 dicembre 2026): lib/materials.mjs e lib/material-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { materialEvents, materialPlaces, materialSpec, nextChange, normalizeMaterial, pendingMaterials, shoppingTitle } from '../lib/materials.mjs';
import { materialAlertCopy, processMaterialAlerts } from '../lib/material-alerts.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { LANGUAGES } from '../lib/i18n-core.mjs';

const today = '2026-12-28', filter = patch => ({ id: 'f', user_id: 'u', home_id: 'h', place: 'Cappa', kind: 'filter', name: 'Filtro a carboni', brand: 'Alfa', code: 'FC-60', spec: '', change_months: 6, changed_on: '2026-07-01', remind: true, ...patch });

test('quando si cambia la prossima volta, anche a fine mese', () => {
  assert.deepEqual(nextChange(filter(), today), { on: '2027-01-01', days: 4 }); assert.equal(nextChange(filter({ changed_on: '2026-08-31' }), today).on, '2027-02-28'); assert.equal(nextChange(filter({ change_months: null }), today), null);
});
test('stanza per stanza; marca, codice e misura per ricomprarlo', () => {
  const rows = [filter({ id: 'a', place: 'Bagno', kind: 'tile', name: 'Piastrelle' }), filter({ id: 'b', place: 'bagno ', kind: 'bulb', name: 'Specchio' }), filter()]; assert.deepEqual(materialPlaces(rows).map(p => [p.place, p.rows.map(r => r.id)]), [['Bagno', ['b', 'a']], ['Cappa', ['f']]]);
  assert.equal(materialSpec(filter({ spec: '60 cm' })), 'Alfa · FC-60 · 60 cm'); assert.equal(shoppingTitle(filter()), 'Filtro a carboni: Alfa, FC-60'); assert.equal(shoppingTitle(filter({ brand: '', code: '' })), 'Filtro a carboni');
});
test('in Agenda nel suo giorno; quello passato resta finché non è cambiato', () => {
  assert.deepEqual(materialEvents([filter()], today, '2027-01-05', today).map(e => [e.date, e.detail]), [['2027-01-01', 'Cappa · Alfa · FC-60']]); assert.equal(materialEvents([filter({ changed_on: '2026-05-01' })], today, '2027-01-05', today).length, 1);
  assert.deepEqual(homeToday({ materials: [filter()] }, today).map(i => [i.kind, i.group, i.tab]), [['material', 'soon', 'sizes']]); assert.equal(homeToday({ materials: [filter({ changed_on: '2026-06-20' })] }, today)[0].group, 'late');
});
test('un avviso solo, una settimana prima', () => {
  const at = day => pendingMaterials([filter()], day).map(x => x.event_date); assert.deepEqual([at('2026-12-24'), at('2026-12-25'), at('2026-12-28'), at('2026-12-29')], [[], ['2026-12-25'], ['2026-12-25'], []]); assert.deepEqual(pendingMaterials([filter({ remind: false })], '2026-12-25'), []);
  assert.deepEqual(materialAlertCopy({ name: 'Filtro', place: 'Cappa', spec: 'Alfa · FC-60', on: '2027-01-01' }).title, 'Fra poco da cambiare: Filtro'); for (const lang of LANGUAGES) { const c = materialAlertCopy({ name: 'X', place: 'Y', spec: '', on: '2027-01-01' }, lang); assert.ok(!/server\.|[{}]/.test(c.title + c.body), lang); } assert.throws(() => materialAlertCopy({}), TypeError);
});
test('senza la tabella non succede niente; un altro errore si annota', async () => {
  const admin = code => ({ from: () => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? ok => Promise.resolve({ data: null, error: { code, message: 'x' } }).then(ok) : () => q) }); return q; } });
  const counts = { errors: [] }; await processMaterialAlerts(admin('PGRST205'), today, counts); assert.deepEqual(counts.errors, []); await processMaterialAlerts(admin('500'), today, counts); assert.equal(counts.errors.length, 1);
});
test('i controlli prima di salvare', () => {
  const ok = normalizeMaterial({ place: ' Bagno ', name: 'Lampadina', kind: 'boh', change_months: '' }, { today }).value; assert.deepEqual([ok.place, ok.kind, ok.change_months, ok.changed_on, ok.remind], ['Bagno', 'other', null, null, true]); assert.equal(normalizeMaterial({ place: 'B', name: 'L', change_months: '6' }, { today }).value.changed_on, today, 'senza data vale oggi');
  for (const [patch, error] of [[{ place: '' }, 'place'], [{ name: '' }, 'name'], [{ change_months: 200 }, 'months'], [{ changed_on: '2026-12-29' }, 'date']]) assert.equal(normalizeMaterial({ place: 'B', name: 'L', ...patch }, { today }).error, `materials.error.${error}`);
});
