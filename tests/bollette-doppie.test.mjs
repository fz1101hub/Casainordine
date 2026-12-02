// Bollette doppie (lib/bill-duplicates.mjs): quando due bollette sembrano la stessa, e quando no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { supplierKey, sameSupplier, sameBill, replacesEstimate, findDuplicate, matchingEstimate, splitNew,
  duplicatePairs, pairKey, dismissedKey, readDismissed, saveDismissed, estimateWindow } from '../lib/bill-duplicates.mjs';

const bill = (id, extra = {}) => ({ id, title: 'Bolletta luce', supplier: 'Enel Energia', category: 'Luce', amount: 84.5,
  due_date: '2026-12-10', paid_at: null, is_estimate: false, source: 'manual', created_at: `2026-11-0${String(id).slice(-1)}T10:00:00Z`, ...extra });

test('fornitore: forme societarie, accenti e maiuscole non contano; un nome che inizia l’altro sì', () => {
  assert.equal(supplierKey('Enel Energia S.p.A.'), 'enel energia');
  assert.equal(supplierKey('Società Acque S.r.l.'), 'societa acque');
  assert.ok(sameSupplier('ENEL', 'Enel Energia S.p.A.'));
  assert.ok(sameSupplier('A2A', 'a2a energia'));
  assert.ok(!sameSupplier('Enel', 'Eni Plenitude'));
  assert.ok(!sameSupplier('En', 'Enel'), 'meno di 3 lettere');
  assert.ok(!sameSupplier('Acea', 'Aceagas'), 'solo parole intere');
  assert.ok(!sameSupplier('', 'Enel'));
});

test('due bollette vere: stesso fornitore, importo e scadenza vicini', () => {
  assert.ok(sameBill(bill('a'), bill('b', { supplier: 'ENEL ENERGIA SPA', source: 'document' })));
  assert.ok(sameBill(bill('a'), bill('b', { amount: 85.2, due_date: '2026-12-17' })), '1% e 7 giorni');
  assert.ok(!sameBill(bill('a'), bill('b', { amount: 86 })), 'oltre l’1%');
  assert.ok(!sameBill(bill('a'), bill('b', { due_date: '2026-12-18' })), 'oltre 7 giorni');
  assert.ok(!sameBill(bill('a'), bill('b', { supplier: 'Eni' })));
  assert.ok(!sameBill(bill('a'), bill('a')), 'la stessa riga');
  // Stesso importo e date vicine ma periodi diversi (per esempio un conguaglio): non è la stessa.
  assert.ok(!sameBill(bill('a', { period_start: '2026-09-01', period_end: '2026-10-31' }), bill('b', { period_start: '2026-11-01', period_end: '2026-11-30' })));
  assert.ok(sameBill(bill('a', { period_start: '2026-09-01', period_end: '2026-10-31' }), bill('b', { period_start: '2026-09-01', period_end: '2026-10-31' })));
  // Senza fornitore: stesso servizio e stesso titolo.
  assert.ok(sameBill(bill('a', { supplier: '' }), bill('b', { supplier: '', title: 'BOLLETTA LUCE' })));
  assert.ok(!sameBill(bill('a', { supplier: '' }), bill('b', { supplier: '', title: 'Luce cantina' })));
  // Le stime non sono bollette vere.
  assert.ok(!sameBill(bill('a'), bill('b', { is_estimate: true })));
});

test('stima aperta sostituita dalla bolletta vera', () => {
  const estimate = bill('e', { is_estimate: true, source: 'recurring', amount: 70, supplier: 'Enel', due_date: '2026-12-20' });
  assert.ok(replacesEstimate(bill('a'), estimate), 'importo diverso, 10 giorni, fornitore scritto diverso');
  assert.ok(!replacesEstimate(bill('a'), { ...estimate, paid_at: '2026-12-01T10:00:00Z' }), 'stima già pagata');
  assert.ok(!replacesEstimate(bill('a'), { ...estimate, due_date: '2027-01-10' }), 'oltre 25 giorni');
  assert.ok(!replacesEstimate(bill('a'), { ...estimate, category: 'Gas' }));
  // Con l'utenza su entrambe conta l'utenza.
  assert.ok(replacesEstimate(bill('a', { utility_id: 'u1', supplier: 'Altro nome' }), { ...estimate, utility_id: 'u1' }));
  assert.ok(!replacesEstimate(bill('a', { utility_id: 'u2' }), { ...estimate, utility_id: 'u1' }));
  assert.equal(matchingEstimate(bill('a'), [estimate, { ...estimate, id: 'f', due_date: '2026-12-12' }]).id, 'f', 'la più vicina');
  assert.equal(matchingEstimate(bill('a'), [bill('b')]), null);
});

