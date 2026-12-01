import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECAP, recapYear, recapLines, recapAlertCopy, processYearRecap, loadYearSources } from '../lib/year-recap.mjs';
import { yearRecapEmail } from '../lib/reminder-email.mjs';
import { validUnsubscribe, unsubscribeUrl, UNSUBSCRIBE_KINDS } from '../lib/email-unsubscribe.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { yearReport } from '../lib/year-report.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const SECRET = 'segreto-di-prova';
const fakeAdmin = tables => ({ from(name) { const f = []; const b = { select() { return b; }, order() { return b; }, is(c, v) { f.push(r => (r[c] ?? null) === v); return b; },
  gte(c, v) { f.push(r => r[c] >= v); return b; }, lte(c, v) { f.push(r => r[c] <= v); return b; }, gt(c, v) { f.push(r => r[c] > v); return b; }, in(c, vs) { f.push(r => vs.includes(r[c])); return b; },
  range(from, to) { return b.then(r => ({ data: r.data.slice(from, to + 1), error: null })); }, eq(c, v) { f.push(r => r[c] === v); return b; },
  upsert(rows) { (tables[name] ||= []).push(...[].concat(rows)); return { select: () => Promise.resolve({ data: [].concat(rows), error: null }) }; },
  then(res, rej) { return Promise.resolve({ data: (tables[name] || []).filter(r => f.every(fn => fn(r))), error: null }).then(res, rej); } }; return b; } });

test('resoconto per email: solo dal 2 al 10 gennaio, per l\'anno appena finito', () => {
  assert.equal(recapYear('2027-01-01'), null);
  assert.equal(recapYear('2027-01-02'), 2026);
  assert.equal(recapYear('2027-01-10'), 2026);
  assert.equal(recapYear('2027-01-11'), null);
  assert.equal(recapYear('2026-12-31'), null);
  assert.deepEqual([RECAP.firstDay, RECAP.lastDay], [2, 10]);
});

const sources = {
  bills: [
    { id: 'b1', category: 'Luce', amount: 120, due_date: '2026-03-10', paid_at: '2026-03-05T10:00:00Z' },
    { id: 'b2', category: 'Luce', amount: 100, due_date: '2025-03-10', paid_at: '2025-03-01T10:00:00Z' },
    { id: 'b3', category: 'Gas', amount: 200, due_date: '2026-07-10', paid_at: '2026-07-20T10:00:00Z' },
  ],
  projectExpenses: [{ id: 'x', amount: 1000, paid_on: '2026-11-11' }],
  taxItems: [{ tax_year: 2026, amount_cents: 4550 }],
};

test('righe di uno spazio: totale e confronto, le tre voci più grandi, mese più caro, pagamenti, 730', () => {
  const lines = recapLines(yearReport(sources, 2026, '2027-01-02'), 'it').map(l => l.replace(/[  ]/g, ' '));
  assert.deepEqual(lines, [
    'Uscite registrate: 1320,00 € (+1220% rispetto al 2025)',
    'Dove: Lavori 1000,00 € · Bollette 320,00 €',
    'Mese più caro: novembre (1000,00 €)',
    'Bollette pagate in tempo: 1 su 2',
    'Segnate per il 730: 45,50 €',
  ]);
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) {
    for (const line of recapLines(yearReport(sources, 2026, '2027-01-02'), lang)) assert.ok(!/\{|\}|undefined|server\./.test(line), `${lang}: ${line}`);
    const c = recapAlertCopy({ year: 2026, total: 132000 }, lang);
    assert.ok(!/\{|\}|undefined|server\./.test(c.title + c.body), `${lang}: ${c.title} ${c.body}`);
  }
});

test('email: spazi con nome (scritti in modo sicuro), testo e HTML, disiscrizione solo per il resoconto', () => {
  process.env.SUPABASE_SECRET_KEY = SECRET;
  const user = '11111111-1111-4111-8111-111111111111';
  const mail = yearRecapEmail({ language: 'it', year: 2026, appUrl: 'https://casa.example', userId: user,
    spaces: [{ name: 'Casa <Rossi>', report: yearReport(sources, 2026, '2027-01-02') }] });
  assert.equal(mail.subject, 'Casa in Ordine · Il tuo 2026 in casa');
  assert.match(mail.html, /Casa &lt;Rossi&gt;/);
  assert.doesNotMatch(mail.html, /<Rossi>/);
  assert.match(mail.text, /Casa <Rossi>\n- Uscite registrate/);
  assert.match(mail.headers['List-Unsubscribe'], /t=year/);
  const link = new URL(mail.headers['List-Unsubscribe'].slice(1, -1));
  assert.ok(UNSUBSCRIBE_KINDS.includes('year'));
  assert.ok(validUnsubscribe({ u: link.searchParams.get('u'), t: 'year', k: link.searchParams.get('k') }, SECRET));
  assert.ok(!validUnsubscribe({ u: link.searchParams.get('u'), t: 'summary', k: link.searchParams.get('k') }, SECRET), 'il codice del resoconto non spegne il riepilogo');
  assert.match(unsubscribeUrl('https://casa.example', user, 'year', 'en', SECRET), /l=en/);
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) {
    for (const key of ['server.email.why.year', 'server.email.stop.year', 'server.unsubscribe.ask.year', 'server.unsubscribe.done.year', 'settings.yearEmail', 'settings.toggleYearEmail']) assert.ok(TRANSLATIONS[lang][key], `${lang} ${key}`);
  }
  assert.match(readFileSync(new URL('../app/api/email/unsubscribe/route.js', import.meta.url), 'utf8'), /t === 'year' \? \{ year_report_email: false \}/);
});

