// Fine del prezzo bloccato (scelta dell'utente del 2 dicembre 2026; migrate_v74): avviso 60 giorni
// prima, una volta sola, con la notifica dell'interruttore dei contratti; testo con il Portale Offerte;
// voce nell'Agenda. Il lavoro giornaliero con supabase-js vero contro il Supabase finto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { pendingPriceLockEvents, processExtraAlerts, EXTRA_ALERT_DAYS } from '../lib/extra-alerts.mjs';
import { extraAlertCopy } from '../lib/extra-alert-copy.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { agendaItems } from '../lib/agenda.mjs';

const ANNA = '11111111-1111-4111-8111-111111111111', LUCA = '22222222-2222-4222-8222-222222222222';
const HOME = '10000000-0000-4000-8000-0000000000cc';

test('finestra di 60 giorni, dal giorno stesso; niente avviso senza data o già passata', () => {
  assert.equal(EXTRA_ALERT_DAYS.priceLock, 60);
  const c = until => ({ id: 'c1', price_locked_until: until });
  assert.deepEqual(pendingPriceLockEvents(c('2027-01-30'), '2026-12-01'), [{ kind: 'price_lock', reference_id: 'c1', event_date: '2027-01-30' }]);
  assert.deepEqual(pendingPriceLockEvents(c('2026-12-01'), '2026-12-01').length, 1, 'il giorno stesso');
  assert.deepEqual(pendingPriceLockEvents(c('2027-01-31'), '2026-12-01'), [], '61 giorni');
  assert.deepEqual(pendingPriceLockEvents(c('2026-11-30'), '2026-12-01'), [], 'già finito');
  assert.deepEqual(pendingPriceLockEvents(c(null), '2026-12-01'), []);
});

test('testo dell’avviso nelle 6 lingue, con il servizio e il Portale Offerte; notifica con i contratti', () => {
  const source = { supplier: 'Luce <b>Casa</b>', service: 'Luce', price_locked_until: '2027-01-30' };
  const it = extraAlertCopy({ kind: 'price_lock', source }, 'it');
  assert.equal(it.title, 'Prezzo bloccato in scadenza: Luce <b>Casa</b>');
  assert.match(it.body, /Il prezzo bloccato di Luce finisce il 30 gen(naio)? 2027/);
  assert.match(it.body, /www\.ilportaleofferte\.it/);
  for (const lang of ['en', 'es', 'fr', 'de', 'pt']) {
    const copy = extraAlertCopy({ kind: 'price_lock', source }, lang);
    assert.match(copy.body, /ilportaleofferte\.it/, lang);
    assert.doesNotMatch(copy.body, /\{|\}/, lang);
  }
  assert.throws(() => extraAlertCopy({ kind: 'price_lock', source: { supplier: 'x', price_locked_until: 'domani' } }, 'it'));
  assert.equal(pushKindAllowed({ push_contracts: true }, 'price_lock'), true);
  assert.equal(pushKindAllowed({ push_contracts: false }, 'price_lock'), false);
});

test('Agenda: voce «Fine del prezzo bloccato» separata dal rinnovo dello stesso contratto', () => {
  const items = agendaItems({ contracts: [{ id: 'c1', supplier: 'Luce Casa', service: 'Luce', renewal_on: '2026-12-20' }],
    priceLocks: [{ id: 'c1', supplier: 'Luce Casa', service: 'Luce', price_locked_until: '2026-12-10' }] }, { from: '2026-12-01', to: '2026-12-31', today: '2026-12-01' });
  const contract = items.filter(i => i.kind === 'contract');
  assert.equal(contract.length, 2);
  assert.deepEqual(contract.map(i => [i.date, i.sub || null]), [['2026-12-10', 'priceLock'], ['2026-12-20', null]]);
});

test('lavoro giornaliero: un avviso per persona della casa, una volta sola, push solo con i contratti accesi', async () => {
  const fake = await startFakeSupabase();
  try {
    const admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
    fake.seed('homes', [{ id: HOME, name: 'Casa', owner_id: ANNA }]);
    fake.seed('home_members', [{ home_id: HOME, user_id: ANNA, role: 'owner' }, { home_id: HOME, user_id: LUCA, role: 'editor' }]);
    fake.seed('user_language_preferences', [{ user_id: ANNA, language: 'it' }, { user_id: LUCA, language: 'en' }]);
    fake.seed('user_alert_preferences', [{ user_id: ANNA, push_contracts: true }, { user_id: LUCA, push_contracts: false }]);
    fake.seed('push_subscriptions', [{ id: 'd-anna', user_id: ANNA, endpoint: 'https://push.example/anna', p256dh: 'k', auth_secret: 'a' },
      { id: 'd-luca', user_id: LUCA, endpoint: 'https://push.example/luca', p256dh: 'k', auth_secret: 'a' }]);
    fake.seed('home_contracts', [
      { id: '30000000-0000-4000-8000-000000000001', user_id: ANNA, home_id: HOME, supplier: 'Luce Casa', service: 'Luce', renewal_on: '2027-09-01', alert_days: 30, price_locked_until: '2027-01-15' },
      { id: '30000000-0000-4000-8000-000000000002', user_id: ANNA, home_id: HOME, supplier: 'Gas Casa', service: 'Gas', renewal_on: '2027-09-01', alert_days: 30, price_locked_until: '2027-06-30' },
    ]);
    const pushes = [], counts = { errors: [] };
    const options = { sendPush: async (device, payload) => { pushes.push({ device: device.id, payload }); }, configuredPush: () => true, now: new Date('2026-12-01T09:00:00Z') };
    await processExtraAlerts(admin, '2026-12-01', counts, options);
    assert.deepEqual(counts.errors, []);
    const alerts = fake.rows('user_alerts').filter(a => a.kind === 'price_lock');
    assert.deepEqual(alerts.map(a => [a.user_id, a.event_date]).sort(), [[ANNA, '2027-01-15'], [LUCA, '2027-01-15']], 'solo il contratto entro 60 giorni, a tutta la casa');
    assert.equal(alerts.find(a => a.user_id === LUCA).title, 'Fixed price ending: Luce Casa', 'nella lingua di ciascuno');
    assert.deepEqual(pushes.map(p => p.device), ['d-anna'], 'push solo a chi ha i contratti accesi');
    await processExtraAlerts(admin, '2026-12-02', counts, { ...options, now: new Date('2026-12-02T09:00:00Z') });
    assert.equal(fake.rows('user_alerts').filter(a => a.kind === 'price_lock').length, 2, 'il giorno dopo non si ripete');
    assert.equal(pushes.length, 1);
  } finally { await fake.close(); }
});
