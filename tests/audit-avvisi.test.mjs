// Avvisi e date corretti dopo l'audit indipendente del 25 dicembre 2026 (rapporto «logica»): ogni prova ripete il
// caso con cui il revisore ha mostrato l'errore, con il codice vero e il Supabase finto.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { runNoteAlerts } from '../lib/note-alerts.mjs';
import { runHealthReminders, processHealthStock } from '../lib/health-reminders.mjs';
import { runDeferredPushes } from '../lib/daily-jobs.mjs';
import { processV20Alerts } from '../lib/v20-alerts.mjs';
import { processWeatherAlerts } from '../lib/weather-alerts.mjs';
import { processBillReminders } from '../lib/reminder-run.mjs';
import { runEveningAlerts } from '../lib/evening-alerts.mjs';
import { missedSummaryDay } from '../lib/summary-schedule.mjs';
import { processSummaries } from '../lib/summary-run.mjs';
import { controlIndicators } from '../lib/control.mjs';
import { parseBillsCsv } from '../lib/csv.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { guessFormat, normalizeCode } from '../lib/barcode.mjs';
import { normalizeCard } from '../lib/cards.mjs';
import { alertDate, addDaysISO, todayRome } from '../lib/dates.mjs';

let fake, admin;
before(async () => { fake = await startFakeSupabase(); admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } }); });
after(() => fake.close());
const pushes = [], push = { configured: () => true, send: async (device, payload, options) => { pushes.push({ to: device.user_id, ...payload, kind: options?.kind }); } };
const opts = now => ({ sendPush: push.send, configuredPush: () => true, now });
const people = ids => { fake.seed('home_members', ids.map(user_id => ({ home_id: 'h', user_id, email: `${user_id}@example.org`, role: 'editor' }))); fake.seed('push_subscriptions', ids.map(user_id => ({ id: `d-${user_id}`, user_id, endpoint: `https://p.example/${user_id}`, p256dh: 'x', auth_secret: 'y' }))); };
beforeEach(() => { fake.state.tables = {}; pushes.length = 0; });

test('un messaggio in bacheca scritto la sera arriva al mattino a chi ha il «Non disturbare»', async () => {
  people(['anna', 'bruno']); fake.seed('user_alert_preferences', [{ user_id: 'bruno', quiet_from: '22:00', quiet_until: '07:00' }]);
  fake.seed('home_notes', [{ id: 'n', user_id: 'anna', author: 'anna', home_id: 'h', body: 'Domani manca l\'acqua', created_at: '2027-01-10T21:30:00Z', notified_at: null }]);
  await runNoteAlerts(admin, { now: new Date('2027-01-10T21:35:00Z'), push }); assert.equal(pushes.length, 0);
  const round = async utc => { const now = new Date(utc); await runDeferredPushes(admin, { today: todayRome(now), now, push }); };
  await round('2027-01-10T23:37:00Z'); assert.equal(pushes.length, 0, 'dopo mezzanotte resta in attesa');
  await round('2027-01-11T06:37:00Z'); assert.deepEqual(pushes.map(p => [p.to, p.kind]), [['bruno', 'note']]);
  fake.seed('push_deferred', [{ user_id: 'bruno', dedupe_key: 'alert:note:x:1', kind: 'note', payload: { title: 'x', body: 'y' }, created_on: '2027-01-08', home_id: null }]);
  await round('2027-01-11T07:37:00Z'); assert.equal(pushes.length, 1, 'di tre giorni prima: non più'); assert.equal(fake.rows('push_deferred').length, 0);
});

test('una push rinviata per una bolletta già pagata non parte', async () => {
  people(['anna']); fake.seed('bills', [{ id: 'pagata', user_id: 'anna', paid_at: '2027-01-10T09:00:00Z' }, { id: 'aperta', user_id: 'anna', paid_at: null }]);
  fake.seed('push_deferred', ['pagata', 'aperta', 'eliminata'].map(id => ({ user_id: 'anna', dedupe_key: `bill:${id}:2027-01-10`, kind: 'bill', payload: { title: id, body: 'scade' }, created_on: '2027-01-10', home_id: null })));
  const now = new Date('2027-01-10T10:37:00Z'); await runDeferredPushes(admin, { today: '2027-01-10', now, push });
  assert.deepEqual(pushes.map(p => p.title), ['aperta']); assert.equal(fake.rows('push_deferred').length, 0);
});

