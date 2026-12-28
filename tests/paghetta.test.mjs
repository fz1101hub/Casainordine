// Paghetta dei figli (scelta dell'utente del 24 dicembre 2026, giro 12): lib/allowance.mjs, l'avviso del
// mattino (lib/allowance-alerts.mjs), il compenso delle faccende e i collegamenti con Agenda, Home,
// calendario, backup e notifiche. Il database è in supabase/tests/v89_test.sql, il browser in
// scripts/prove-paghetta.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextAllowanceDay, allowanceSummary, childOf, allowanceEvents, normalizeAllowance, normalizeEntry, normalizeGoal, toCents } from '../lib/allowance.mjs';
import { allowanceAlertCopy, processAllowanceAlerts } from '../lib/allowance-alerts.mjs';
import { normalizeChore } from '../lib/chores.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, NO_HOME, LINKS, prepareRows } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { SEARCH_SOURCES } from '../lib/search.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const TODAY = '2026-12-24';
const luca = { id: 'luca', user_id: 'anna', home_id: 'h1', name: 'Luca', child_user: null, amount_cents: 500, every: 'week', day: 6, paused: false, next_on: '2026-12-26' };
const entry = (id, patch) => ({ id, allowance_id: 'luca', goal_id: null, kind: 'extra', amount_cents: 100, on_date: '2026-12-20', note: '', ...patch });

test('giorno della paghetta: gli stessi casi del database', () => {
  // Come in supabase/tests/v89_test.sql.
  const week = [[6, '2026-12-24', '2026-12-26'], [4, '2026-12-24', '2026-12-31'], [7, '2026-12-24', '2026-12-27'], [1, '2026-12-27', '2026-12-28']];
  for (const [day, after, next] of week) assert.equal(nextAllowanceDay('week', day, after), next, `settimana ${day} dopo ${after}`);
  const month = [[31, '2027-01-31', '2027-02-28'], [31, '2027-02-28', '2027-03-31'], [30, '2028-01-31', '2028-02-29'], [1, '2026-12-24', '2027-01-01'], [24, '2026-12-24', '2027-01-24'], [25, '2026-12-24', '2026-12-25']];
  for (const [day, after, next] of month) assert.equal(nextAllowanceDay('month', day, after), next, `mese ${day} dopo ${after}`);
});

test('saldo, soldi messi da parte e obiettivi', () => {
  const goals = [{ id: 'bici', allowance_id: 'luca', title: 'Bici', target_cents: 15000, done_on: null }, { id: 'libro', allowance_id: 'luca', title: 'Libro', target_cents: 1000, done_on: '2026-12-10' }, { id: 'altro', allowance_id: 'sara', title: 'X', target_cents: 1, done_on: null }];
  const entries = [entry('a', { kind: 'allowance', amount_cents: 500, on_date: '2026-12-19' }), entry('b', { kind: 'chore', amount_cents: 50 }), entry('c', { kind: 'chore', amount_cents: 50, on_date: '2026-11-30' }), entry('d', { amount_cents: 6000 }),
    entry('e', { kind: 'spend', amount_cents: -350 }), entry('f', { kind: 'goal', goal_id: 'bici', amount_cents: -5000 }), entry('g', { kind: 'goal', goal_id: 'bici', amount_cents: 500 }), entry('h', { kind: 'goal', goal_id: 'libro', amount_cents: -1000 }), entry('i', { allowance_id: 'sara', amount_cents: 9999 })];
  const s = allowanceSummary(luca, entries, goals, TODAY);
  assert.deepEqual([s.balance, s.saved, s.chores], [750, 4500, 50], 'il saldo è la somma; da parte solo gli obiettivi aperti; faccende di questo mese');
  assert.deepEqual(s.open.map(g => [g.id, g.saved_cents, g.percent, g.missing_cents]), [['bici', 4500, 30, 10500]]);
  assert.deepEqual(s.done.map(g => [g.id, g.saved_cents]), [['libro', 1000]]);
  assert.equal(s.entries.length, 8);
  assert.deepEqual(s.entries.at(-1).id, 'c', 'i più recenti in alto');
  // Obiettivo superato: la barra si ferma a cento.
  assert.equal(allowanceSummary(luca, [entry('x', { kind: 'goal', goal_id: 'bici', amount_cents: -20000 })], goals, TODAY).open[0].percent, 100);
});

