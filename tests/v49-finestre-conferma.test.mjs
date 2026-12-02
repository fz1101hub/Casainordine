// Secondo audit, A3: le conferme e le richieste di testo usano la finestra dell'app, non quelle
// del browser (window.confirm e window.prompt).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const app = new URL('../app/', import.meta.url);
const files = readdirSync(app).filter(name => name.endsWith('.jsx'));

test('Nessuna finestra nativa del browser nei componenti', () => {
  const found = [];
  for (const name of files.filter(n => n !== 'ConfirmDialog.jsx')) {
    const text = readFileSync(new URL(name, app), 'utf8');
    if (/window\.(confirm|prompt)\(|[^.\w]confirm\(|[^.\w]prompt\(/.test(text.replace(/askConfirm\(|askText\(/g, ''))) found.push(name);
  }
  assert.deepEqual(found, []);
});

// Finestra modale, nome = messaggio, focus su «Annulla», pulsanti tradotti, Esc / «Annulla» / clic fuori
// che non eliminano e una sola finestra nella pagina: scripts/prove-finestre.mjs nel browser.

test('Le conferme di cancellazione usano il pulsante rosso', () => {
  for (const [name, key] of [['HomeExtra.jsx', 'extra.archive.deleteConfirm'], ['SosProtection.jsx', 'sos.resetConfirm']]) {
    const text = readFileSync(new URL(name, app), 'utf8');
    assert.ok(text.includes(`askConfirm(${name === 'SosProtection.jsx' ? 't' : 'tr'}('${key}'),{danger:true})`), `${name} ${key}`);
  }
  // Spese e veicoli passano da deleteWithUndo (con «Annulla»): la conferma resta rossa.
  const hub = readFileSync(new URL('HouseholdHub.jsx', app), 'utf8');
  assert.ok(hub.includes('askConfirm(confirmText,{danger:true})') && hub.includes("deleteWithUndo('home_expenses',e.id,e.title,tr('family.deleteExpenseConfirmNamed'"), 'HouseholdHub spese');
});
