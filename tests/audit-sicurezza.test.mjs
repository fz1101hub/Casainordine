// Audit indipendente del 1° dicembre 2026: correzioni di sicurezza e privacy nel codice del server
// (la parte nel database è in supabase/tests/v69_test.sql).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { reportedAuthentication } from '../lib/mail-senders.mjs';
import { saveMailboxAttachment, MAIL_PENDING_BYTES } from '../lib/mail-attachment.mjs';
import { ownedLeasePhotoPaths } from '../lib/account-deletion.mjs';
import { deferPushes, processDeferredPushes } from '../lib/push-deferred.mjs';
import { sweepOrphanDocuments } from '../lib/storage-cleanup.mjs';
import { textPdf } from '../scripts/text-pdf.mjs';

const H = (value, name = 'Authentication-Results') => ({ name, value });
const GOOGLE_PASS = 'mx.google.com; dkim=pass header.i=@fornitore.it; spf=pass smtp.mailfrom=fornitore.it; dmarc=pass (p=REJECT) header.from=fornitore.it';
const FORGED_GOOGLE = 'mx.google.com; dmarc=pass header.from=fornitore.it';

test('Authentication-Results: conta solo quella del server che riceve, in cima', () => {
  assert.equal(reportedAuthentication([H(GOOGLE_PASS)], 'fatture@fornitore.it', 'gmail'), 'reported_pass');
  // Gmail senza verdetto DMARC + intestazione falsa scritta dal mittente più in basso: non vale.
  assert.equal(reportedAuthentication([H('mx.google.com; spf=softfail smtp.mailfrom=altro.example'), H(FORGED_GOOGLE)], 'fatture@fornitore.it', 'gmail'), 'unknown');
  // Intestazione falsa sola, ma non in cima (in cima c'è quella di un altro server): non vale.
  assert.equal(reportedAuthentication([H('relay.example; none'), H(FORGED_GOOGLE)], 'fatture@fornitore.it', 'gmail'), 'unknown');
  // Microsoft 365: formato vero senza nome del server.
  const msPass = 'spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=fornitore.it; dkim=pass (signature was verified) header.d=fornitore.it;dmarc=pass action=none header.from=fornitore.it;compauth=pass reason=100';
  assert.equal(reportedAuthentication([H(msPass)], 'fatture@fornitore.it', 'outlook'), 'reported_pass');
  const msFail = 'spf=fail smtp.mailfrom=fornitore.it; dkim=none; dmarc=fail action=quarantine header.from=fornitore.it;compauth=fail reason=000';
  assert.equal(reportedAuthentication([H(msFail), H('eur.protection.outlook.com; dmarc=pass header.from=fornitore.it')], 'fatture@fornitore.it', 'outlook'), 'reported_fail');
  assert.equal(reportedAuthentication([H(msPass), H('eur.protection.outlook.com; dmarc=pass header.from=fornitore.it')], 'fatture@fornitore.it', 'outlook'), 'unknown', 'due nel formato del provider: non si sa quale è vera');
  assert.equal(reportedAuthentication([H(GOOGLE_PASS)], 'fatture@fornitore.it', 'imap'), 'unknown');
  assert.equal(reportedAuthentication([H(GOOGLE_PASS)], 'fatture@altro.it', 'gmail'), 'unknown');
});

const USER = '11111111-1111-4111-8111-111111111111', OWNER = '22222222-2222-4222-8222-222222222222';
let fake, admin;
test.before(async () => {
  process.env.MAIL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  fake = await startFakeSupabase();
  admin = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } });
});
test.after(() => fake?.close());

test('allegati delle email: al massimo 100 MB in attesa per persona', async () => {
  const connection = { id: '50000000-0000-4000-8000-000000000009', user_id: USER };
  fake.seed('mail_documents', [{ id: 'm-old', user_id: USER, connection_id: connection.id, message_id: 'x', attachment_id: 'y', status: 'pending', size_bytes: MAIL_PENDING_BYTES - 10 }]);
  const pdf = Buffer.from(textPdf(['Bolletta gas', 'Totale da pagare 10,00 €']));
  const saved = await saveMailboxAttachment(admin, connection, { messageId: 'nuovo', attachmentId: 'a1', filename: 'bolletta.pdf', mimeType: 'application/pdf', bytes: pdf });
  assert.equal(saved, false, 'oltre il limite: non si salva');
  assert.equal((fake.state.files['mail-bills'] || []).length, 0, 'nessun file caricato');
  fake.state.tables.mail_documents = [];
  const ok = await saveMailboxAttachment(admin, connection, { messageId: 'nuovo', attachmentId: 'a1', filename: 'bolletta.pdf', mimeType: 'application/pdf', bytes: pdf });
  assert.equal(ok, true, 'sotto il limite: si salva come prima');
});

