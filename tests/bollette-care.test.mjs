import test from 'node:test';
import assert from 'node:assert/strict';
import { HIGH_BILL, billKind, highBill, highBills, periodDays } from '../lib/bill-anomaly.mjs';

let n = 0;
const bill = (category, amount, due, extra = {}) => ({ id: `b${++n}`, category, amount, due_date: due, supplier: 'Fornitore Uno', ...extra });

test('bollette care: periodo di fornitura in giorni (solo se sensato)', () => {
  assert.equal(periodDays({ period_start: '2026-01-01', period_end: '2026-02-28' }), 59);
  assert.equal(periodDays({ period_start: '2026-01-01', period_end: '2026-01-03' }), null);
  assert.equal(periodDays({ period_start: '2026-03-01', period_end: '2026-01-01' }), null);
  assert.equal(periodDays({}), null);
});

test('bollette care: stesso tipo = stessa utenza, oppure stesso tipo e fornitore', () => {
  assert.equal(billKind({ utility_id: 'u1', category: 'Luce' }), 'u:u1');
  assert.equal(billKind({ category: 'Luce', supplier: 'Énergia  Più!' }), billKind({ category: 'Luce', supplier: 'energia piu' }));
  assert.notEqual(billKind({ category: 'Luce', supplier: 'A' }), billKind({ category: 'Gas', supplier: 'A' }));
});

test('bollette care: rispetto a un anno prima, a parità di stagione (anche gas e luce)', () => {
  const old = bill('Gas', 100, '2025-01-20');
  const now = bill('Gas', 150, '2026-01-15');
  assert.deepEqual(highBill(now, [old, now]), { percent: 50, extraCents: 5000, perDay: false, reference: { kind: 'yearAgo', due_date: '2025-01-20' } });
  // Un'estate economica non fa sembrare cara la bolletta d'inverno: per il gas serve l'anno prima.
  const summer = [bill('Gas', 30, '2025-07-10'), bill('Gas', 30, '2025-08-10'), bill('Gas', 30, '2025-09-10')];
  assert.equal(highBill(bill('Gas', 120, '2025-12-10'), summer), null);
});

test('bollette care: soglie (30% e 10 €), stime escluse', () => {
  const old = bill('Internet', 30, '2025-03-01');
  assert.equal(highBill(bill('Internet', 38, '2026-03-01'), [old]), null, '+27%: no');
  assert.equal(highBill(bill('Internet', 39.5, '2026-03-01'), [old]), null, '+32% ma solo 9,50 €: no');
  assert.ok(highBill(bill('Internet', 41, '2026-03-01'), [old]), '+37% e 11 €: sì');
  assert.equal(highBill(bill('Internet', 80, '2026-03-01', { is_estimate: true }), [old]), null, 'una stima non si segnala');
  assert.equal(highBill(bill('Internet', 80, '2026-03-01'), [{ ...old, is_estimate: true }]), null, 'una stima non fa da confronto');
});

test('bollette care: costo al giorno quando tutte e due hanno il periodo', () => {
  // Un anno prima: 60 giorni per 120 €; ora 90 giorni per 162 €: al giorno 1,80 € contro 2 € → meno cara.
  const old = bill('Luce', 120, '2025-04-10', { period_start: '2025-01-01', period_end: '2025-03-01' });
  const now = bill('Luce', 162, '2026-04-12', { period_start: '2026-01-01', period_end: '2026-03-31' });
  assert.equal(highBill(now, [old]), null);
  // Stesso periodo, 3 € al giorno contro 2: +50%, 90 € in più su 90 giorni.
  const dear = bill('Luce', 270, '2026-04-12', { period_start: '2026-01-01', period_end: '2026-03-31' });
  const out = highBill(dear, [old]);
  assert.equal(out.perDay, true);
  assert.equal(out.percent, 50);
  assert.equal(out.extraCents, 9000);
});

