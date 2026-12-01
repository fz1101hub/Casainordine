import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES,languageStorageKey,normalizeLanguage,localeFor} from '../lib/i18n.mjs';

test('all supported account languages have distinct storage keys and valid locale identifiers',()=>{
  const codes=LANGUAGES.map(item=>item.code);
  assert.deepEqual([...codes].sort(),['de','en','es','fr','it','pt']);
  const ids=['user-a','user-b'];
  const keys=ids.map(id=>languageStorageKey(id));
  assert.equal(new Set(keys).size,ids.length);
  assert.notEqual(keys[0],languageStorageKey());
  for(const code of codes){
    assert.equal(normalizeLanguage(code),code);
    assert.doesNotThrow(()=>new Intl.DateTimeFormat(localeFor(code)).format(new Date('2026-11-06T12:00:00Z')));
  }
});

// La lingua della pagina dopo l'avvio, la scelta a mano che vince su una lettura lenta e il cambio
// di account senza la lingua dell'altra persona si provano nel browser: scripts/prove-lingua-account.mjs
// (1° dicembre 2026, al posto della ricerca nel testo di app/LanguageProvider.jsx).