test('dal modulo: figlio, movimenti e obiettivi', () => {
  const ok = normalizeAllowance({ name: ' Luca  Rossi ', amount: '5,50', every: 'week', day: '4' }, { today: TODAY });
  assert.deepEqual([ok.value.name, ok.value.amount_cents, ok.value.next_on], ['Luca Rossi', 550, TODAY], 'oggi è giovedì: la prima è oggi');
  assert.deepEqual(normalizeAllowance({ name: 'Sara', amount: '', day: 6 }, { today: TODAY }).value.next_on, null, 'senza importo guadagna solo con le faccende');
  assert.equal(normalizeAllowance({ name: 'Luca', amount: '5', day: 6, paused: true }, { today: TODAY }).value.next_on, null);
  // Cambia solo l'importo: la prossima data resta; cambia il giorno: si ricalcola.
  const current = { ...luca, next_on: '2027-01-02' };
  assert.equal(normalizeAllowance({ id: 'luca', name: 'Luca', amount: '6', every: 'week', day: 6 }, { today: TODAY, current }).value.next_on, '2027-01-02');
  assert.equal(normalizeAllowance({ id: 'luca', name: 'Luca', amount: '6', every: 'week', day: 7 }, { today: TODAY, current }).value.next_on, '2026-12-27');
  const error = (form, options) => normalizeAllowance({ name: 'Luca', amount: '5', every: 'week', day: 6, ...form }, { today: TODAY, ...options }).error;
  assert.equal(error({ name: ' ' }), 'allowance.error.name');
  assert.equal(error({ name: 'LUCA' }, { others: [luca] }), 'allowance.error.duplicate');
  assert.equal(error({ amount: '1000,01' }), 'allowance.error.amount');
  assert.equal(error({ amount: 'x' }), 'allowance.error.amount');
  assert.equal(error({ day: 8 }), 'allowance.error.day');
  assert.equal(error({ child_user: 'z' }, { homeId: 'h1', members: [{ user_id: 'b' }] }), 'allowance.error.member');
  assert.deepEqual(normalizeEntry({ kind: 'spend', amount: '3.50', on_date: TODAY, note: ' Figurine ' }, { today: TODAY }).value, { kind: 'spend', amount_cents: -350, on_date: TODAY, note: 'Figurine' });
  assert.equal(normalizeEntry({ kind: 'save', goal_id: 'bici', amount: '10', on_date: TODAY }, { today: TODAY }).value.amount_cents, -1000);
  assert.equal(normalizeEntry({ kind: 'take', goal_id: 'bici', amount: '10', on_date: TODAY }, { today: TODAY }).value.amount_cents, 1000);
  assert.equal(normalizeEntry({ kind: 'extra', amount: '0', on_date: TODAY }, { today: TODAY }).error, 'allowance.error.entryAmount');
  assert.equal(normalizeEntry({ kind: 'extra', amount: '1', on_date: '2026-12-25' }, { today: TODAY }).error, 'allowance.error.date');
  assert.deepEqual(normalizeGoal({ title: 'Bici', target: '150' }).value, { title: 'Bici', target_cents: 15000 });
  assert.equal(normalizeGoal({ title: 'B', target: '150' }).error, 'allowance.error.goalTitle');
  assert.equal(normalizeGoal({ title: 'Bici', target: '' }).error, 'allowance.error.goalTarget');
  assert.deepEqual([toCents('0.1'), toCents(''), toCents('dieci')], [10, null, null]);
});

test('faccende che valgono: compenso e a chi va', () => {
  const form = { title: 'Apparecchiare', every_days: 1, next_on: TODAY, people: [{ name: 'Luca' }] };
  assert.ok(!('reward_cents' in normalizeChore(form, {}).value), 'senza compenso non si manda la colonna (migrazione non ancora eseguita)');
  assert.equal(normalizeChore({ ...form, reward: '0.5' }, {}).value.reward_cents, 50);
  assert.equal(normalizeChore({ ...form, reward: '', reward_cents: 50 }, {}).value.reward_cents, null, 'tolto');
  assert.equal(normalizeChore({ ...form, reward: '101' }, {}).error, 'chores.error.reward');
  const list = [luca, { id: 'bruno', name: 'Bruno', child_user: 'b' }];
  assert.equal(childOf({ name: ' luca' }, list)?.id, 'luca');
  assert.equal(childOf({ name: 'B.', user_id: 'b' }, list)?.id, 'bruno', 'dall\'account');
  assert.equal(childOf({ name: 'Anna', user_id: 'a' }, list), null);
});

test('Agenda, Home e calendario: quelle già arrivate e le prossime', () => {
  const entries = [{ allowance_id: 'luca', kind: 'allowance', on_date: '2026-12-19', amount_cents: 500 }];
  assert.deepEqual(allowanceEvents([luca], entries, '2026-12-14', '2027-01-03').map(e => e.date), ['2026-12-19', '2026-12-26', '2027-01-02']);
  assert.deepEqual(allowanceEvents([{ ...luca, next_on: null }], [], TODAY, '2027-12-31'), [], 'in pausa');
  const items = agendaItems({ allowances: [luca], allowanceEntries: [] }, { from: '2026-12-21', to: '2026-12-27', today: TODAY });
  assert.deepEqual(items.map(i => [i.kind, i.tab, i.title, i.cents, i.late]), [['allowance', 'savings', 'Luca', 500, false]]);
  // Oggi: il server l'ha già segnata e la prossima data è andata avanti, ma in Home si vede lo stesso.
  const today = homeToday({ allowances: [{ ...luca, day: 4, next_on: '2026-12-31' }], allowanceEntries: [{ allowance_id: 'luca', kind: 'allowance', on_date: TODAY, amount_cents: 500 }] }, TODAY);
  assert.deepEqual(today.map(i => [i.kind, i.group]), [['allowance', 'today']]);
  const ics = calendarText([], '20261224T090000Z', 'it', [], [], [{ uid: 'allowance-luca', date: '2026-12-26', key: 'allowance', params: { name: 'Luca', allowanceCents: 500 } }]).replace(/\r\n /g, '');
  assert.match(ics, /SUMMARY:Paghetta di Luca: 5\\,00/);
});

