import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const page=source('app/MainApp.jsx'),v21=source('app/V21Hub.jsx'),v20=source('app/V20Hub.jsx'),push=source('app/PushSettings.jsx'),css=source('app/globals.css');

// Uscita (solo questo dispositivo, anche senza rete, nessuna sessione salvata) e collegamento QR (una
// volta sola) si provano nel browser: scripts/prove-cambio-casa.mjs. Qui resta l'ordine delle notifiche,
// che nel browser senza schermo non si può iscrivere.
test('Uscita: prima si cancellano le notifiche dell’account (serve ancora il token), poi si esce',()=>{
  const fn=page.match(/async function signOut\(\)\{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(fn,'signOut esiste');
  assert.match(fn,/method:'DELETE'[\s\S]*\/api\/push\/subscribe|\/api\/push\/subscribe[\s\S]*method:'DELETE'/);
  assert.match(fn,/subscription\.unsubscribe\(\)/);
  assert.ok(fn.indexOf('unsubscribe')<fn.indexOf("signOut({scope:'local'})"),'prima le notifiche, poi l’uscita');
});
test('Notifiche: risultano attive solo se l’iscrizione del browser è dell’account corrente',()=>{
  assert.match(push,/subscriptions\.some\(x=>x\.endpoint===subscription\.endpoint\)/);
  assert.match(push,/if\(existing&&enabled\)/);
});
test('Voti: nessun upsert (servirebbe il permesso di modificare decision_id e user_id)',()=>{
  const fn=v21.match(/async function vote\(decisionId,choice\)\{([\s\S]*?)briefingCopy\.voteSaved\);\}/)?.[1];
  assert.ok(fn);
  assert.doesNotMatch(fn,/\.upsert\(/);
  assert.match(fn,/first\.error\?\.code!=='23505'/);
  assert.match(fn,/\.update\(\{choice\}\)\.eq\('decision_id',decisionId\)\.eq\('user_id',user\.id\)/);
});
test('Moduli V21: si svuotano solo dopo un salvataggio riuscito; l’inventario dimentica foto e oggetto',()=>{
  assert.match(v21,/const saved=await add\('home_inventory_items'[\s\S]*?if\(saved\)setInventory\(s=>\(\{\.\.\.s,name:'',serial_number:'',estimated_value:'0',notes:'',document_id:'',asset_id:''\}\)\)/);
  assert.match(v21,/const saved=await add\('home_decisions'[\s\S]*?if\(saved\)setDecision\(/);
});
test('V20: lo stato delle caselle arriva dall’API, non dalla tabella con le credenziali',()=>{
  assert.doesNotMatch(v20,/from\('mail_connections'\)/);
  assert.match(v20,/fetch\('\/api\/mail\/connections'/);
});
test('Stampa: la regola di HomeExtra non nasconde più le etichette QR di V21',()=>{
  assert.match(css,/\.extra-main:has\(>\.extra-print-only\)>div:not\(\.extra-print-only\)\{display:none!important\}/);
  assert.doesNotMatch(css,/@media print\{\.extra-main>div:not\(\.extra-print-only\)/);
});
