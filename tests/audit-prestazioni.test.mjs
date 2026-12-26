// Quinto revisore dell'audit del 25 dicembre 2026: prestazioni e robustezza dei lavori programmati.
// Il codice vero contro il Supabase finto, che registra ogni richiesta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { runCleanups, runDailyJobs, runDeferredPushes } from '../lib/daily-jobs.mjs';
import { processBillHighAlerts } from '../lib/bill-high-alerts.mjs';
import { EVENING_GROUP, runEveningAlerts } from '../lib/evening-alerts.mjs';
import { sendEmailBatch } from '../lib/reminder-email.mjs';
import { cleanProblem, cronStatus, runCron } from '../lib/cron-run.mjs';
import { scopeLoader } from '../lib/scope-loader.mjs';

const uuid = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const silent = { configured: () => false, send: async () => {} }, noEmail = { configured: () => false };
let fake, admin;
const saved = { ...process.env }, realFetch = globalThis.fetch;
test.before(async () => {
  fake = await startFakeSupabase();
  process.env.NEXT_PUBLIC_SUPABASE_URL = fake.url; process.env.SUPABASE_SECRET_KEY = 'chiave-di-servizio-finta';
  admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
});
test.beforeEach(() => { fake.state.tables = {}; fake.state.requests.length = 0; });
test.after(async () => { await fake.close(); process.env = saved; globalThis.fetch = realFetch; });

test('lavoro giornaliero: ogni fase viene eseguita davvero (ogni tabella che guarda viene letta)', async () => {
  const result = await runDailyJobs(admin, { today: '2027-01-05', now: new Date('2027-01-05T07:00:00Z'), appUrl: 'x', push: silent, email: noEmail });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  for (const table of ['utilities', 'bills', 'home_contracts', 'maintenance_assets', 'home_automations', 'home_garden_tasks', 'home_pet_tasks', 'home_seasonal_settings', 'home_chores', 'home_workers', 'home_stock_items', 'home_occasions',
    'home_condo_meetings', 'rpc/v89_allowance_credit', 'home_loans', 'home_student_events', 'home_events', 'home_cards', 'health_therapies', 'health_people', 'family_documents', 'payment_installments', 'tax_calendar_settings', 'profiles'])
    assert.ok(fake.touched(table), `nessuno ha letto ${table}`);
  for (const table of ['home_recycle_bin', 'home_audit_log', 'home_invites', 'user_alerts', 'reminders', 'push_delivery_log', 'reminder_email_log'])
    assert.ok(fake.state.requests.some(r => r.method === 'DELETE' && r.path === `/rest/v1/${table}`), `nessuno ha pulito ${table}`);
  assert.ok(fake.touched('account_cleanup_jobs'), 'file degli account eliminati');
});

test('una fase che non riesce non ferma le altre; senza database è un errore 500', async () => {
  const broken = names => new Proxy(admin, { get: (target, key) => (key === 'from' ? table => { if (names === 'tutte' || names.includes(table)) throw new Error(`guasto ${table}`); return target.from(table); } : target[key]) });
  fake.seed('home_recycle_bin', [{ id: uuid(1, 1), deleted_at: '2026-01-01T00:00:00Z' }]);
  const partial = await runDailyJobs(broken(['profiles', 'home_chores']), { today: '2026-12-26', now: new Date('2026-12-26T07:00:00Z'), appUrl: 'x', push: silent, email: noEmail });
  assert.equal(partial.status, 207);
  assert.ok(partial.body.errors.some(e => /guasto profiles/.test(e)), partial.body.errors.join('\n'));
  assert.ok(fake.touched('home_cards') && fake.rows('home_recycle_bin').length === 0, 'le fasi dopo sono partite, pulizie comprese');
  const all = await runDailyJobs(broken('tutte'), { today: '2026-12-26', now: new Date('2026-12-26T07:00:00Z'), appUrl: 'x', push: silent, email: noEmail });
  assert.equal(all.status, 500); assert.equal(all.body.error, 'processingFailed');
});

test('quando il tempo sta per finire non si cominciano altre fasi, e si dice quali mancano', async () => {
  let now = 0;
  const result = await runDailyJobs(admin, { today: '2026-12-26', now: new Date('2026-12-26T07:00:00Z'), appUrl: 'x', push: silent, email: noEmail, budgetMs: 50, clock: () => (now += 10) });
  assert.equal(result.status, 207);
  assert.match(result.body.errors.at(-1), /^Tempo finito, rimandati al prossimo giro: .*Meteo, Pulizie$/);
});