test('lavoro di gennaio: una volta a persona, spazi personali e di casa, chi non ha niente segnato e basta', async () => {
  const A = 'anna', L = 'luca', Z = 'zoe';
  const tables = {
    profiles: [{ id: A, email: 'anna@example.org', year_report_email: true }, { id: L, email: 'luca@example.org', year_report_email: true },
      { id: Z, email: 'zoe@example.org', year_report_email: true }, { id: 'off', email: 'off@example.org', year_report_email: false }],
    year_report_log: [],
    home_members: [{ home_id: 'casa', user_id: A }, { home_id: 'casa', user_id: L }],
    homes: [{ id: 'casa', name: 'Casa Rossi' }],
    bills: [
      { id: 'p1', user_id: A, home_id: null, category: 'Internet', amount: 30, due_date: '2026-04-01', paid_at: '2026-03-30T10:00:00Z' },
      { id: 'h1', user_id: L, home_id: 'casa', category: 'Gas', amount: 200, due_date: '2026-07-10', paid_at: '2026-07-01T10:00:00Z' },
    ],
    user_language_preferences: [{ user_id: L, language: 'en' }], user_alerts: [], user_alert_preferences: [], push_subscriptions: [],
  };
  const sent = [];
  const email = { sendMany: async items => { sent.push(...items); return items.map(() => ({ sent: true })); } };
  const counts = { errors: [] };
  await processYearRecap(fakeAdmin(tables), '2027-01-02', counts, { email, appUrl: 'https://casa.example' });
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(sent.map(m => [m.userId, m.language, m.spaces.map(s => s.name)]).sort(), [['anna', 'it', ['Spazio personale', 'Casa Rossi']], ['luca', 'en', ['Casa Rossi']]]);
  assert.deepEqual(tables.year_report_log.map(r => [r.user_id, r.year, Boolean(r.email_sent_at), r.skipped || false]).sort(), [['anna', 2026, true, false], ['luca', 2026, true, false], ['zoe', 2026, false, true]]);
  assert.deepEqual(tables.user_alerts.map(a => [a.user_id, a.kind, a.event_date]).sort(), [['anna', 'year_report', '2026-12-31'], ['luca', 'year_report', '2026-12-31']]);
  assert.match(tables.user_alerts.find(a => a.user_id === 'luca').title, /^Your 2026 at home/);
  // Il giorno dopo non riparte; fuori da gennaio niente.
  const again = [];
  await processYearRecap(fakeAdmin(tables), '2027-01-03', { errors: [] }, { email: { sendMany: async items => { again.push(...items); return items.map(() => ({ sent: true })); } } });
  assert.equal(again.length, 0);
  const before = tables.user_alerts.length;
  await processYearRecap(fakeAdmin(tables), '2027-02-02', { errors: [] }, { email });
  assert.equal(tables.user_alerts.length, before);
  assert.equal(pushKindAllowed({ push_digest: false }, 'year_report'), false, 'con i riepiloghi spenti niente notifica');
  assert.match(readFileSync(new URL('../lib/daily-jobs.mjs', import.meta.url), 'utf8'), /await processYearRecap\(admin,today,counts,/);
});

test('lavoro di gennaio: email non riuscita → niente registro, si riprova il giorno dopo', async () => {
  const tables = { profiles: [{ id: 'anna', email: 'anna@example.org', year_report_email: true }], year_report_log: [], home_members: [], homes: [],
    bills: [{ id: 'p1', user_id: 'anna', home_id: null, category: 'Internet', amount: 30, due_date: '2026-04-01', paid_at: '2026-03-30T10:00:00Z' }], user_alerts: [] };
  const counts = { errors: [] };
  await processYearRecap(fakeAdmin(tables), '2027-01-02', counts, { email: { sendMany: async items => items.map(() => ({ error: 'rifiutata' })) } });
  assert.equal(tables.year_report_log.length, 0);
  assert.match(counts.errors.join(' '), /rifiutata/);
});

test('fonti: una lettura per tipo, divise per spazio', async () => {
  const tables = {
    bills: [{ id: 'b', user_id: 'anna', home_id: null, amount: 10, due_date: '2026-05-01' }, { id: 'c', user_id: 'x', home_id: 'casa', amount: 20, due_date: '2026-05-01' }],
    home_expenses: [{ id: 'e', home_id: 'casa', amount: 5, incurred_on: '2026-06-01' }],
    health_people: [{ id: 'p', user_id: 'anna', home_id: null }], health_expenses: [{ id: 'h', person_id: 'p', amount_cents: 100, spent_on: '2026-02-02' }],
  };
  const out = await loadYearSources(fakeAdmin(tables), { userIds: ['anna'], homeIds: ['casa'], year: 2026 });
  assert.deepEqual(out.get('u:anna').bills.map(b => b.id), ['b']);
  assert.deepEqual(out.get('u:anna').healthExpenses.map(h => h.id), ['h']);
  assert.deepEqual(out.get('h:casa').bills.map(b => b.id), ['c']);
  assert.deepEqual(out.get('h:casa').expenses.map(e => e.id), ['e']);
});
