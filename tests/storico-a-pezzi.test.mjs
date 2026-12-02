// Storico caricato a pezzi (controllo di velocità del 1 dicembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { historyStart, mergeById } from '../lib/history-window.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('inizio dello storico: il 1° gennaio dell’anno scorso', () => {
  assert.equal(historyStart('2026-12-01'), '2025-01-01');
  assert.equal(historyStart('2027-01-01'), '2026-01-01');
  assert.equal(historyStart(''), null);
});

test('unione senza doppioni e in ordine', () => {
  const byDate = (a, b) => b.d.localeCompare(a.d);
  assert.deepEqual(mergeById([{ id: 1, d: '2026' }, { id: 2, d: '2025' }], [{ id: 2, d: '2025' }, { id: 3, d: '2023' }, null], byDate).map(r => r.id), [1, 2, 3]);
  assert.deepEqual(mergeById([], []), []);
});

test('le pagine leggono lo storico recente e il resto a richiesta', () => {
  const health = read('app/Health.jsx');
  assert.match(health, /\.or\(`schedule_key\.not\.is\.null,done_on\.is\.null,on_date\.gte\.\$\{from\}`\)/, 'tappe dei piani e visite da fare sempre tutte');
  assert.match(health, /from\('health_expenses'\)[^\n]*\.gte\('spent_on', from\)/);
  assert.match(health, /<OlderHistory from=\{olderFrom\} onLoad=\{loadOlder\} \/>/);
  for (const [file, table] of [['app/Pets.jsx', 'home_pet_log'], ['app/Garden.jsx', 'home_garden_log']]) {
    const src = read(file);
    assert.match(src, new RegExp(`from\\('${table}'\\)[^\\n]*\\.gte\\('done_on', historyStart\\(todayRome\\(\\)\\)\\)`), file);
    assert.match(src, new RegExp(`from\\('${table}'\\)[^\\n]*\\.lt\\('done_on', from\\)`), file);
    assert.match(src, /<OlderHistory from=\{olderFrom\} onLoad=\{loadOlder\} \/>/, file);
  }
  assert.match(read('app/Taxes.jsx'), /\.gte\('tax_year', firstYear\)/);
  for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) for (const key of ['older.show', 'older.loading', 'older.none']) assert.ok(TRANSLATIONS[lang][key], `${lang} ${key}`);
});