test('pulizie: che cosa se ne va e che cosa resta; di notte partono anche da sole, senza notifiche configurate', async () => {
  const now = new Date('2026-12-26T02:10:00Z'), counts = { errors: [] };
  const fill = () => {
    fake.state.tables = {};
    fake.seed('home_recycle_bin', [{ id: 'vecchia', deleted_at: '2026-11-01T00:00:00Z' }, { id: 'recente', deleted_at: '2026-12-20T00:00:00Z' }]);
    fake.seed('home_audit_log', [{ id: 'vecchia', created_at: '2025-11-01T00:00:00Z' }, { id: 'recente', created_at: '2026-02-01T00:00:00Z' }]);
    fake.seed('home_invites', [{ id: 'usato', claimed_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }, { id: 'scaduto', claimed_at: null, expires_at: '2026-12-01T00:00:00Z' }, { id: 'aperto', claimed_at: null, expires_at: '2027-01-01T00:00:00Z' }]);
    fake.seed('user_alerts', [{ id: 'vecchio', event_date: '2025-10-01', created_at: '2025-09-30T00:00:00Z' }, { id: 'recente', event_date: '2026-10-01', created_at: '2026-09-30T00:00:00Z' }]);
    fake.seed('push_delivery_log', [{ id: 'vecchio', reminder_date: '2025-10-01' }, { id: 'recente', reminder_date: '2026-12-01' }]);
  };
  const left = () => Object.fromEntries(['home_recycle_bin', 'home_audit_log', 'home_invites', 'user_alerts', 'push_delivery_log'].map(t => [t, fake.rows(t).map(r => r.id).join()]));
  const expected = { home_recycle_bin: 'recente', home_audit_log: 'recente', home_invites: 'aperto', user_alerts: 'recente', push_delivery_log: 'recente' };
  fill(); await runCleanups(admin, counts, { now });
  assert.deepEqual(counts.errors, []); assert.deepEqual(left(), expected);
  fill(); await runDeferredPushes(admin, { now, push: silent });
  assert.deepEqual(left(), expected, 'alle 3 di notte');
  fill(); await runDeferredPushes(admin, { now: new Date('2026-12-26T12:10:00Z'), push: silent });
  assert.equal(left().home_recycle_bin, 'vecchia,recente', 'a mezzogiorno no');
});

test('bolletta più cara: storico a gruppi, e ogni casa confrontata solo con la sua', async () => {
  const bills = [];
  for (let n = 0; n < 260; n++) {
    const base = { user_id: uuid(2, n), home_id: n % 2 ? uuid(3, n) : null, utility_id: null, title: 'Internet', supplier: 'Rete', category: 'Internet', is_estimate: false, paid_at: null, period_start: null, period_end: null };
    // Storico: 50 € al mese; in una casa sola, l'ultima, 50 € e poi 200 €.
    for (let m = 1; m <= 6; m++) bills.push({ ...base, id: uuid(4, n * 10 + m), amount: n === 259 ? 50 : 200, due_date: `2026-${String(m + 5).padStart(2, '0')}-10`, created_at: '2026-04-01T00:00:00Z' });
    bills.push({ ...base, id: uuid(5, n), amount: 200, due_date: '2026-12-28', created_at: '2026-12-25T10:00:00Z' });
  }
  fake.seed('bills', bills);
  fake.seed('home_members', [{ home_id: uuid(3, 259), user_id: uuid(2, 259), role: 'owner', email: 'p@example.org' }]);
  const counts = { errors: [] };
  await processBillHighAlerts(admin, '2026-12-26', counts, { configuredPush: () => false });
  assert.deepEqual(counts.errors, []);
  assert.equal(counts.bill_high_matches, 1, 'solo la casa che pagava 50 €');
  assert.equal(fake.rows('user_alerts')[0]?.reference_id, uuid(5, 259));
  const reads = fake.state.requests.filter(r => r.path === '/rest/v1/bills').length;
  assert.ok(reads <= 10, `letture delle bollette: ${reads} (prima una per spazio, 261)`);
});

