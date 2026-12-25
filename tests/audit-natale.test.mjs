// Correzioni nate dall'audit indipendente del 25 dicembre 2026.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { hiddenMedicines } from '../lib/medicines.mjs';
import { dropForeignPush, PUSH_OWNER_KEY } from '../lib/push-owner.mjs';
import { eveningCopy } from '../lib/evening.mjs';
import { processFoodAlerts } from '../lib/food-alerts.mjs';
import { loadSummaryExtras, summaryExtrasCopy } from '../lib/summary-extras.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

let fake, admin;
before(async () => { fake = await startFakeSupabase(); admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } }); });
after(() => fake.close());

// Anna ha inserito la nonna e ha acceso i dettagli; Bruno anche, ma la nonna non l'ha inserita lui.
const MEDICINES = {
  health_people: [{ id: 'p1', user_id: 'anna', home_id: 'h1', name: 'Nonna' }],
  health_therapies: [{ id: 't1', person_id: 'p1', stock_item_id: 's1' }],
  user_alert_preferences: [{ user_id: 'anna', health_push_details: true }, { user_id: 'bruno', health_push_details: true }],
  home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }],
  home_stock_items: [{ id: 's1', user_id: 'anna', home_id: 'h1', name: 'Xeplion 100 mg', quantity: 1, unit: 'pz', expiries: [{ on: '2027-01-11', qty: 1 }], next_expiry: '2027-01-11', expiry_remind_days: 3 },
    { id: 's2', user_id: 'anna', home_id: 'h1', name: 'Yogurt', quantity: 1, unit: 'pz', expiries: [{ on: '2027-01-11', qty: 1 }], next_expiry: '2027-01-11', expiry_remind_days: 3 }],
};
const seed = () => { for (const [table, rows] of Object.entries({ ...MEDICINES, user_alerts: [], user_language_preferences: [], push_subscriptions: [] })) { fake.rows(table).length = 0; fake.seed(table, rows); } };
beforeEach(seed);

test('nome delle medicine: solo chi ha inserito la persona e ha acceso i dettagli', async () => {
  const hidden = await hiddenMedicines(admin, ['s1', 's2']);
  assert.deepEqual([hidden('s1', 'anna'), hidden('s1', 'bruno'), hidden('s2', 'bruno')], [false, true, false]);
  fake.rows('user_alert_preferences').length = 0;
  assert.equal((await hiddenMedicines(admin, ['s1']))('s1', 'anna'), true, 'dettagli spenti: nascosto anche a chi l\'ha scritta');
});

test('avviso degli alimenti, email, calendario e avviso della sera non dicono il nome della medicina', async () => {
  const pushed = [], counts = { errors: [] };
  await processFoodAlerts(admin, '2027-01-08', counts, { configuredPush: () => false, sendPush: async () => {} });
  assert.deepEqual(counts.errors, []);
  for (const a of fake.rows('user_alerts')) pushed.push([a.user_id, a.title + ' ' + a.body]);
  assert.equal(pushed.length, 2);
  assert.match(pushed.find(p => p[0] === 'anna')[1], /Xeplion/); assert.doesNotMatch(pushed.find(p => p[0] === 'bruno')[1], /Xeplion/); assert.match(pushed.find(p => p[0] === 'bruno')[1], /Medicina.*Yogurt|Yogurt.*Medicina/);
  const extras = await loadSummaryExtras(admin, { ids: ['anna', 'bruno'], memberships: new Map([['anna', [{ home_id: 'h1' }]], ['bruno', [{ home_id: 'h1' }]]]), today: '2027-01-08' });
  const mail = who => JSON.stringify(summaryExtrasCopy({ language: 'it', extra: extras.get(who) }));
  assert.match(mail('anna'), /Xeplion/); assert.doesNotMatch(mail('bruno'), /Xeplion/); assert.match(mail('bruno'), /Medicina: scade/);
  assert.match(calendarText([], undefined, 'en', [], [], [{ uid: 'food-1', date: '2027-01-11', key: 'food', params: { medicine: true } }]), /Expires: Medicine/);
  assert.doesNotMatch(eveningCopy([{ id: 'food-1', kind: 'food', title: 'Xeplion', hidden: true }], 'it').body, /Xeplion/);
});

test('notifiche: un testo lungo si accorcia, non diventa una frase fissa', () => {
  const shown = [], listeners = {};
  const self = { addEventListener: (type, fn) => { listeners[type] = fn; }, registration: { showNotification: async (title, o) => { shown.push([title, o.body]); } }, location: { origin: 'https://casa.example' } };
  vm.runInNewContext(read('public/sw.js'), { self, importScripts: () => {}, caches: {}, URL, Math, Promise });
  const push = data => listeners.push({ data: { json: () => data }, waitUntil: () => {} });
  const body = Array.from({ length: 6 }, (_, n) => `0${n}:20 Scuola: Giulia (portare: tuta, merenda, quaderno a righe)`).join('; ');
  push({ title: 'Domani: 6 cose', body }); assert.equal(shown[0][1], body);
  push({ title: 'x'.repeat(150), body: 'y'.repeat(2000) }); assert.ok(shown[1][0].length === 100 && shown[1][1].length === 600 && shown[1][1].endsWith('…'));
  push({}); assert.deepEqual(shown[2], ['Casa in Ordine', 'Controlla le scadenze']);
});

test('notifiche di un altro account: si spengono quando entra un account diverso, non prima', async () => {
  const world = (endpoint, owner) => { const log = [], data = new Map(owner ? [[PUSH_OWNER_KEY, owner]] : []);
    return { log, data, store: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) },
      serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => (endpoint ? { endpoint, unsubscribe: async () => { log.push('spenta'); } } : null) } }) } }; };
  const run = async (w, userId, mine) => { let asked = 0; const dropped = await dropForeignPush({ ...w, userId, endpoints: async () => { asked++; return mine; } }); return [dropped, asked, w.log.length]; };
  assert.deepEqual(await run(world('e1', 'anna'), 'anna', ['e1']), [false, 0, 0], 'le mie: nessuna richiesta');
  assert.deepEqual(await run(world('e1', 'anna'), 'bruno', []), [true, 1, 1], 'di Anna, entra Bruno');
  const old = world('e1', null); assert.deepEqual(await run(old, 'anna', ['e1']), [false, 1, 0]); assert.equal(old.data.get(PUSH_OWNER_KEY), 'anna', 'iscrizioni di prima: si ricorda di chi sono');
  assert.deepEqual(await run(world('e1', 'anna'), 'bruno', null), [false, 1, 0], 'il server non risponde: non si tocca niente');
  assert.deepEqual(await run(world(null, null), 'bruno', []), [false, 0, 0]);
});
