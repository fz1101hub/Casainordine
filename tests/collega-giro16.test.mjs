// Le novità del giro 16 collegate al resto dell'app (26 dicembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { procedureForDocument, renewsDocument, sameProcedure } from '../lib/procedures.mjs';
import { linkedContacts, schoolContacts } from '../lib/contacts.mjs';
import { spendingEntries, yearReport } from '../lib/year-report.mjs';
import { loadYearSources } from '../lib/year-recap.mjs';

const TODAY = '2027-02-01';
test('dal documento in scadenza alla pratica già compilata', () => {
  assert.deepEqual(procedureForDocument({ kind: 'identity_card', holder: 'Anna', expires_on: '2027-04-10' }, TODAY), { kind: 'id_card', who: 'Anna', due_on: '2027-04-10' });
  assert.equal(procedureForDocument({ kind: 'passport', holder: 'Anna', expires_on: '2027-01-10' }, TODAY).due_on, '', 'già scaduto: la pratica non nasce in ritardo');
  assert.equal(procedureForDocument({ kind: 'health_card', holder: 'Anna' }, TODAY), null); assert.equal(procedureForDocument({ kind: 'passport', holder: 'x'.repeat(80) }, TODAY).who.length, 60);
  const rows = [{ id: 'fatta', kind: 'passport', who: 'Anna', status: 'done' }, { id: 'aperta', kind: 'passport', who: ' ANNA ', status: 'waiting' }];
  assert.equal(sameProcedure(rows, { kind: 'passport', who: 'Anna' }).id, 'aperta'); assert.equal(sameProcedure(rows, { kind: 'passport', who: 'Bruno' }), null); assert.equal(sameProcedure(rows.slice(0, 1), { kind: 'passport', who: 'Anna' }), null);
  assert.deepEqual([renewsDocument({ kind: 'passport' }), renewsDocument({ kind: 'isee' })], [true, false]);
});

test('i contatti di scuola nella Rubrica', () => {
  const s = (id, name, contact, extra) => ({ id, name, school: 'Primaria Rodari', class_name: '3B', contact, ...extra });
  assert.deepEqual(schoolContacts([s('1', 'Luca', 'Segreteria 02 1234567, segreteria@rodari.it')])[0], { id: 'school-1', tab: 'school', name: 'Primaria Rodari', role: 'Luca 3B', phone: '02 1234567', email: 'segreteria@rodari.it' });
  const two = linkedContacts({ students: [s('1', 'Luca', '02/1234567'), s('2', 'Sara', '02/1234567', { class_name: '1A' }), s('3', 'Elia', 'chiedere in portineria'), s('4', 'Noa', 'maestra3@rodari.it', { school: '' })] });
  assert.deepEqual(two.map(c => [c.name, c.role, c.phone, c.email]), [['Noa', 'Noa 3B', '', 'maestra3@rodari.it'], ['Primaria Rodari', 'Luca 3B, Sara 1A', '02/1234567', '']], 'fratelli insieme; senza numero né indirizzo niente');
});

test('il carburante nel resoconto dell\'anno, nell\'app e nell\'email', async () => {
  const fuelLogs = [{ id: '1', home_id: 'h', total_cents: 5000, on_date: '2026-03-01' }, { id: '2', home_id: 'h', total_cents: 4000, on_date: '2025-03-01' }];
  assert.deepEqual(spendingEntries({ fuelLogs }).map(e => [e.area, e.cents]), [['fuel', 5000], ['fuel', 4000]]);
  const report = yearReport({ fuelLogs }, 2026, '2027-01-02'); assert.deepEqual(report.areas, [{ area: 'fuel', cents: 5000, previous: 4000, change: 25, share: 100 }]);
  const answer = table => ({ data: table === 'home_fuel_logs' ? fuelLogs : [], error: null, count: table === 'home_fuel_logs' ? 2 : 0 });
  const admin = { from(table) { const q = new Proxy({}, { get: (_, name) => (name === 'then' ? (ok, no) => Promise.resolve(answer(table)).then(ok, no) : () => q) }); return q; } };
  assert.equal((await loadYearSources(admin, { userIds: ['u'], homeIds: ['h'], year: 2026 })).get('h:h').fuelLogs.length, 2);
});
