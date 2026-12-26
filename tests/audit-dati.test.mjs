// Backup, ripristino e moduli corretti dopo l'audit indipendente del 25 dicembre 2026 (rapporto «dati»). Il database
// (cestino, account, turni) è in supabase/tests/v97_test.sql.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';
import { BACKUP_TABLES, collectBackupTables } from '../lib/backup-tables.mjs';
import { prepareRows, restorePlan, runRestore } from '../lib/backup-restore.mjs';
import { changedFields, mergeList } from '../lib/changed-fields.mjs';
import { sweepOrphanDocuments } from '../lib/storage-cleanup.mjs';
import { friendlyError } from '../lib/friendly-error.mjs';

let fake, client;
before(async () => { fake = await startFakeSupabase(); client = createClient(fake.url, 'chiave-di-servizio-finta', { auth: { persistSession: false, autoRefreshToken: false } }); });
after(() => fake.close());
beforeEach(() => { fake.state.tables = {}; });

test('backup: ogni pagina è ordinata fino a una colonna unica, così nessuna riga si perde o si ripete', async () => {
  // Un database che, a parità di ordine, dà le righe ogni volta in un modo diverso (come Postgres).
  const rows = Array.from({ length: 1300 }, (_, n) => ({ id: `e${String(n).padStart(4, '0')}`, worker_id: 'w', hours: n })), orders = {};
  let turn = 0;
  const unstable = { from: name => { const by = []; const q = { select: () => q, in: () => q, eq: () => q, is: () => q, order: k => { by.push(k); orders[name] = by; return q; },
    range: async (from, to) => { const all = name === 'home_workers' ? [{ id: 'w' }] : name === 'home_worker_entries' ? rows : []; turn++;
      const list = [...all].sort((a, b) => { for (const k of by) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1; return turn % 2 ? 1 : -1; }); return { data: list.slice(from, to + 1), error: null }; } }; return q; } };
  const { tables } = await collectBackupTables(unstable, { homeId: 'h', userId: 'u' });
  assert.equal(new Set(tables.home_worker_entries.map(r => r.id)).size, 1300);
  for (const t of BACKUP_TABLES) if (orders[t.name]) assert.ok(t.unique === null || ['id', t.unique].includes(orders[t.name].at(-1)), `${t.name}: ${orders[t.name]}`);
});

test('backup: diecimila dosi non fermano tutto il resto', async () => {
  const many = { from: name => { const q = { select: () => q, in: () => q, eq: () => q, is: () => q, order: () => q, range: async (from, to) => ({ data: name === 'health_people' ? (from ? [] : [{ id: 'p' }]) : name === 'health_therapies' ? (from ? [] : [{ id: 't' }]) : name === 'health_doses' ? Array.from({ length: Math.max(0, Math.min(to + 1, 10002) - from) }, (_, n) => ({ id: `d${from + n}` })) : [], error: null }) }; return q; } };
  assert.equal((await collectBackupTables(many, { homeId: 'h', userId: 'u' })).tables.health_doses.length, 10002);
});

const restore = async (tables, { scope = 'h', members = ['anna', 'bruno'] } = {}) => runRestore(client, restorePlan({ tables, scope: { home_id: scope }, exportedAt: '2027-01-01' }, { homeId: 'h', userId: 'anna' }, { members }));

test('ripristino: chi non è più nella casa non blocca attività e registro', () => {
  const target = { homeId: 'h', userId: 'anna', members: ['anna', 'bruno'] };
  assert.deepEqual(prepareRows('house_tasks', [{ id: 'a', assigned_to: 'carla' }, { id: 'b', assigned_to: 'bruno' }], target).map(r => r.assigned_to), [null, 'bruno']);
  assert.equal(prepareRows('home_chore_log', [{ id: 'a', done_by_user: 'carla', done_by_name: 'Carla' }], target)[0].done_by_user, null);
  assert.equal(prepareRows('house_tasks', [{ id: 'a', assigned_to: 'bruno' }], { userId: 'anna' })[0].assigned_to, null, 'nello spazio personale nessun altro');
});

test('ripristino: due spese uguali restano due, e la voce del 730 segue quella nuova', async () => {
  const expense = id => ({ id, home_id: 'h', title: 'Caffè', category: 'Altro', amount: 3, incurred_on: '2027-01-02', paid_by: 'anna' }), share = (id, expense_id) => ({ id, expense_id, user_id: 'anna', amount: 3 });
  const file = { home_expenses: [expense('e1'), expense('e2')], home_expense_shares: [share('s1', 'e1'), share('s2', 'e2')], home_tax_items: [{ id: 't', home_id: 'h', description: 'Caffè', source: 'home_expense', source_id: 'e2' }] };
  fake.seed('homes', [{ id: 'h', owner_id: 'anna' }]);
  // Il finto Supabase non ha add_home_expense: qui la funzione dà un identificativo nuovo.
  const made = [], withRpc = { from: name => client.from(name), rpc: async (name, args) => { assert.equal(name, 'add_home_expense'); const id = `nuova${made.length}`; made.push(args); return { data: id, error: null }; } };
  const plan = restorePlan({ tables: file, scope: { home_id: 'h' } }, { homeId: 'h', userId: 'anna' }, { members: ['anna'] });
  const result = await runRestore(withRpc, plan);
  assert.equal(result.home_expenses.added, 2); assert.equal(fake.rows('home_tax_items')[0].source_id, 'nuova1');
  // Una è rimasta: torna solo l'altra.
  fake.state.tables = {}; made.length = 0; fake.seed('home_expenses', [expense('e1')]);
  const again = await runRestore(withRpc, plan); assert.deepEqual([again.home_expenses.present, again.home_expenses.added], [1, 1]);
});

