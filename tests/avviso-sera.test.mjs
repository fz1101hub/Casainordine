import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { eveningCopy, eveningItems, EVENING_ROWS } from '../lib/evening.mjs';
import { EVENING_HOURS, eveningHour } from '../lib/evening-hours.mjs';
import { runEveningAlerts } from '../lib/evening-alerts.mjs';
import { processWasteAlerts } from '../lib/waste-alerts.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { WASTE_HOURS } from '../lib/waste.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
// Domenica 10 gennaio 2027, 20:04 a Roma: domani è lunedì.
const NOW = new Date('2027-01-10T19:04:00Z'), MON = '2027-01-11', HOME = 'h1';
let fake, admin;
before(async () => { fake = await startFakeSupabase(); admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } }); });
after(() => fake.close());

function seed(prefs) {
  fake.state.tables = {};
  for (const t of ['user_alerts', 'push_deferred', 'user_language_preferences', 'home_waste_days', 'home_chores', 'home_workers', 'home_worker_entries', 'home_meals', 'home_stock_items', 'home_occasions', 'home_condos', 'home_condo_meetings', 'home_condo_decisions', 'home_allowances', 'home_allowance_entries', 'home_loans', 'home_cards', 'home_card_uses', 'home_notes', 'home_note_reads', 'payment_plans', 'payment_installments', 'family_documents', 'home_pets', 'home_pet_tasks', 'home_student_rides', 'home_student_events']) fake.seed(t, []);
  fake.seed('user_alert_preferences', prefs);
  fake.seed('home_members', ['anna', 'bruno', 'carla'].map(user_id => ({ home_id: HOME, user_id })));
  fake.seed('push_subscriptions', ['anna', 'bruno', 'carla'].map(user_id => ({ id: 'd-' + user_id, user_id, endpoint: 'https://push.example/' + user_id, p256dh: 'x', auth_secret: 'y' })));
  fake.seed('home_waste_rules', [{ id: 'r', user_id: 'anna', home_id: HOME, kind: 'organic', label: '', weekdays: [1], every_weeks: 1, start_on: null, notes: '', remind: true }]);
  fake.seed('home_students', [{ id: 's', user_id: 'anna', home_id: HOME, name: 'Giulia', term_start: null, term_end: null }]);
  fake.seed('home_student_slots', [{ id: 'l', student_id: 's', kind: 'school', weekday: 1, title: '', starts: '08:20:00', ends: '16:20:00', bring: 'Tuta', takes: 'Papà', collects: '' }, { id: 'n', student_id: 's', kind: 'activity', weekday: 1, title: 'Nuoto', starts: '17:30:00', ends: '18:15:00', bring: '', takes: '', collects: 'Mamma' }]);
  fake.seed('home_events', [{ id: 'e', user_id: 'anna', home_id: HOME, title: 'Cena dai nonni', on_date: MON, until_on: null, at_time: '20:00:00', ends_time: null, place: '', people: ['Anna'], repeats: 'none', repeat_until: null }]);
  fake.seed('bills', [{ id: 'b', user_id: 'anna', home_id: HOME, title: 'Luce', supplier: 'Enel', amount: 45.5, due_date: MON, paid_at: null, is_estimate: false }, { id: 'b2', user_id: 'anna', home_id: null, title: 'Palestra', supplier: '', amount: 30, due_date: MON, paid_at: null, is_estimate: false }, { id: 'b3', user_id: 'anna', home_id: HOME, title: 'Pagata', amount: 1, due_date: MON, paid_at: '2027-01-02', is_estimate: false }]);
  fake.seed('house_tasks', [{ id: 't', user_id: 'anna', home_id: HOME, title: 'Lampadina', due_date: MON, done_at: null }, { id: 't2', user_id: 'anna', home_id: HOME, title: 'Dopodomani', due_date: '2027-01-12', done_at: null }]);
  fake.seed('health_people', [{ id: 'p', user_id: 'anna', home_id: HOME, name: 'Nonna' }]);
  fake.seed('health_appointments', [{ id: 'a', person_id: 'p', kind: 'visit', title: 'Cardiologo', on_date: MON, at_time: '10:30:00', place: '', done_on: null }]);
}
const pushes = [], push = { configured: () => true, send: async (device, payload) => { pushes.push([device.user_id, payload.title, payload.body]); } };
const alerts = () => fake.rows('user_alerts').filter(a => a.kind === 'evening');

test('le ore: dalle 17 alle 23, vuota vuol dire spento', () => {
  assert.deepEqual([...EVENING_HOURS], [...WASTE_HOURS], 'le stesse del giro della differenziata');
  assert.deepEqual([null, undefined, '', 0, 8, 17, '20', 24].map(eveningHour), [null, null, null, null, null, 17, 20, null]);
  assert.equal(pushKindAllowed({ evening_hour: 20 }, 'evening'), true); assert.equal(pushKindAllowed({}, 'evening'), false); assert.equal(pushKindAllowed({ evening_hour: null }, 'evening'), false);
});

