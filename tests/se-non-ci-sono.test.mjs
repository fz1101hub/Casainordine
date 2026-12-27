// «Se non ci sono io» (lib/handover.mjs, migrate_v115).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handoverDeals, handoverNotes, handoverPeople, lastTouched, looksSecret, normalizeNote, toPay } from '../lib/handover.mjs';
import { withTrades } from '../lib/contacts.mjs';
import { translate } from '../lib/i18n.mjs';

const TODAY = '2027-06-15';
test('niente password: si riconoscono, senza fermare le note normali', () => {
  for (const text of ['PIN: 1234', 'la password è gatto7', 'Password=segreta', 'pin 4821', 'Carta 4111 1111 1111 1111', 'mot de passe : abc', 'Passwort ist hund9', 'la contraseña es luna22', 'senha: x', 'PIN\u00a0: 99', 'CVV: 123']) assert.ok(looksSecret(text), text);
  for (const text of ['Il PIN è nella cassaforte', 'La password del Wi-Fi è scritta sotto il router', 'IBAN IT60 X054 2811 1010 0000 0123 456', 'Telefono +39 333 1234567, interno 12', 'Il pino in giardino va bagnato 2 volte', 'Opinioni: 3', 'Contatore n. 12345678', '']) assert.ok(!looksSecret(text), text);
});
test('le note per argomento e quelli da scrivere', () => {
  const n = handoverNotes([{ id: '1', topic: 'keys', title: 'Cantina' }, { id: '2', topic: 'documents', title: 'B' }, { id: '3', topic: 'documents', title: 'A' }]);
  assert.deepEqual(n.groups.map(g => [g.topic, g.notes.map(x => x.title)]), [['documents', ['A', 'B']], ['keys', ['Cantina']]]); assert.deepEqual(n.missing, ['home', 'bank', 'people', 'children', 'pets']);
  assert.deepEqual(lastTouched([{ updated_at: '2026-12-16T10:00:00Z' }, { created_at: '2026-01-01T00:00:00Z' }], TODAY), { on: '2026-12-16', stale: true }); assert.equal(lastTouched([{ updated_at: '2026-12-20T10:00:00Z' }], TODAY).stale, false); assert.deepEqual(lastTouched([], TODAY), { on: null, stale: false });
});
test('che cosa pagare nei prossimi sessanta giorni', () => {
  const bill = (title, amount, due_date, paid_at = null, extra) => ({ id: title, title, supplier: title, category: 'Altro', amount, due_date, paid_at, ...extra });
  const pay = toPay({ bills: [bill('Gas', 40, '2027-06-20'), bill('Luce', 60, '2027-06-10', '2027-06-09T00:00:00Z'), bill('Acqua', 30, '2027-05-20'), bill('Rifiuti', 90, '2027-06-05'), bill('Lontana', 10, '2027-08-20'), bill('Stima', 5, '2027-05-01', null, { is_estimate: true })],
    sources: { mortgages: [{ id: 'm', name: 'Mutuo', bank: 'Alfa', principal_cents: 1200000, annual_rate: 0, months: 12, first_on: '2027-06-10' }], plans: [{ id: 'p', title: 'Retta' }], upcoming: [{ plan_id: 'p', label: 'Giugno', due_on: '2027-06-01', amount_cents: 20000 }] } }, TODAY);
  assert.deepEqual(pay.rows.map(r => [r.label, r.date, r.late]), [['Acqua', '2027-05-20', true], ['Retta · Giugno', '2027-06-01', true], ['Rifiuti', '2027-06-05', true], ['Gas', '2027-06-20', false], ['Mutuo', '2027-07-10', false], ['Mutuo', '2027-08-10', false]]); assert.equal(pay.cents, 3000 + 20000 + 9000 + 4000 + 200000); assert.deepEqual(toPay({}, TODAY), { rows: [], cents: 0 });
});
test('chi chiamare: preferiti, professionisti, assicurazioni; mai due volte, mai la chiave del mestiere', () => {
  const tr = (key, params) => translate('it', key, params), data = { contacts: [{ id: '1', name: 'Zia', role: '', phone: '333 1112223', favorite: true }, { id: '2', name: 'Edicola', phone: '02 99', favorite: false }], professionals: [{ id: 'p', name: 'Mario', trade: 'plumber', phone: '02 5556667' }, { id: 'q', name: 'Gino', trade: 'Spazzacamino', phone: '02 5556668' }],
    policies: [{ id: 'a', name: 'Panda', company: 'Alfa', claim_phone: '800 123456' }, { id: 'b', name: 'Vecchia', ended_on: '2026-01-01', claim_phone: '800 1' }], heating: [{ id: 'h', name: 'Pellet', supplier: 'Legna Verdi', phone: '0521 123456' }, { id: 'k', name: 'Legna', supplier: 'Legna Verdi', phone: '0521 123456' }] };
  assert.deepEqual(handoverPeople(data, tr).map(p => [p.name, p.role]), [['Zia', ''], ['Gino', 'Spazzacamino'], ['Mario', 'Idraulico'], ['Alfa', 'Panda'], ['Legna Verdi', 'Pellet']]); assert.equal(handoverPeople(data).find(p => p.name === 'Mario').role, ''); assert.equal(handoverPeople({ contacts: data.contacts.slice(1) }).length, 1, 'senza preferiti si prendono tutti');
  assert.deepEqual(withTrades([{ tab: 'professionals', role: 'painter' }, { tab: 'condo', role: 'painter' }], tr).map(c => c.role), ['Imbianchino', 'painter']);
});
test('contratti, polizze, mutuo e utenze', () => {
  const deals = handoverDeals({ contracts: [{ id: 'c', supplier: 'Rete Veloce', service: 'Fibra', renewal_on: '2027-10-01' }], policies: [{ id: 'p', name: 'Casa', company: 'Alfa', number: '12', expires_on: '2026-09-01', auto_renew: true }, { id: 'x', name: 'Chiusa', ended_on: '2026-01-01', expires_on: '2026-01-01' }], mortgages: [{ id: 'm', name: 'Mutuo casa', bank: 'Banca' }],
    utilities: [{ id: 'u', supplier: 'rete veloce', category: 'Internet' }, { id: 'v', supplier: 'Luce Chiara', category: 'Luce' }, { id: 'w', supplier: 'Spenta', category: 'Gas', active: false }] }, TODAY);
  assert.deepEqual(deals.map(d => [d.kind, d.name, d.detail, d.date]), [['mortgage', 'Mutuo casa', 'Banca', null], ['policy', 'Casa', 'Alfa · 12', '2027-09-01'], ['contract', 'Rete Veloce', 'Fibra', '2027-10-01'], ['utility', 'Luce Chiara', 'Luce', null]]);
});
test('controlli prima di salvare', () => {
  assert.deepEqual(normalizeNote({ topic: 'keys', title: ' Cantina ', body: 'Riga uno\r\n\r\n\r\nRiga due ' }).value, { topic: 'keys', title: 'Cantina', body: 'Riga uno\n\nRiga due' });
  assert.deepEqual([normalizeNote({ title: '', body: 'x' }).error, normalizeNote({ title: 'x', body: ' ' }).error, normalizeNote({ title: 'x', body: 'PIN: 1234' }).error, normalizeNote({ topic: 'boh', title: 'x', body: 'y' }).value.topic], ['handover.error.title', 'handover.error.body', 'handover.error.secret', 'other']);
});