test('avviso del mattino: prima si segnano, poi un avviso per casa a chi può scrivere', async () => {
  assert.deepEqual(allowanceAlertCopy([{ name: 'Luca', cents: 500 }, { name: 'Sara', cents: 300 }], 'it').body.replace(/\u00a0/g, ' '), 'Luca 5,00 € · Sara 3,00 €');
  assert.throws(() => allowanceAlertCopy([], 'it'), /Invalid/);
  const calls = [], db = {
    home_allowance_entries: [{ id: 'e1', allowance_id: 'luca', kind: 'allowance', on_date: TODAY, amount_cents: 500 }, { id: 'e2', allowance_id: 'sara', kind: 'allowance', on_date: TODAY, amount_cents: 300 }, { id: 'e3', allowance_id: 'luca', kind: 'chore', on_date: TODAY, amount_cents: 50 }],
    home_allowances: [luca, { ...luca, id: 'sara', name: 'Sara' }], home_members: [{ home_id: 'h1', user_id: 'anna', role: 'owner' }, { home_id: 'h1', user_id: 'luca-u', role: 'viewer' }], user_language_preferences: [], user_alerts: [],
  };
  const admin = { rpc: async (name, args) => { calls.push([name, args]); return { data: 2, error: null }; }, from: name => { const filters = []; let written = null, head = false; const add = f => { filters.push(f); return b; };
    const b = { select: (_, o) => { head = Boolean(o?.head); return b; }, lte: (c, v) => add(r => r[c] <= v), order: () => b, range: () => b, eq: (c, v) => add(r => r[c] === v), in: (c, vs) => add(r => vs.includes(r[c])), upsert: rows => { written = rows; db[name].push(...rows); return b; },
      then: (ok, no) => Promise.resolve({ data: written || (db[name] || []).filter(r => filters.every(f => f(r))), count: head ? (db[name] || []).filter(r => filters.every(f => f(r))).length : null, error: null }).then(ok, no) }; return b; } };
  const counts = { errors: [] };
  await processAllowanceAlerts(admin, TODAY, counts, { configuredPush: () => false });
  assert.deepEqual(calls, [['v89_allowance_credit', { p_day: TODAY, p_everywhere: true }]]);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual([counts.allowances_credited, counts.allowance_alerts], [2, 1]);
  assert.deepEqual(db.user_alerts.map(a => [a.user_id, a.kind, a.reference_id, a.event_date]), [['anna', 'allowance', 'luca', TODAY]], 'non a chi legge soltanto');
  // Senza la migrazione niente errori.
  const without = { errors: [] };
  await processAllowanceAlerts({ rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }, TODAY, without);
  assert.deepEqual(without, { errors: [] });
});

test('backup, ripristino, ricerca e notifiche', () => {
  const names = ['home_allowances', 'home_allowance_goals', 'home_allowance_entries'];
  for (const name of names) assert.ok(BACKUP_TABLES.some(t => t.name === name) && RESTORE_ORDER.includes(name), name);
  assert.ok(RESTORE_ORDER.indexOf('home_chore_log') < RESTORE_ORDER.indexOf('home_allowance_entries') && RESTORE_ORDER.indexOf('home_allowance_goals') < RESTORE_ORDER.indexOf('home_allowance_entries'), 'prima ciò a cui i movimenti sono collegati');
  assert.ok(NO_HOME.includes('home_allowance_goals') && NO_HOME.includes('home_allowance_entries') && !NO_HOME.includes('home_allowances'));
  assert.deepEqual([LINKS.allowance_id, LINKS.goal_id, LINKS.chore_log_id], ['home_allowances', 'home_allowance_goals', 'home_chore_log']);
  const row = { ...luca, child_user: 'b' };
  assert.equal(prepareRows('home_allowances', [row], { homeId: 'h2', userId: 'anna', members: ['anna'] })[0].child_user, null, 'account di un\'altra casa');
  assert.equal(prepareRows('home_allowances', [row], { homeId: 'h1', userId: 'anna', members: ['anna', 'b'] })[0].child_user, 'b');
  assert.ok(SEARCH_SOURCES.filter(s => s.type.startsWith('allowance') && s.tab === 'savings').length === 2);
  assert.ok(pushKindAllowed({}, 'allowance') && !pushKindAllowed({ push_allowance: false }, 'allowance'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_allowance','extra\.alerts\.allowance'\]/);
  assert.match(read('lib/daily-jobs.mjs'), /await processAllowanceAlerts\(admin,today,counts/);
  // Una sola volta per giorno anche se la chiedono insieme il server e due persone.
  assert.match(read('supabase/migrate_v89_paghetta.sql'), /create unique index if not exists uq_home_allowance_entries_day on public\.home_allowance_entries\(allowance_id, on_date\) where kind = 'allowance'/);
});