test('account cancellato: restano le foto dei contratti che passano al proprietario della casa', async () => {
  const mine = '90000000-0000-4000-8000-000000000001', inOwnedHome = '90000000-0000-4000-8000-000000000002', inOtherHome = '90000000-0000-4000-8000-000000000003';
  fake.seed('homes', [{ id: 'h-mia', owner_id: USER, name: 'Mia' }, { id: 'h-altra', owner_id: OWNER, name: 'Altra' }]);
  fake.seed('home_leases', [{ id: mine, user_id: USER, home_id: null }, { id: inOwnedHome, user_id: USER, home_id: 'h-mia' }, { id: inOtherHome, user_id: USER, home_id: 'h-altra' }]);
  fake.seed('home_lease_reports', [{ id: 'r1', lease_id: mine }, { id: 'r2', lease_id: inOwnedHome }, { id: 'r3', lease_id: inOtherHome }]);
  fake.seed('home_lease_photos', [{ id: 'p1', report_id: 'r1', storage_path: `${mine}/a.jpg` }, { id: 'p2', report_id: 'r2', storage_path: `${inOwnedHome}/b.jpg` }, { id: 'p3', report_id: 'r3', storage_path: `${inOtherHome}/c.jpg` }]);
  assert.deepEqual((await ownedLeasePhotoPaths(admin, USER)).sort(), [`${mine}/a.jpg`, `${inOwnedHome}/b.jpg`]);
});

test('notifiche rinviate: chi è uscito dalla casa non le riceve', async () => {
  const today = '2026-12-01';
  fake.seed('home_members', [{ home_id: 'h-altra', user_id: OWNER, role: 'owner' }]);
  fake.seed('push_subscriptions', [{ id: 'd1', user_id: USER, endpoint: 'https://push.example/1' }, { id: 'd2', user_id: OWNER, endpoint: 'https://push.example/2' }]);
  await deferPushes(admin, [
    { user_id: USER, dedupe_key: 'alert:contract:k1:2026-12-20', kind: 'contract', payload: { title: 'Contratto', body: 'b' }, home_id: 'h-altra' },
    { user_id: OWNER, dedupe_key: 'alert:contract:k1:2026-12-20', kind: 'contract', payload: { title: 'Contratto', body: 'b' }, home_id: 'h-altra' },
    { user_id: USER, dedupe_key: 'summary:2026-12-01', kind: 'digest', payload: { title: 'Riepilogo', body: 'b' } },
  ], today);
  const sent = [];
  const counts = { deferred_push_sent: 0, deferred_expired: 0, errors: [] };
  await processDeferredPushes(admin, { today, now: new Date('2026-12-01T10:00:00Z'), send: async device => sent.push(device.user_id), counts });
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(sent.sort(), [USER, OWNER].sort(), 'il riepilogo personale sì, l\'avviso della casa solo al membro');
  assert.equal(counts.deferred_expired, 1);
  assert.equal(fake.rows('push_deferred').length, 0);
});

test('file dei documenti senza riga: tolti dallo Storage, solo percorsi validi', async () => {
  const orphan = `${USER}/referto.pdf`;
  fake.state.rpc.v69_orphan_document_files = ({ max_rows }) => { assert.equal(max_rows, 200); return [{ name: orphan }, { name: '../fuori.pdf' }]; };
  const removed = await sweepOrphanDocuments(admin);
  assert.equal(removed, 1);
  assert.ok(fake.state.removed.some(r => JSON.stringify(r).includes(orphan)), JSON.stringify(fake.state.removed));
  assert.ok(!fake.state.removed.some(r => JSON.stringify(r).includes('fuori')));
  delete fake.state.rpc.v69_orphan_document_files;
  assert.equal(await sweepOrphanDocuments(admin), 0, 'senza la migrazione: niente');
});
