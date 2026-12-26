// Avvisi che non si coprono (lib/toast.mjs): errore e riuscita della stessa azione insieme.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextToast, TOAST_PAIR_MS } from '../lib/toast.mjs';

test('errore di ricarica e poi «salvato»: si vedono tutti e due, prima la riuscita, ed è un errore', () => {
  const failed = nextToast(null, 'Non riesco a ricaricare i dati: rete assente.', { error: true, now: 1000 });
  assert.deepEqual(failed, { text: 'Non riesco a ricaricare i dati: rete assente.', error: true, at: 1000 });
  const both = nextToast(failed, 'Pagamento registrato.', { now: 1200, sameAction: true });
  assert.equal(both.text, 'Pagamento registrato. Non riesco a ricaricare i dati: rete assente.');
  assert.equal(both.error, true);
  // Anche con una rete lenta: conta che sia la stessa azione, non quanto tempo è passato.
  assert.equal(nextToast(failed, 'Voce eliminata.', { now: 9000, sameAction: true }).error, true);
  // Un altro messaggio subito dopo non si accoda ancora: sostituisce.
  assert.deepEqual(nextToast(both, 'Bolletta salvata.', { now: 1300 }), { text: 'Bolletta salvata.', error: false, at: 1300 });
});

test('«salvato» e poi l’errore: anche così insieme', () => {
  const ok = nextToast(null, 'Bolletta salvata.', { now: 0 });
  const both = nextToast(ok, 'Non riesco a ricaricare i dati.', { error: true, now: 300 });
  assert.equal(both.text, 'Bolletta salvata. Non riesco a ricaricare i dati.');
  assert.equal(both.error, true);
});

test('oltre la finestra, due errori, due messaggi normali, testo uguale o vuoto: come prima', () => {
  const failed = nextToast(null, 'Errore.', { error: true, now: 0 });
  assert.equal(TOAST_PAIR_MS, 15000, 'copre i tentativi di supabase-js (1 + 2 + 4 secondi)');
  const saved = nextToast(null, 'Salvato.', { now: 0 });
  assert.equal(nextToast(saved, 'Errore.', { error: true, now: 8000 }).text, 'Salvato. Errore.', 'errore arrivato dopo i tentativi');
  // Si sbaglia, si corregge, si salva: la riuscita non porta con sé l'errore di prima (audit del 25 dicembre 2026).
  assert.deepEqual(nextToast(failed, 'Salvato.', { now: 3000 }), { text: 'Salvato.', error: false, at: 3000 });
  assert.deepEqual(nextToast(failed, 'Salvato.', { now: TOAST_PAIR_MS + 1 }), { text: 'Salvato.', error: false, at: TOAST_PAIR_MS + 1 });
  assert.deepEqual(nextToast(failed, 'Altro errore.', { error: true, now: 10 }), { text: 'Altro errore.', error: true, at: 10 });
  assert.deepEqual(nextToast(nextToast(null, 'Uno.', { now: 0 }), 'Due.', { now: 10 }), { text: 'Due.', error: false, at: 10 });
  assert.deepEqual(nextToast(failed, 'Errore.', { now: 10 }), { text: 'Errore.', error: false, at: 10 }, 'stesso testo: niente doppione');
  assert.equal(nextToast(failed, '   ', { now: 10 }), failed, 'vuoto: resta quello che c’è');
  assert.equal(nextToast(null, ''), null);
});
