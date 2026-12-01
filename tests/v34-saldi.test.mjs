import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

// Il calcolo nel database (tutte le spese, solo per i membri) è provato sul database vero:
// supabase/tests/prove_solide_test.sql (1° dicembre 2026, al posto della ricerca nel testo SQL).
test('Saldi: l’app usa la funzione e ripiega sul calcolo precedente se la migrazione manca',()=>{
  const hub=source('app/HouseholdHub.jsx');
  assert.match(hub,/client\.rpc\('v33_home_balances',\{home:homeId\}\)/);
  assert.match(hub,/const balanceCents=totals\.error\?null:/);
  // Dalla v4.1 il calcolo passa da balanceRows (lib/member-names.mjs), che aggiunge gli ex membri.
  assert.match(hub,/balanceRows\(\{members:rows\.members,former:rows\.former,balanceCents:rows\.balanceCents,fallback:userId=>signedMemberBalance\(/);
  assert.ok(hub.indexOf("client.rpc('v33_home_balances'")<hub.indexOf('if(seq!==loadSeq.current)return;'),'anche la risposta dei saldi passa dal controllo delle risposte superate');
});