test('bollette care: senza l\'anno prima, le ultime tre (solo per i tipi senza stagioni)', () => {
  const list = [bill('Telefono', 20, '2026-06-01'), bill('Telefono', 22, '2026-07-01'), bill('Telefono', 21, '2026-08-01')];
  assert.deepEqual(highBill(bill('Telefono', 40, '2026-09-01'), list).reference, { kind: 'recent', count: 3 });
  assert.equal(highBill(bill('Telefono', 40, '2026-09-01'), list.slice(0, 2)), null, 'servono tre bollette');
  assert.equal(highBill(bill('Telefono', 40, '2026-09-01', { supplier: 'Altro gestore' }), list), null, 'altro fornitore: altro tipo');
});

test('bollette care: elenco intero raggruppato, veloce anche con anni di storico', () => {
  const many = [];
  for (let y = 2016; y <= 2026; y++) for (let m = 1; m <= 12; m++) for (const c of ['Luce', 'Gas', 'Acqua', 'Internet']) many.push(bill(c, 50, `${y}-${String(m).padStart(2, '0')}-10`));
  many.push(bill('Acqua', 120, '2026-12-20'));
  const started = Date.now();
  const found = highBills(many);
  assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
  assert.equal(found.size, 1);
  assert.equal(highBills(many, { only: b => b.category === 'Luce' }).size, 0);
  assert.equal(HIGH_BILL.ratio, 1.3);
});

import { readFileSync } from 'node:fs';
import { billHighCopy, processBillHighAlerts } from '../lib/bill-high-alerts.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';

const fakeAdmin = tables => ({ from(name) { const f = []; const b = { select() { return b; }, order() { return b; }, is(c, v) { f.push(r => (r[c] ?? null) === v); return b; },
  gte(c, v) { f.push(r => r[c] >= v); return b; }, lte(c, v) { f.push(r => r[c] <= v); return b; }, in(c, vs) { f.push(r => vs.includes(r[c])); return b; },
  range(from, to) { return b.then(r => ({ data: r.data.slice(from, to + 1), error: null })); }, eq(c, v) { f.push(r => r[c] === v); return b; },
  not(c, op, v) { f.push(r => (op === 'is' ? (r[c] ?? null) !== v : true)); return b; },
  upsert(rows) { (tables[name] ||= []).push(...[].concat(rows)); return { select: () => Promise.resolve({ data: [].concat(rows), error: null }) }; },
  then(res, rej) { return Promise.resolve({ data: (tables[name] || []).filter(r => f.every(fn => fn(r))), error: null }).then(res, rej); } }; return b; } });

test('avviso: testo nelle sei lingue, anche per una bolletta già pagata', () => {
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) {
    for (const paid of [false, true]) for (const reference of [{ kind: 'yearAgo', due_date: '2025-01-20' }, { kind: 'recent', count: 3 }]) {
      const c = billHighCopy({ title: 'Gas', amount: 150, paid, percent: 50, reference }, lang);
      assert.ok(!/\{|\}|undefined|server\.|bill\.high/.test(c.title + c.body), `${lang}: ${c.title} ${c.body}`);
    }
    for (const key of ['bill.high', 'bill.high.yearAgo', 'bill.high.recent', 'bill.high.heading', 'bill.high.open']) assert.ok(TRANSLATIONS[lang][key], `${lang} ${key}`);
  }
  const it = billHighCopy({ title: 'Gas casa', amount: 150, percent: 50, reference: { kind: 'yearAgo', due_date: '2025-01-20' } }, 'it');
  assert.deepEqual({ title: it.title, body: it.body.replace(/[\u00a0\u202f]/g, ' ') },
    { title: 'Bolletta più cara del solito: Gas casa', body: '150,00 €, 50% in più rispetto alla bolletta di gennaio 2025. Controlla consumi e tariffa prima di pagare.' });
});

