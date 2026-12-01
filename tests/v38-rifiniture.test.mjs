import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// La funzione dei documenti fuori dall'API, le regole dei file, un indice per ogni chiave esterna e i
// permessi di colonna della lista della spesa sono provati sul database vero:
// supabase/tests/prove_solide_test.sql (1° dicembre 2026, al posto della ricerca nel testo SQL).
// Resta qui il contenuto del file della v33, che conta se qualcuno lo riesegue.
test('v33 rieseguita dopo la v38 non rimette la funzione dei documenti nell API', () => {
  const v33=readFileSync(new URL('../supabase/migrate_v33_audit.sql',import.meta.url),'utf8').replace(/--[^\n]*/g,'');
  assert.match(v33,/create or replace function private\.v33_shared_document_home\(path text\)/);
  assert.doesNotMatch(v33,/create or replace function public\.v33_shared_document_home/);
  assert.doesNotMatch(v33,/grant usage on schema private/);
  for(const policy of ['v19_download_allowed','v19_delete_allowed']){
    const body=v33.split(`create policy ${policy}`)[1].split(';')[0];
    assert.match(body,/private\.v33_shared_document_home\(objects\.name\)/);
  }
});