test('una notifica sola con le cose di domani di tutte le case, all\'ora scelta, una volta', async () => {
  seed([{ user_id: 'anna', evening_hour: 20, health_push_details: true, quiet_from: '19:00', quiet_until: '07:00' }, { user_id: 'bruno', evening_hour: 22, health_push_details: true }, { user_id: 'carla', evening_hour: null }]);
  pushes.length = 0;
  const first = await runEveningAlerts(admin, { now: NOW, push });
  assert.deepEqual([first.status, first.body.errors], [200, []]);
  assert.deepEqual(alerts().map(a => [a.user_id, a.event_date]), [['anna', MON]], 'Bruno alle 22, Carla mai');
  const [, title, body] = pushes[0];
  assert.equal(title, 'Domani: 8 cose da ricordare');
  assert.equal(body.replace(/\u00a0/g, ' '), '08:20 Scuola: Giulia (portare: Tuta, accompagna Papà); 10:30 Cardiologo (Nonna); 17:30 Nuoto (Giulia, va a prendere Mamma); 20:00 Cena dai nonni (Anna); Organico; Lampadina; e altre 2');
  assert.equal(pushes.length, 1, 'anche nell\'orario silenzioso: è chiesta per quell\'ora');
  await runEveningAlerts(admin, { now: new Date('2027-01-10T20:04:00Z'), push }); assert.equal(pushes.length, 1, 'alle 21 non arriva di nuovo');
  await runEveningAlerts(admin, { now: new Date('2027-01-10T21:04:00Z'), push });
  assert.deepEqual(pushes.map(p => p[0]), ['anna', 'bruno']); assert.match(pushes[1][1], /7 cose/, 'non le bollette personali di Anna');
  assert.doesNotMatch(pushes[1][2], /Cardiologo|Nonna/, 'la visita l\'ha scritta Anna: a Bruno niente nome'); assert.match(pushes[1][2], /10:30 Salute/);
  assert.equal((await runEveningAlerts(admin, { now: new Date('2027-01-10T15:04:00Z'), push })).body.evening_alerts, undefined, 'prima delle 17 niente');
});

test('domani niente: nessuna notifica; tabelle che mancano: niente errori', async () => {
  seed([{ user_id: 'dino', evening_hour: 18 }]); fake.seed('home_members', []); pushes.length = 0;
  assert.equal((await runEveningAlerts(admin, { now: NOW, push })).status, 200); assert.equal(pushes.length + alerts().length, 0);
  const missing = { from: () => { const q = new Proxy({}, { get: (_t, k) => (k === 'then' ? ok => Promise.resolve({ data: null, error: { code: '42703', message: 'no' } }).then(ok) : () => q) }); return q; } };
  assert.deepEqual((await runEveningAlerts(missing, { now: NOW, push })).body, { ok: true, errors: [] });
});

test('chi ha l\'avviso della sera non riceve a parte quello della differenziata', async () => {
  seed([{ user_id: 'anna', evening_hour: 22, waste_hour: 20 }, { user_id: 'bruno', evening_hour: null, waste_hour: 20 }]);
  const counts = { errors: [] };
  await processWasteAlerts(admin, NOW, counts);
  assert.deepEqual(counts.errors, []); assert.deepEqual(fake.rows('user_alerts').map(a => a.user_id).sort(), ['bruno', 'carla']);
});

test('testo in tutte le lingue, righe contate, niente pasti', () => {
  const item = n => ({ id: `task-${n}`, kind: 'task', date: MON, title: `Cosa ${n}`, detail: '', time: null });
  for (const lang of Object.keys(TRANSLATIONS)) for (const count of [1, EVENING_ROWS, EVENING_ROWS + 1, EVENING_ROWS + 3]) {
    const copy = eveningCopy(Array.from({ length: count }, (_, n) => item(n)), lang);
    assert.ok(!/server\.|\{|undefined/.test(copy.title + copy.body), lang); assert.equal(copy.body.split('; ').length, Math.min(count, EVENING_ROWS + 1));
  }
  assert.throws(() => eveningCopy([]), TypeError);
  assert.deepEqual(eveningItems({ meals: [{ id: 'm', on_date: MON, slot: 'dinner', title: 'Pizza' }], tasks: [{ id: 't', title: 'Ieri', due_date: '2027-01-09' }] }, '2027-01-10'), [], 'niente pasti, niente cose in ritardo');
});

test('collegamenti', () => {
  assert.match(read('app/api/cron/waste/route.js'), /runEveningAlerts\(admin\)\.catch/);
  assert.match(read('app/HomeExtra.jsx'), /evening_hour:e\.target\.value\?Number\(e\.target\.value\):null/);
  assert.match(read('supabase/migrate_v96_avviso_sera.sql'), /evening_hour between 17 and 23/);
});
