// «Annulla» per contratti, letture e veicoli (lib/undo.mjs, migrate_v76).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { UNDOABLE_TABLES, binEntryTitle, findBinEntry } from '../lib/undo.mjs';
import { translate } from '../lib/i18n.mjs';

test('le tabelle con «Annulla» sono esattamente quelle che il cestino accetta (ultima migrazione)', () => {
  // L'ultima migrazione che scrive il vincolo per intero, più quelle dopo che aggiungono tabelle all'elenco che c'è (da v134: 'nome'::text).
  const dir = new URL('../supabase/', import.meta.url), files = readdirSync(dir).filter(f => /^migrate_v\d+.*\.sql$/.test(f)).map(f => ({ n: Number(f.match(/^migrate_v(\d+)/)[1]), sql: readFileSync(new URL(f, dir), 'utf8') })).filter(f => f.sql.includes('home_recycle_bin_source_table_check')).sort((a, b) => a.n - b.n);
  const full = files.findLastIndex(f => /check \(source_table in \(/.test(f.sql)), list = new Set(files[full].sql.match(/check \(source_table in \(([^)]*)\)\)/)[1].split(',').map(s => s.trim().replace(/'/g, '')));
  for (const f of files.slice(full + 1)) for (const [, name] of f.sql.matchAll(/'(\w+)'::text/g)) list.add(name);
  assert.deepEqual([...list].sort(), [...UNDOABLE_TABLES].sort());
});

test('nome della voce del cestino per ogni tipo', () => {
  assert.equal(binEntryTitle({ source_table: 'bills', snapshot: { title: 'Luce di Bruno' } }), 'Luce di Bruno');
  assert.equal(binEntryTitle({ source_table: 'home_contracts', snapshot: { supplier: 'Enel', service: 'Luce' } }), 'Enel · Luce');
  assert.equal(binEntryTitle({ source_table: 'meter_readings', snapshot: { meter_name: 'Luce casa', read_value: 1660.5, unit: 'kWh' } }), 'Luce casa · 1660.5 kWh');
  assert.equal(binEntryTitle({ source_table: 'home_vehicles', snapshot: { name: 'Panda', deadlines: [] } }), 'Panda');
  assert.equal(binEntryTitle({ source_table: 'home_expenses', snapshot: { title: 'Spesa Esselunga', shares: [] } }), 'Spesa Esselunga');
  assert.equal(binEntryTitle({ source_table: 'maintenance_assets', snapshot: { name: 'Caldaia', events: [] } }), 'Caldaia');
  // Dalla v83: un ritiro senza nome mostra il tipo di rifiuto, un giorno speciale la sua data.
  const tr = (key, params) => translate('it', key, params);
  assert.equal(binEntryTitle({ source_table: 'home_waste_rules', snapshot: { kind: 'paper', label: '', days: [] } }, tr), 'Carta e cartone');
  assert.equal(binEntryTitle({ source_table: 'home_waste_rules', snapshot: { kind: 'other', label: 'Sfalci', days: [] } }, tr), 'Sfalci');
  assert.equal(binEntryTitle({ source_table: 'home_waste_days', snapshot: { type: 'bulky', on_date: '2026-12-30' } }, tr, d => d), 'Ingombranti il 2026-12-30');
  assert.equal(binEntryTitle({ source_table: 'home_workers', snapshot: { name: 'Maria', entries: [] } }), 'Maria');
  assert.equal(binEntryTitle({ source_table: 'home_shopping', snapshot: {} }), '');
  assert.equal(binEntryTitle(null), '');
});

test('nessuna richiesta al cestino per tabelle senza «Annulla» o senza client', async () => {
  let asked = 0;
  const client = { from: () => { asked++; throw new Error('non doveva chiedere'); } };
  assert.equal(await findBinEntry(client, 'home_documents', 'x'), null);
  assert.equal(await findBinEntry(null, 'bills', 'x'), null);
  assert.equal(await findBinEntry(client, 'bills', ''), null);
  assert.equal(asked, 0);
});