test('il promemoria di una medicina si riprova finché la dose è in attesa, senza doppioni', async () => {
  people(['anna']); fake.seed('health_people', [{ id: 'p', user_id: 'anna', home_id: null, name: 'Anna' }]);
  fake.seed('health_therapies', [{ id: 't', person_id: 'p', name: 'Pillola', dose: '1', times: ['08:00'], every_days: 1, weekdays: null, start_on: '2027-01-01', end_on: null, remind: true }]);
  // Al primo giro la lettura delle lingue non riesce.
  const down = () => { const q = { in: () => q, eq: () => q, order: () => q, range: async () => ({ data: null, error: { message: 'connessione interrotta', code: '57P01' } }) }; return q; };
  const flaky = { from: name => (name === 'user_language_preferences' ? { select: down } : admin.from(name)) };
  assert.equal((await runHealthReminders(flaky, { now: new Date('2027-01-10T07:00:00Z'), push })).status, 207); assert.equal(pushes.length, 0);
  for (const minute of ['05', '10', '15']) await runHealthReminders(admin, { now: new Date(`2027-01-10T07:${minute}:00Z`), push });
  assert.deepEqual(pushes.map(p => p.kind), ['health']); assert.equal(fake.rows('user_alerts').length, 1);
});

test('una dose già presa non fa partire il promemoria', async () => {
  people(['anna']); fake.seed('health_people', [{ id: 'p', user_id: 'anna', home_id: null, name: 'Anna' }]);
  fake.seed('health_therapies', [{ id: 't', person_id: 'p', name: 'Pillola', times: ['08:00'], every_days: 1, start_on: '2027-01-01', end_on: null, remind: true }]);
  fake.seed('health_doses', [{ id: 'd', therapy_id: 't', due_at: '2027-01-10T07:00:00.000Z', status: 'taken' }]);
  await runHealthReminders(admin, { now: new Date('2027-01-10T07:05:00Z'), push }); assert.equal(pushes.length, 0);
});

test('medicina che finisce: un avviso per confezione, non uno al giorno', async () => {
  people(['anna']); fake.seed('health_people', [{ id: 'p', user_id: 'anna', home_id: null, name: 'Anna' }]);
  fake.seed('home_stock_items', [{ id: 's', user_id: 'anna', home_id: null, name: 'Pillole', quantity: 5 }]);
  fake.seed('health_therapies', [{ id: 't', person_id: 'p', name: 'Pillola', times: ['08:00'], every_days: 1, start_on: '2026-12-01', end_on: null, stock_item_id: 's', stock_use: 1 }]);
  const day = async n => { const today = addDaysISO('2027-01-10', n); await processHealthStock(admin, today, { errors: [] }, opts(new Date(`${today}T08:07:00Z`))); };
  for (let n = 0; n < 6; n++) await day(n); assert.equal(pushes.length, 1);
  fake.rows('home_stock_items')[0].quantity = 30; for (let n = 6; n < 30; n++) await day(n); assert.equal(pushes.length, 1, 'ricomprata: silenzio');
  fake.rows('home_stock_items')[0].quantity = 4; await day(31); assert.equal(pushes.length, 2, 'la confezione nuova sta per finire');
});