test('avviso della sera: 120 persone in 40 case con poche letture; gli avvisi partono a ogni gruppo', async () => {
  const people = Array.from({ length: 120 }, (_, n) => uuid(6, n));
  fake.seed('user_alert_preferences', people.map(user_id => ({ user_id, evening_hour: 19, push_waste: true })));
  fake.seed('home_members', people.map((user_id, n) => ({ home_id: uuid(7, n % 40), user_id, email: `p${n}@example.org`, role: 'editor' })));
  // Ogni casa ha la sua bolletta di domani; tre persone ne hanno anche una personale.
  fake.seed('bills', [...Array.from({ length: 40 }, (_, n) => ({ id: uuid(8, n), home_id: uuid(7, n), user_id: people[n], title: `Casa ${n}`, supplier: 'x', amount: 10, due_date: '2026-12-27', paid_at: null, is_estimate: false })),
    ...[0, 1, 2].map(n => ({ id: uuid(9, n), home_id: null, user_id: people[n], title: `Personale ${n}`, supplier: 'x', amount: 10, due_date: '2026-12-27', paid_at: null, is_estimate: false }))]);
  const result = await runEveningAlerts(admin, { now: new Date('2026-12-26T18:05:00Z'), push: silent });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.evening_alerts, 120);
  const alerts = new Map(fake.rows('user_alerts').map(a => [a.user_id, a.body]));
  assert.equal(alerts.size, 120);
  people.forEach((id, n) => { assert.match(alerts.get(id), new RegExp(`Casa ${n % 40}\\b`), `persona ${n}`); assert.equal(/Personale/.test(alerts.get(id)), n < 3, `persona ${n}: le sue`); });
  const requests = fake.state.requests.filter(r => r.method === 'GET').length, groups = Math.ceil(120 / EVENING_GROUP);
  assert.ok(requests <= groups * 100, `${requests} letture per ${groups} gruppi (prima circa 45 a persona: più di 5.000)`);
  // Il secondo giro della stessa sera non ripete niente.
  await runEveningAlerts(admin, { now: new Date('2026-12-26T19:05:00Z'), push: silent });
  assert.equal(fake.rows('user_alerts').length, 120);
});

test('avviso della sera: se il tempo finisce, chi è già stato avvisato resta avvisato', async () => {
  const people = Array.from({ length: EVENING_GROUP + 5 }, (_, n) => uuid(6, n));
  fake.seed('user_alert_preferences', people.map(user_id => ({ user_id, evening_hour: 19 })));
  fake.seed('bills', people.map((user_id, n) => ({ id: uuid(8, n), home_id: null, user_id, title: `B${n}`, supplier: 'x', amount: 10, due_date: '2026-12-27', paid_at: null, is_estimate: false })));
  const { processEveningAlerts } = await import('../lib/evening-alerts.mjs');
  let calls = 0; const counts = { errors: [] }, now = new Date('2026-12-26T18:05:00Z');
  await processEveningAlerts(admin, now, counts, { configuredPush: () => false, budgetMs: 10, clock: () => (++calls > 2 ? 100 : 0) });
  assert.equal(fake.rows('user_alerts').length, EVENING_GROUP); assert.match(counts.errors[0], /5 persone al prossimo giro/);
  const again = { errors: [] };
  await processEveningAlerts(admin, now, again, { configuredPush: () => false });
  assert.equal(fake.rows('user_alerts').length, people.length); assert.deepEqual(again.errors, []);
});

test('letture insieme: ogni spazio riceve solo le sue righe, un errore arriva a chi l\'aspettava', async () => {
  fake.seed('home_cards', [{ id: 'a', home_id: 'h1', user_id: 'u1' }, { id: 'b', home_id: 'h2', user_id: 'u1' }, { id: 'c', home_id: null, user_id: 'u1' }, { id: 'd', home_id: null, user_id: 'u2' }]);
  const read = scopeLoader(admin), all = space => read.all(space, 'home_cards', 'id').then(rows => rows.map(r => r.id).join());
  assert.deepEqual(await Promise.all([all({ homeId: 'h1' }), all({ homeId: 'h2' }), all({ homeId: 'h3' }), all({ userId: 'u1' }), all({ userId: 'u2' })]), ['a', 'b', '', 'c', 'd']);
  assert.equal(fake.state.requests.length, 2, 'una richiesta per le case e una per le persone');
  const failing = scopeLoader({ from() { throw Object.assign(new Error('giù'), { code: 'XX' }); } });
  await assert.rejects(failing.all({ homeId: 'h1' }, 'home_cards', 'id'), /giù/);
  assert.deepEqual(await scopeLoader({ from() { throw new Error('manca'); } }, { onError: () => [] }).children('home_card_uses', 'id,card_id', 'card_id', ['a']), []);
});

