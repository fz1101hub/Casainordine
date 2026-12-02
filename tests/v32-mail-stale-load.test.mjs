import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app/MailImporter.jsx', import.meta.url), 'utf8');

test('mail list loads invalidate stale responses on refresh and unmount', () => {
  assert.match(source, /useRef\(0\)/);
  assert.match(source, /const generation = \+\+loadGeneration\.current/);
  assert.match(source, /if\(generation !== loadGeneration\.current\)return/);
  assert.match(source, /if\(generation === loadGeneration\.current\)notify\(friendlyError\(e,tr\)(,\{error:true\})?\)/);
  assert.match(source, /if\(generation === loadGeneration\.current\)setLoading\(false\)/);
  assert.match(source, /const generations=loadGeneration;\n\s*loadNow\(\);\n\s*return \(\)=>\{generations\.current\+\+;\}/);
  // Le risposte non dipendono dalla lingua: cambiare lingua non ricarica le caselle (loadNow ha
  // un'identità fissa, app/use-stable.js).
  assert.match(source, /const loadNow=useStableCallback\(load\);/);
  assert.match(source, /\[client,refresh,loadNow\]\);/);
});
