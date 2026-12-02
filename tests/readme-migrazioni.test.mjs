// Audit del 1° dicembre 2026: l'ordine di installazione nel README si era fermato alla v58, e la v60 del
// cron della salute era descritta solo nel suo file. Ogni migrazione deve comparire nel README.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

test('ogni file supabase/migrate_*.sql è nel README', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const files = readdirSync(new URL('../supabase/', import.meta.url)).filter(f => /^migrate_.*\.sql$/.test(f));
  assert.ok(files.length >= 50);
  assert.deepEqual(files.filter(f => !readme.includes(f)), []);
});

test('le migrazioni provate in CI seguono l\'ordine del README', () => {
  const full = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  // Solo l'elenco numerato dell'installazione (il nome di un file può comparire anche prima, nel testo).
  const readme = full.slice(full.indexOf("Ordine completo di installazione"), full.indexOf('Ogni script è in una sola transazione'));
  const script = readFileSync(new URL('../scripts/db-tests.sh', import.meta.url), 'utf8');
  const listed = script.match(/MIGRATIONS=\(([\s\S]*?)\)/)[1].split(/\s+/).filter(f => /^migrate_v\d+.*\.sql$/.test(f));
  const positions = listed.map(f => readme.indexOf(f));
  assert.ok(positions.every(p => p >= 0), `nel README: ${listed.filter((f, i) => positions[i] < 0)}`);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'stesso ordine');
});