test('avviso: solo per le bollette arrivate da poco, a tutta la casa, una volta, con la push delle bollette', async () => {
  const now = '2026-12-01T08:00:00Z', old = '2026-10-01T08:00:00Z';
  const tables = {
    bills: [
      { id: 'g25', user_id: 'anna', home_id: 'casa', category: 'Gas', supplier: 'Gasco', amount: 100, due_date: '2025-12-10', is_estimate: false, created_at: '2025-11-20T08:00:00Z' },
      { id: 'g26', user_id: 'anna', home_id: 'casa', category: 'Gas', supplier: 'Gasco', amount: 160, due_date: '2026-12-12', is_estimate: false, created_at: now, title: 'Gas dicembre' },
      { id: 'l26', user_id: 'anna', home_id: 'casa', category: 'Luce', supplier: 'Luxe', amount: 300, due_date: '2026-12-15', is_estimate: false, created_at: now }, // senza confronto
      { id: 'i26', user_id: 'bruno', home_id: null, category: 'Internet', supplier: 'Rete', amount: 90, due_date: '2026-12-05', is_estimate: false, created_at: old }, // non nuova
    ],
    home_members: [{ home_id: 'casa', user_id: 'anna' }, { home_id: 'casa', user_id: 'luca' }],
    user_alerts: [], user_language_preferences: [{ user_id: 'luca', language: 'en' }], user_alert_preferences: [], push_subscriptions: [],
  };
  const counts = { errors: [] };
  await processBillHighAlerts(fakeAdmin(tables), '2026-12-01', counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(tables.user_alerts.map(a => [a.user_id, a.kind, a.reference_id, a.event_date]).sort(), [['anna', 'bill_high', 'g26', '2026-12-12'], ['luca', 'bill_high', 'g26', '2026-12-12']]);
  assert.match(tables.user_alerts.find(a => a.user_id === 'luca').title, /^Bill higher than usual: Gas dicembre/);
  assert.equal(pushKindAllowed({}, 'bill_high'), true);
  assert.equal(pushKindAllowed({ push_bills: false }, 'bill_high'), false, 'spegnendo le push delle bollette si spegne anche questa');
  assert.match(readFileSync(new URL('../lib/daily-jobs.mjs', import.meta.url), 'utf8'), /await processBillHighAlerts\(admin,today,counts,/);
});

import { loadSummaryExtras, summaryExtrasCopy, summaryExtraCount } from '../lib/summary-extras.mjs';

test('riepilogo: le bollette più care del solito ancora da pagare, prima delle altre scadenze', async () => {
  const tables = {
    user_alerts: [
      { user_id: 'anna', kind: 'bill_high', reference_id: 'g26', event_date: '2026-12-12' },
      { user_id: 'anna', kind: 'bill_high', reference_id: 'paid', event_date: '2026-12-10' },
      { user_id: 'anna', kind: 'tax', reference_id: 't1', event_date: '2026-12-16' },
    ],
    bills: [{ id: 'g26', title: 'Gas dicembre', amount: 160, due_date: '2026-12-12', paid_at: null }, { id: 'paid', title: 'Già pagata', amount: 90, due_date: '2026-12-10', paid_at: '2026-12-01T08:00:00Z' }],
  };
  const extras = await loadSummaryExtras(fakeAdmin(tables), { ids: ['anna'], memberships: new Map(), today: '2026-12-01' });
  const extra = extras.get('anna');
  assert.deepEqual(extra.billHigh, [{ title: 'Gas dicembre', date: '2026-12-12', amount: 160 }]);
  assert.equal(summaryExtraCount(extra), 1);
  const [section] = summaryExtrasCopy({ language: 'it', extra });
  assert.equal(section.id, 'billHigh');
  assert.equal(section.heading, 'Bollette più care del solito: controlla consumi e tariffa');
  assert.equal(section.rows[0].replace(/[  ]/g, ' '), 'Gas dicembre · scade il 12 dic 2026 · 160,00 €');
});