test('email: con Resend fermo si riprova lo stesso blocco e poi ci si ferma, senza passare a una alla volta', async () => {
  process.env.RESEND_API_KEY = 're_prova'; process.env.RESEND_FROM = 'Casa <casa@example.org>';
  const messages = Array.from({ length: 250 }, (_, n) => ({ to: `p${n}@example.org`, subject: 's', html: 'h', text: `t${n}`, headers: {} }));
  const run = async answer => {
    const calls = [];
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), key: init.headers['Idempotency-Key'] }); return answer(calls.length, String(url)); };
    const results = await sendEmailBatch(messages, { wait: async () => {} });
    globalThis.fetch = realFetch;
    return { calls, results };
  };
  for (const status of [500, 429]) {
    const { calls, results } = await run(() => new Response('{}', { status }));
    assert.equal(calls.length, 3, `${status}: tre tentativi in tutto`); assert.equal(new Set(calls.map(c => c.key)).size, 1, 'la stessa chiave');
    assert.ok(calls.every(c => c.url.endsWith('/batch'))); assert.equal(results.length, 250); assert.ok(results.every(r => r.error && !r.sent), 'tutte da riprovare al prossimo giro');
  }
  // Persa solo la risposta del primo blocco: si ripete con la stessa chiave, Resend non manda due volte.
  const lost = await run(n => { if (n === 1) throw new TypeError('fetch failed'); return Response.json({ data: [] }); });
  assert.equal(lost.calls.length, 4); assert.equal(lost.calls[0].key, lost.calls[1].key); assert.ok(lost.results.every(r => r.sent));
  // Un indirizzo che Resend rifiuta: solo quel blocco va una alla volta.
  const refused = await run((n, url) => (url.endsWith('/batch') && n === 1 ? new Response('{}', { status: 422 }) : Response.json({})));
  assert.equal(refused.calls.filter(c => !c.url.endsWith('/batch')).length, 100); assert.ok(refused.results.every(r => r.sent));
});

test('lavori programmati: una riga nei log per ogni problema e l\'esito dell\'ultimo giro, senza indirizzi', async () => {
  const lines = [], log = line => lines.push(line);
  await runCron(admin, 'daily', async () => ({ status: 200, body: { ok: true, errors: [] } }), { log });
  assert.deepEqual(lines, []);
  assert.deepEqual([fake.rows('cron_runs')[0].ok, fake.rows('cron_runs')[0].problems], [true, 0]);
  const failed = await runCron(admin, 'daily', async () => ({ status: 207, body: { errors: ['Email a anna@example.org non riuscita', 'altro'] } }), { log });
  assert.equal(failed.status, 207); assert.equal(lines.length, 1); assert.match(lines[0], /^\[cron daily\] 207, 2 problemi: Email a \[email\] non riuscita \| altro$/);
  assert.equal(fake.rows('cron_runs').length, 1); assert.ok(!JSON.stringify(fake.rows('cron_runs')).includes('anna@'));
  const thrown = await runCron(admin, 'health', async () => { throw new Error('crollo'); }, { log });
  assert.equal(thrown.status, 500); assert.match(lines[1], /crollo/);
  await runCron({ from() { throw new Error('tabella che manca'); } }, 'push', async () => ({ status: 200, body: {} }), { log });
  assert.equal(lines.length, 2, 'senza la v98 il lavoro si fa lo stesso');
  assert.equal(cleanProblem('<b@c.it>'), '<[email]>');
});

test('stato dei lavori: bene, con errori, interrotto, in ritardo, mai partito', () => {
  const now = Date.parse('2026-12-26T12:00:00Z'), at = minutes => new Date(now - minutes * 60000).toISOString();
  const states = Object.fromEntries(cronStatus([
    { job: 'daily', started_at: at(300), finished_at: at(299), ok: true, problems: 0 }, { job: 'mail', started_at: at(60), finished_at: null, ok: null, problems: 0 },
    { job: 'health', started_at: at(45), finished_at: at(45), ok: true, problems: 0 }, { job: 'waste', started_at: at(30), finished_at: at(29), ok: false, problems: 3 }], now).map(j => [j.job, j.state]));
  assert.deepEqual(states, { daily: 'ok', mail: 'stopped', health: 'late', waste: 'problems', push: 'never' });
});

