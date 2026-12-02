// Cronologia con filtri (lib/history-filter.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HISTORY_TABLES, EMPTY_HISTORY_FILTER, SYSTEM_ACTOR, isFiltered, auditMatches, binMatches, filterAuditQuery } from '../lib/history-filter.mjs';
import { UNDOABLE_TABLES } from '../lib/undo.mjs';
import { translate } from '../lib/i18n.mjs';

const A = 'anna', B = 'bruno';
const rows = [
  { id: 1, source_table: 'bills', actor_id: A, action: 'INSERT' },
  { id: 2, source_table: 'bills', actor_id: B, action: 'DELETE' },
  { id: 3, source_table: 'utilities', actor_id: null, action: 'UPDATE' },
];
const pick = filter => rows.filter(r => auditMatches(r, filter)).map(r => r.id);

test('filtri per tipo, persona (anche «processo automatico») e azione', () => {
  assert.equal(isFiltered(EMPTY_HISTORY_FILTER), false);
  assert.deepEqual(pick(EMPTY_HISTORY_FILTER), [1, 2, 3]);
  assert.deepEqual(pick({ ...EMPTY_HISTORY_FILTER, table: 'bills' }), [1, 2]);
  assert.deepEqual(pick({ ...EMPTY_HISTORY_FILTER, actor: B }), [2]);
  assert.deepEqual(pick({ ...EMPTY_HISTORY_FILTER, actor: SYSTEM_ACTOR }), [3]);
  assert.deepEqual(pick({ table: 'bills', actor: A, action: 'DELETE' }), []);
  assert.deepEqual(pick({ ...EMPTY_HISTORY_FILTER, action: 'DELETE' }), [2]);
});

test('il cestino segue gli stessi filtri: tipo, chi ha eliminato, solo «Eliminazione»', () => {
  const bin = { source_table: 'bills', deleted_by: B };
  assert.equal(binMatches(bin, { ...EMPTY_HISTORY_FILTER, table: 'bills', actor: B }), true);
  assert.equal(binMatches(bin, { ...EMPTY_HISTORY_FILTER, actor: A }), false);
  assert.equal(binMatches(bin, { ...EMPTY_HISTORY_FILTER, action: 'INSERT' }), false);
  assert.equal(binMatches(bin, { ...EMPTY_HISTORY_FILTER, action: 'DELETE' }), true);
});

test('la query al registro riceve i filtri giusti', () => {
  const calls = [];
  const q = { eq: (k, v) => { calls.push(['eq', k, v]); return q; }, is: (k, v) => { calls.push(['is', k, v]); return q; } };
  filterAuditQuery(q, { table: 'bills', actor: SYSTEM_ACTOR, action: 'UPDATE' });
  assert.deepEqual(calls, [['eq', 'source_table', 'bills'], ['is', 'actor_id', null], ['eq', 'action', 'UPDATE']]);
});

test('ogni tipo del registro ha un nome in sei lingue; i tipi con «Annulla» sono tra questi', () => {
  for (const table of HISTORY_TABLES) for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) {
    assert.notEqual(translate(lang, `history.table.${table}`), `history.table.${table}`, `${lang} ${table}`);
  }
  for (const table of UNDOABLE_TABLES) assert.ok(HISTORY_TABLES.includes(table), table);
});

test('le tabelle del registro coincidono con quelle che hanno il trigger nelle migrazioni', () => {
  const sql = ['migrate_v20.sql', 'migrate_v21.sql'].map(f => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const table of ['bills', 'utilities', 'house_tasks', 'home_shopping', 'home_expenses', 'home_contracts', 'home_savings_goals', 'home_move_plans', 'pagopa_notices',
    'home_emergency_cards', 'home_inventory_items', 'home_vacation_plans', 'home_decisions', 'home_refund_expectations']) {
    assert.ok(sql.includes(`'${table}'`) && HISTORY_TABLES.includes(table), table);
  }
});
