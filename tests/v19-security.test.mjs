// Moduli della v19 (immobili, documenti, letture, contratti, manutenzioni, ricevute).
// Regole di accesso, percorsi dei file e conferma delle ricevute sono provati sul database vero:
// supabase/tests/regole_tabelle_test.sql (ogni tabella, anche futura, e i file dei documenti) e
// sicurezza_funzioni_test.sql (confirm_payment_receipt). Qui prima si cercavano pezzi di testo nel file
// SQL (sostituito il 1° dicembre 2026, «Prove più solide»).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeBackup } from '../lib/home-insights.mjs';

test('le ricevute si confermano solo con la funzione del database', () => {
  const extra = readFileSync(new URL('../app/HomeExtra.jsx', import.meta.url), 'utf8');
  assert.match(extra, /client\.rpc\('confirm_payment_receipt'/);
  assert.doesNotMatch(extra, /from\('payment_receipts'\)\.update/);
});

test('l\'archivio esportato non contiene i percorsi dei file né segreti', () => {
  const backup = safeBackup({ notice: 'n', documents: [{ id: 'd1', name: 'Contratto.pdf', storage_path: 'u1/segreto.pdf', mime_type: 'application/pdf' }],
    bills: [{ id: 'b1', title: 'Luce', amount: 10 }] });
  assert.deepEqual(backup.documents, [{ id: 'd1', name: 'Contratto.pdf', mime_type: 'application/pdf' }]);
  assert.ok(!JSON.stringify(backup).includes('segreto.pdf'));
  assert.equal(backup.format, 'casa-in-ordine-backup');
  assert.doesNotMatch(readFileSync(new URL('../app/HomeExtra.jsx', import.meta.url), 'utf8'), /MAIL_TOKEN_ENCRYPTION_KEY/);
});