test('ripristino: un figlio con lo stesso nome torna con i suoi movimenti', async () => {
  const taken = { from: name => { const real = client.from(name); return name !== 'home_allowances' ? real : { upsert: (rows, options) => (rows.some(r => r.name === 'Luca') ? { select: async () => ({ data: null, error: { code: '23505', message: 'uq_home_allowances_child' } }) } : real.upsert(rows, options)), update: v => real.update(v) }; } };
  const plan = restorePlan({ tables: { home_allowances: [{ id: 'a', home_id: 'h', name: 'Luca', amount_cents: 500 }], home_allowance_entries: [{ id: 'm', allowance_id: 'a', kind: 'extra', amount_cents: 100, on_date: '2027-01-01' }] }, scope: { home_id: 'h' } }, { homeId: 'h', userId: 'anna' }, { members: ['anna'] });
  const result = await runRestore(taken, plan);
  assert.equal(result.home_allowances.added, 1); assert.equal(fake.rows('home_allowances')[0].name, 'Luca (2)'); assert.equal(fake.rows('home_allowance_entries')[0].allowance_id, 'a');
});

test('ripristino: le voci rimaste ritrovano l\'immobile appena tornato, senza cambiare quelle già collegate ad altro', async () => {
  fake.seed('bills', [{ id: 'b1', home_id: 'h', property_id: null, title: 'Luce' }, { id: 'b2', home_id: 'h', property_id: 'altro', title: 'Gas' }]);
  const result = await restore({ home_properties: [{ id: 'p', home_id: 'h', name: 'Mare' }], bills: [{ id: 'b1', home_id: 'h', property_id: 'p', title: 'Luce' }, { id: 'b2', home_id: 'h', property_id: 'p', title: 'Gas' }] });
  assert.equal(result.home_properties.added, 1); assert.deepEqual(fake.rows('bills').map(b => b.property_id), ['p', 'altro']);
});

test('moduli: si salva solo quello che si è cambiato', () => {
  const chore = { title: 'Piatti', turn: 1, next_on: '2027-01-08', people: [{ name: 'Leo' }, { user_id: 'b', name: 'Bruno' }], reward_cents: null, every_days: 7 };
  assert.deepEqual(changedFields(chore, { ...chore, title: 'Lavare i piatti', people: [{ name: 'Leo' }, { name: 'Bruno', user_id: 'b' }] }), { title: 'Lavare i piatti' });
  assert.deepEqual(changedFields({ quantity: '4', threshold: 2, location: '' }, { quantity: 4, threshold: 3, location: '' }), { threshold: 3 });
  assert.deepEqual(changedFields({ a: null, b: 0, c: '' }, { a: undefined, b: null, c: null }), { b: null, c: null });
  assert.deepEqual(changedFields(undefined, { a: 1 }), { a: 1 });
  // L'altro telefono ha spuntato «b» e tolto «a»: qui si aggiunge «c».
  assert.deepEqual(mergeList(['b'], ['a'], ['a', 'c']), ['b', 'c']); assert.deepEqual(mergeList(['a', 'b'], ['a'], []), ['b']);
});

test('pulizia dei file: anche le foto dei verbali di una casa eliminata', async () => {
  const removed = [], id = '30000000-0000-0000-0000-000000000001';
  const admin = { rpc: async name => (name === 'v97_orphan_lease_files' ? { data: [{ name: `${id}/foto.jpg` }, { name: '../strano' }], error: null } : { data: [], error: null }), storage: { from: bucket => ({ remove: async paths => { removed.push([bucket, ...paths]); return { error: null }; } }) } };
  assert.equal(await sweepOrphanDocuments(admin), 1); assert.deepEqual(removed, [['lease-files', `${id}/foto.jpg`]]);
  assert.equal(await sweepOrphanDocuments({ rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }), 0, 'prima della migrazione');
});

test('casa con un contratto attivo: si capisce il perché anche nelle altre lingue', () => {
  const error = { code: 'P0001', message: 'C\'è un contratto d\'affitto attivo con un inquilino: segnalo come finito, poi elimina la casa.' };
  assert.equal(friendlyError(error, key => key), 'errors.activeLease');
});

test('un codice fatto di cifre è un testo: gli zeri davanti contano (secondo controllo)', () => {
  assert.deepEqual(changedFields({ account_reference: '12345' }, { account_reference: '0012345' }), { account_reference: '0012345' });
  assert.deepEqual(changedFields({ amount: 10, quantity: '1' }, { amount: '10.00', quantity: '1' }), {}, 'un importo uguale scritto in un altro modo no');
});

test('ogni sezione arriva con withSection: cambiando lingua resta aperta, senza rete lo dice (secondo controllo)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  for (const file of readdirSync(new URL('../app/', import.meta.url)).filter(f => f.endsWith('.jsx') && f !== 'LanguageProvider.jsx'))
    assert.doesNotMatch(readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8'), /useSection\('\w+'\)\s*\?\s*<|const ready ?= ?useSection\('/, file);
});