// ===== Secondo controllo (26 dicembre 2026): difetti trovati nelle correzioni. =====
test('un blocco di email ancora in lavorazione (409) non ferma quelli dopo', async () => {
  process.env.RESEND_API_KEY = 're_prova'; process.env.RESEND_FROM = 'Casa <casa@example.org>';
  const calls = [];
  globalThis.fetch = async (url, init) => { const first = JSON.parse(init.body)[0].to; calls.push(first); return first === 'p0@example.org' ? new Response('{}', { status: 409 }) : Response.json({ data: [] }); };
  const results = await sendEmailBatch(Array.from({ length: 250 }, (_, n) => ({ to: `p${n}@example.org`, subject: 's', html: 'h', text: `t${n}`, headers: {} })), { wait: async () => {} });
  globalThis.fetch = realFetch;
  assert.deepEqual(calls, ['p0@example.org', 'p0@example.org', 'p0@example.org', 'p100@example.org', 'p200@example.org']);
  assert.equal(results.filter(r => r.error).length, 100); assert.equal(results.filter(r => r.sent).length, 150);
});

test('un lavoro che risponde «non è andato bene» non risulta riuscito, anche senza un elenco di errori', async () => {
  const lines = [];
  await runCron(admin, 'mail', async () => ({ status: 200, body: { ok: false, failures: 3 } }), { log: l => lines.push(l), now: () => Date.parse('2026-12-26T07:00:00Z') });
  assert.deepEqual([fake.rows('cron_runs')[0].ok, fake.rows('cron_runs')[0].problems, fake.rows('cron_runs')[0].done_on], [false, 1, '2026-12-26']); assert.equal(lines.length, 1);
  await runCron(admin, 'mail', async () => { throw new Error('fermo'); }, { log: () => {}, now: () => Date.parse('2026-12-27T07:00:00Z') });
  assert.equal(fake.rows('cron_runs')[0].done_on, '2026-12-26', 'un giro fallito non conta come arrivato in fondo');
});

test('un messaggio della bacheca tolto la sera non arriva la mattina dopo', async () => {
  fake.seed('push_deferred', ['tolto', 'resta'].map(id => ({ user_id: 'bruno', dedupe_key: `alert:note:${id}:2026-12-25`, kind: 'note', payload: { title: 'anna in bacheca', body: id }, created_on: '2026-12-25', home_id: null })));
  fake.seed('home_notes', [{ id: 'resta', body: 'resta' }]);
  fake.seed('push_subscriptions', [{ id: 'd', user_id: 'bruno', endpoint: 'https://push.example/d', p256dh: 'x', auth_secret: 'y' }]);
  const sent = [];
  const result = await runDeferredPushes(admin, { today: '2026-12-26', now: new Date('2026-12-26T08:10:00Z'), push: { configured: () => true, send: async (_, payload) => sent.push(payload.body) } });
  assert.deepEqual(sent, ['resta'], JSON.stringify(result.body)); assert.equal(fake.rows('push_deferred').length, 0);
});

// Una volta su cento circa l'app restava su «Caricamento della tua casa…»: i testi arrivavano fra il disegno e l'effetto
// che li aspetta, e nessuno ridisegnava (26 dicembre 2026, riprodotto ricaricando la pagina con ritardi di pochi ms).
test('testi arrivati fra il disegno e il controllo: si ridisegna', async () => {
  const { readFileSync } = await import('node:fs'), source = readFileSync(new URL('../app/LanguageProvider.jsx', import.meta.url), 'utf8');
  assert.match(source, /if\(dictionaries\[language\]&&!main\)\{if\(!ready\)setLoaded\(n=>n\+1\);return;\}/, 'testi dell\'app');
  assert.match(source, /if\(sections\[id\]\)\{if\(!ready\)setLoaded\(n=>n\+1\);return undefined;\}/, 'testi di una sezione');
  assert.match(readFileSync(new URL('../app/lazy-part.jsx', import.meta.url), 'utf8'), /if\(Ready\)\{redraw\(n=>n\+1\);return undefined;\}/, 'il codice di una sezione');
});