test('risparmio, trasloco e casella: nei giorni di anticipo e non ogni mattina; bolletta mancante: solo l\'ultima', async () => {
  people(['anna']);
  fake.seed('home_savings_goals', [{ id: 'g', user_id: 'anna', home_id: null, label: 'Vacanze', deadline: '2027-02-09', target_amount: 1000, current_amount: 200 }]);
  fake.seed('home_move_plans', [{ id: 'm', user_id: 'anna', home_id: null, title: 'Trasloco', move_on: '2027-02-09' }]);
  fake.seed('mail_connections', [{ id: 'c', user_id: 'anna', status: 'reconnect', last_sync_at: '2027-01-01T00:00:00Z' }]);
  for (let n = 0; n < 31; n++) { const today = addDaysISO('2027-01-10', n); await processV20Alerts(admin, today, { errors: [] }, opts(new Date(`${today}T07:07:00Z`))); }
  const count = kind => fake.rows('user_alerts').filter(a => a.kind === kind).map(a => a.event_date).sort();
  assert.deepEqual(count('savings'), ['2027-01-10', '2027-02-02', '2027-02-08']); assert.deepEqual(count('move'), ['2027-02-02', '2027-02-08']); assert.deepEqual(count('mail_sync'), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']);
  fake.state.tables = {}; people(['anna']);
  fake.seed('utilities', [{ id: 'u', user_id: 'anna', home_id: null, supplier: 'Enel', category: 'Luce', frequency: 'monthly', active: true }]);
  fake.seed('bills', ['2025-12-10', '2026-01-10'].map((due_date, n) => ({ id: `b${n}`, utility_id: 'u', user_id: 'anna', home_id: null, supplier: 'Enel', category: 'Luce', due_date, source: 'manual', is_estimate: false, amount: 50, created_at: `${due_date}T10:00:00Z` })));
  await processV20Alerts(admin, '2027-01-10', { errors: [] }, opts(new Date('2027-01-10T07:07:00Z')));
  assert.deepEqual(count('missing_bill'), ['2026-12-10']);
});

test('meteo fermo: poche richieste insieme e un tempo massimo, un solo errore', async () => {
  const rows = Array.from({ length: 60 }, (_, n) => ({ id: `s${n}`, user_id: `u${n}`, home_id: null, weather_lat: 40 + n / 10, weather_lon: 9, weather_place: 'X', frost_alerts: true }));
  fake.seed('home_seasonal_settings', rows); fake.seed('home_garden_plants', rows.map(r => ({ id: `p-${r.id}`, user_id: r.user_id, home_id: null, ended_on: null })));
  let asked = 0, open = 0, most = 0; const counts = { errors: [] }, start = Date.now();
  await processWeatherAlerts(admin, '2027-01-10', counts, { budgetMs: 100, fetchImpl: async () => { asked++; open++; most = Math.max(most, open); await new Promise(r => setTimeout(r, 60)); open--; throw new Error('fermo'); } });
  assert.ok(most <= 10 && asked <= 30 && Date.now() - start < 1500, `${most} ${asked}`); assert.deepEqual(counts.errors.sort(), ['Meteo (previsioni): fermo', 'Meteo (previsioni): tempo finito']);
});

test('due giri sovrapposti: una push sola per bolletta', async () => {
  people(['anna']); fake.seed('profiles', [{ id: 'anna', email: 'anna@example.org', reminders_enabled: true, reminder_emails: false }]);
  const bill = { id: 'b', user_id: 'anna', home_id: null, title: 'Luce', due_date: '2027-01-12', amount: 10 }, now = new Date('2027-01-10T07:00:00Z');
  const run = () => { const counts = { errors: [], notifications_created: 0, push_sent: 0, emails_sent: 0 }; return processBillReminders(admin, [bill], { today: '2027-01-10', appUrl: '', counts, push: { allowed: () => true, quiet: () => false, copy: () => ({ title: 'Luce', body: 'scade' }), send: async (...args) => { await new Promise(r => setTimeout(r, 150)); await push.send(...args); } } }); };
  const first = run(); await new Promise(r => setTimeout(r, 80)); await Promise.all([first, run()]); assert.equal(pushes.length, 1); void now;
  // Un giro interrotto a metà si riprende dopo mezz'ora.
  const row = fake.rows('push_delivery_log')[0]; row.sent_at = null; row.error = `sending:${new Date(Date.now() - 31 * 60000).toISOString()}`; await run(); assert.equal(pushes.length, 2);
  row.sent_at = null; row.error = `sending:${new Date().toISOString()}`; await run(); assert.equal(pushes.length, 2);
});

test('avviso della sera: anche la scadenza fiscale, il rinnovo e la manutenzione di domani', async () => {
  people(['anna']); fake.seed('user_alert_preferences', [{ user_id: 'anna', evening_hour: 20 }]);
  fake.seed('tax_calendar_settings', [{ id: 't', user_id: 'anna', home_id: null, groups: ['imu'], remind_days: 14, done: [] }]);
  fake.seed('home_contracts', [{ id: 'c', user_id: 'anna', home_id: null, supplier: 'Fibra Ok', service: 'Internet', renewal_on: '2027-06-16' }]); fake.seed('maintenance_assets', [{ id: 'a', user_id: 'anna', home_id: null, name: 'Caldaia', next_service_on: '2027-06-16', warranty_until: null }, { id: 'z', user_id: 'anna', home_id: null, name: 'Lavatrice', next_service_on: '2027-07-01', warranty_until: null }]);
  await runEveningAlerts(admin, { now: new Date('2027-06-15T18:04:00Z'), push });
  assert.equal(pushes.length, 1); assert.match(pushes[0].body, /IMU/); assert.match(pushes[0].body, /Fibra Ok/); assert.match(pushes[0].body, /Caldaia/); assert.doesNotMatch(pushes[0].body, /Lavatrice/);
});

test('riepilogo settimanale o mensile saltato: si recupera nei due giorni dopo, a chi ne riceveva già', async () => {
  const weekly = { id: 'anna', email: 'anna@example.org', summary_frequency: 'weekly', summary_weekday: 1 }; // lunedì 11 gennaio 2027
  assert.deepEqual(['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'].map(d => missedSummaryDay(weekly, d)), [null, '2027-01-11', '2027-01-11', null]);
  assert.equal(missedSummaryDay({ summary_frequency: 'monthly', summary_month_day: 1 }, '2027-02-02'), '2027-02-01'); assert.equal(missedSummaryDay({ summary_frequency: 'daily' }, '2027-02-02'), null);
  fake.seed('bills', [{ id: 'b', user_id: 'anna', home_id: null, title: 'Luce', supplier: 'Enel', amount: 10, due_date: '2027-01-15', paid_at: null }]);
  // lastRun: domenica 10, cioè lunedì il lavoro non è girato.
  const run = async (today, lastRun = '2027-01-10') => { const counts = { errors: [], summaries_created: 0, summary_push_sent: 0, summary_emails_sent: 0 }; await processSummaries(admin, [weekly], { today, appUrl: '', counts, lastRun }); return counts.summaries_created; };
  assert.equal(await run('2027-01-12'), 0, 'mai ricevuto uno: aspetta il prossimo lunedì');
  fake.seed('bill_summaries', [{ id: 'vecchio', user_id: 'anna', summary_date: '2027-01-04' }]);
  assert.equal(await run('2027-01-12', '2027-01-11'), 0, 'lunedì il lavoro è girato e non c\'era niente da dire: non è saltato');
  assert.equal(await run('2027-01-12', null), 0, 'non si sa quando è girato: niente recuperi');
  assert.equal(await run('2027-01-12'), 1); assert.equal(await run('2027-01-13'), 0, 'recuperato: una volta sola');
});

test('la data di un pagamento: di Roma nel pannello, della scadenza nel CSV', () => {
  const bills = ['2026-11-10', '2026-11-11', '2026-11-12'].map((due_date, n) => ({ id: n, due_date, paid_at: `${due_date}T23:30:00Z`, amount: 1 })); // mezzanotte e mezza del giorno dopo
  assert.equal(controlIndicators({ bills, today: '2026-12-25' }).find(i => i.id === 'billsOnTime').value, 0);
  const csv = 'fornitore;importo;scadenza;stato;pagata il\nEnel;10;10/03/2024;pagata;\nEnel;11;10/03/2025;pagata;2/3/2025\nEnel;12;10/03/2026;;5/3/2026\nEnel;13;10/03/2026;da pagare;\n';
  assert.deepEqual(parseBillsCsv(csv).bills.map(b => b.paid_at && b.paid_at.slice(0, 10)), ['2024-03-10', '2025-03-02', '2026-03-05', null]);
});

test('calendario del telefono: attività, rinnovi e manutenzioni come nell\'Agenda', () => {
  const items = agendaItems({ tasks: [{ id: 't', title: 'Pulire i vetri', due_date: '2027-01-12', done_at: null }], contracts: [{ id: 'c', supplier: 'Fibra', service: 'Internet', renewal_on: '2027-02-01' }], assets: [{ id: 'a', name: 'Caldaia', next_service_on: '2027-01-20', warranty_until: '2027-03-01' }] }, { from: '2027-01-04', to: '2028-01-11', today: '2027-01-11' });
  const text = calendarText([], undefined, 'it', [], [], items.map(item => ({ uid: `agenda-${item.id}`, date: item.date, key: 'event', params: { agenda: item } })));
  for (const wanted of [/SUMMARY:Pulire i vetri/, /SUMMARY:.*Fibra/, /SUMMARY:.*Caldaia/, /DTSTART;VALUE=DATE:20270301/]) assert.match(text, wanted);
});

test('numeri delle tessere: gli spazi non finiscono nel codice a barre, un EAN sbagliato si segnala', () => {
  assert.equal(normalizeCode('1234 5678 9012 3456', 'code128'), '1234567890123456'); assert.equal(normalizeCode('AB 12', 'code128'), 'AB 12'); assert.equal(guessFormat('1234 5678 9012 3456'), 'code128');
  const card = code => normalizeCard({ kind: 'loyalty', title: 'Spesa', code });
  assert.equal(card('4006381333932').error, 'cards.error.code.check'); assert.equal(card('4006381333931').value.code_format, 'ean13'); assert.equal(normalizeCard({ kind: 'loyalty', title: 'Spesa', code: '4006381333932', code_format: 'code128' }).value.code, '4006381333932');
});

test('giorno degli avvisi con anticipo: dipende solo dalla data della voce', () => {
  assert.deepEqual(['2027-01-10', '2027-01-11', '2027-01-13', '2027-01-14', '2027-01-15'].map(today => alertDate('2027-01-14', 3, today)), [null, '2027-01-11', '2027-01-14', '2027-01-14', null]);
  // Spostato di un giorno dopo il primo avviso: la vigilia della data nuova non trova la sua data già usata.
  const used = alertDate('2027-01-14', 3, '2027-01-11');
  for (let n = 1; n <= 10; n++) { const moved = `2027-01-${14 + n}`; assert.notEqual(alertDate(moved, 3, `2027-01-${13 + n}`), used, moved); }
  assert.deepEqual([alertDate('2027-01-14', 1, '2027-01-13'), alertDate('2027-01-14', 0, '2027-01-14'), alertDate('2027-01-14', 0, '2027-01-13')], ['2027-01-14', '2027-01-14', null]);
});