test('prima di salvare: la più vicina; importazione: nuove e già registrate, anche nello stesso file', () => {
  const saved = [bill('a', { due_date: '2026-12-04' }), bill('b', { due_date: '2026-12-09' }), bill('c', { supplier: 'Eni' })];
  assert.equal(findDuplicate({ ...bill(undefined), id: undefined }, saved).id, 'b');
  assert.equal(findDuplicate(bill(undefined, { amount: 10 }), saved), null);
  const incoming = [
    { title: 'Luce', supplier: 'Enel', category: 'Luce', amount: 84.5, due_date: '2026-12-10', is_estimate: false },
    { title: 'Acqua', supplier: 'Acque', category: 'Acqua', amount: 30, due_date: '2026-12-11', is_estimate: false },
    { title: 'Acqua', supplier: 'Acque', category: 'Acqua', amount: 30, due_date: '2026-12-11', is_estimate: false },
  ];
  const { fresh, repeated } = splitNew(incoming, saved);
  assert.deepEqual(fresh.map(b => b.title), ['Acqua']);
  assert.equal(repeated.length, 2);
  assert.equal(repeated[0].match.id, 'b');
  assert.equal(repeated[1].match.title, 'Acqua', 'doppione nello stesso file');
});

test('elenco delle coppie: niente coppie scartate, la stima per seconda, ordine stabile, anche con tante bollette', () => {
  const estimate = bill('e', { is_estimate: true, source: 'recurring', amount: 70, due_date: '2026-12-20' });
  const bills = [bill('b', { created_at: '2026-11-05T10:00:00Z' }), bill('a', { created_at: '2026-11-01T10:00:00Z' }), estimate,
    bill('x', { supplier: 'Eni', due_date: '2026-12-10' })];
  const pairs = duplicatePairs(bills);
  const same = pairs.find(p => p.kind === 'same');
  assert.deepEqual([same.first.id, same.second.id], ['a', 'b'], 'prima quella inserita prima');
  assert.deepEqual(pairs.filter(p => p.kind === 'estimate').map(p => p.second.id), ['e', 'e']);
  assert.equal(same.key, pairKey(bills[1], bills[0]));
  assert.equal(duplicatePairs(bills, { dismissed: new Set([same.key]) }).filter(p => p.kind === 'same').length, 0);
  // Bollette mensili con lo stesso importo: mai coppie.
  const monthly = Array.from({ length: 24 }, (_, i) => bill(`m${i}`, { supplier: 'Fibra', category: 'Internet', amount: 29.9, due_date: new Date(Date.UTC(2025, i, 5)).toISOString().slice(0, 10) }));
  assert.deepEqual(duplicatePairs(monthly), []);
  // 5000 bollette in pochi istanti.
  const many = Array.from({ length: 5000 }, (_, i) => bill(`n${i}`, { supplier: `Fornitore ${i % 40}`, amount: 10 + i, due_date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10) }));
  const started = Date.now();
  assert.deepEqual(duplicatePairs(many), []);
  assert.ok(Date.now() - started < 1000);
  assert.equal(duplicatePairs([...many, bill('dup', { supplier: 'Fornitore 0', amount: 10, due_date: '2020-01-02' })]).length, 1);
});

test('«Non sono doppioni» si ricorda per persona e spazio, e un dato rovinato non blocca', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const key = dismissedKey('u1', 'h1');
  assert.notEqual(key, dismissedKey('u1', null));
  assert.notEqual(key, dismissedKey('u2', 'h1'));
  assert.ok(saveDismissed(storage, key, new Set(['a:b'])));
  assert.deepEqual([...readDismissed(storage, key)], ['a:b']);
  store.set(key, '{rotto');
  assert.deepEqual([...readDismissed(storage, key)], []);
  assert.equal(saveDismissed({ setItem() { throw new Error('pieno'); } }, key, new Set(['x'])), false);
});

test('finestra della stima secondo la frequenza dell’utenza: la bolletta del mese prima non è la stima', () => {
  assert.equal(estimateWindow('monthly'), 10);
  assert.equal(estimateWindow('bimonthly'), 20);
  assert.equal(estimateWindow('quarterly'), 25);
  assert.equal(estimateWindow('yearly'), 25);
  assert.equal(estimateWindow(undefined), 10);
  const november = bill('n', { due_date: '2026-11-20', utility_id: 'u1' });
  const december = bill('e', { is_estimate: true, source: 'recurring', utility_id: 'u1', due_date: '2026-12-08' });
  // 18 giorni: con un'utenza mensile no, bimestrale sì.
  assert.ok(!replacesEstimate(november, december, { frequencies: new Map([['u1', 'monthly']]) }));
  assert.ok(replacesEstimate(november, december, { frequencies: new Map([['u1', 'bimonthly']]) }));
  assert.ok(!replacesEstimate(november, december), 'senza frequenza: 10 giorni');
  assert.equal(matchingEstimate(november, [december], { frequencies: new Map([['u1', 'monthly']]) }), null);
  assert.equal(duplicatePairs([november, december], { frequencies: new Map([['u1', 'monthly']]) }).length, 0);
  assert.equal(duplicatePairs([november, december], { frequencies: new Map([['u1', 'quarterly']]) }).length, 1);
});
