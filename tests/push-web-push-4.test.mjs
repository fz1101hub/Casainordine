import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { generateVAPIDKeys, generateRequestDetails } from 'web-push';
import { pushTarget, pushLife, pushOptions, configuredPush } from '../lib/push.mjs';

// Una richiesta push completa (cifratura e firma VAPID) preparata con web-push 4, senza rete.
test('web-push 4: richiesta cifrata e firmata con le nostre opzioni', () => {
  const vapid = generateVAPIDKeys();
  const browser = createECDH('prime256v1'); browser.generateKeys();
  const subscription = { endpoint: 'https://push.example.org/abc', p256dh: browser.getPublicKey('base64url'), auth_secret: randomBytes(16).toString('base64url') };
  const options = pushOptions({ VAPID_SUBJECT: 'mailto:avvisi@example.org', NEXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }, { kind: 'note' });
  const request = generateRequestDetails(pushTarget(subscription), JSON.stringify({ title: 'Prova' }), options);
  assert.equal(request.endpoint, subscription.endpoint);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.TTL, 86400);
  assert.equal(request.headers.Urgency, 'normal');
  assert.match(request.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.ok(Buffer.isBuffer(request.body) && request.body.length > 20, 'contenuto cifrato');
  assert.equal(request.body.includes(Buffer.from('Prova')), false, 'il testo non viaggia in chiaro');
});

test('senza chiavi VAPID le push non partono', () => {
  const saved = { ...process.env };
  delete process.env.VAPID_PRIVATE_KEY;
  assert.equal(configuredPush(), false);
  Object.assign(process.env, saved);
});

test('quanto vale una notifica per un telefono spento, e quanto è urgente', () => {
  // Alle 21 di Roma mancano tre ore a mezzanotte: «Domani: …» non arriva il giorno dopo.
  assert.deepEqual(pushLife('evening', new Date('2027-01-10T20:00:00Z')), { TTL: 10800, urgency: 'normal' });
  assert.deepEqual(pushLife('bill', new Date('2027-07-10T06:00:00Z')), { TTL: 57600, urgency: 'normal' });
  assert.equal(pushLife('evening', new Date('2027-01-10T22:50:00Z')).TTL, 1800, 'mai meno di mezz\'ora');
  assert.deepEqual(pushLife('health', undefined, true), { TTL: 3600, urgency: 'high' }, 'una medicina adesso');
  assert.deepEqual(pushLife('health', new Date('2027-01-10T17:00:00Z')), { TTL: 21600, urgency: 'normal' }, '«domani hai una visita» vale fino a mezzanotte'); assert.equal(pushLife('note').TTL, 86400);
});
