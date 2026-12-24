// Prestiti e chiavi (scelta dell'utente del 24 dicembre 2026, giro 12): lib/loans.mjs, l'avviso
// (lib/loan-alerts.mjs) e i collegamenti con Agenda, Home, calendario, backup e notifiche. Il database è in
// supabase/tests/v90_test.sql, il browser in scripts/prove-prestiti-chiavi.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loanState, loanGroups, keysOut, loanEvents, pendingLoans, normalizeLoan } from '../lib/loans.mjs';
import { loanAlertCopy, processLoanAlerts } from '../lib/loan-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, NO_HOME } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { SEARCH_SOURCES } from '../lib/search.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const TODAY = '2026-12-24';
const loan = (id, patch) => ({ id, user_id: 'anna', home_id: 'h1', kind: 'lent', title: id, person: 'Marco', copies: 1, since_on: '2026-12-01', due_on: null, remind: true, returned_on: null, notes: '', ...patch });
const drill = loan('Trapano', { due_on: '2026-12-20' }), pan = loan('Teglia', { kind: 'borrowed', due_on: '2026-12-25' }), keys = loan('Portone', { kind: 'key', person: 'Idraulico', copies: 2 }), back = loan('Scala', { returned_on: '2026-12-15' });

test('stato, ordine e copie in giro', () => {
  assert.deepEqual([drill, pan, keys, back, loan('x', { due_on: TODAY }), loan('y', { due_on: '2027-01-15' })].map(l => loanState(l, TODAY)), ['late', 'soon', 'out', 'closed', 'today', 'out']);
  const all = [back, keys, pan, drill, loan('Libro'), loan('Vecchio', { returned_on: '2026-12-20' })];
  assert.deepEqual(loanGroups(all, TODAY, ['lent', 'borrowed']).open.map(l => l.id), ['Trapano', 'Teglia', 'Libro'], 'prima in ritardo, poi vicini, poi senza data');
  assert.deepEqual(loanGroups(all, TODAY, ['lent', 'borrowed']).closed.map(l => l.id), ['Vecchio', 'Scala']);
  assert.equal(keysOut([...all, loan('z', { kind: 'key', copies: 3, returned_on: TODAY })]), 2, 'solo quelle non tornate');
});

test('dal modulo', () => {
  const ok = normalizeLoan({ kind: 'lent', title: '  Trapano  a percussione ', person: ' Marco ', copies: 5, since_on: TODAY, due_on: '2027-01-10', remind: true }, { today: TODAY }).value;
  assert.deepEqual([ok.title, ok.person, ok.copies, ok.due_on], ['Trapano a percussione', 'Marco', 1, '2027-01-10'], 'le copie solo per le chiavi');
  const error = patch => normalizeLoan({ kind: 'lent', title: 'Trapano', person: 'Marco', ...patch }, { today: TODAY }).error;
  assert.equal(error({ title: 'x' }), 'loans.error.title');
  assert.equal(error({ kind: 'key', title: '' }), 'loans.error.keys');
  assert.equal(error({ person: ' ' }), 'loans.error.person');
  assert.equal(error({ since_on: '2026-12-25' }), 'loans.error.since');
  assert.equal(error({ since_on: '2026-12-10', due_on: '2026-12-09' }), 'loans.error.due');
  assert.equal(error({ kind: 'key', copies: 21 }), 'loans.error.copies');
  assert.equal(error({}), undefined);
});

test('avvisi: il giorno, il giorno prima se è da restituire, poi una volta a settimana per un mese', () => {
  const at = (l, today) => pendingLoans([l], today).map(p => [p.event_date, p.when]);
  const lent = loan('x', { due_on: '2026-12-10' }), borrowed = { ...lent, kind: 'borrowed' };
  assert.deepEqual(at(lent, '2026-12-09'), []);
  assert.deepEqual(at(borrowed, '2026-12-09'), [['2026-12-09', 'tomorrow']]);
  assert.deepEqual(at(lent, '2026-12-10'), [['2026-12-10', 'today']]);
  assert.deepEqual(at(lent, '2026-12-12'), [['2026-12-10', 'late']], 'un giro saltato si recupera, con la stessa data: mai due volte');
  assert.deepEqual(at(lent, '2026-12-17'), [['2026-12-17', 'late']]);
  assert.deepEqual(at(lent, '2027-01-07'), [['2027-01-07', 'late']]);
  assert.deepEqual(at(lent, '2027-01-14'), [], 'dopo quattro settimane basta');
  assert.deepEqual(at({ ...lent, remind: false }, '2026-12-10'), []);
  assert.deepEqual(at({ ...lent, returned_on: '2026-12-09' }, '2026-12-10'), []);
  assert.deepEqual(loanAlertCopy({ ...drill, when: 'late' }, 'it'), { title: 'Non è ancora tornato: Trapano', body: 'Ce l’ha Marco · era per il 20 dic 2026' });
  assert.deepEqual(loanAlertCopy({ ...pan, when: 'tomorrow' }, 'en'), { title: 'To give back tomorrow: Teglia', body: 'It belongs to Marco' });
  assert.equal(loanAlertCopy({ ...keys, when: 'today' }, 'de').body, 'Schlüssel bei Idraulico');
  assert.throws(() => loanAlertCopy({ kind: 'gift', title: 'x', person: 'y', when: 'today' }), /Invalid/);
});

test('avviso nel lavoro giornaliero: a tutta la casa, niente errori senza la migrazione', async () => {
  const db = { home_loans: [drill, pan, back], home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }], user_language_preferences: [], user_alerts: [] };
  const admin = { from: name => { const filters = []; let written = null; const add = f => { filters.push(f); return b; };
    const b = { select: () => b, order: () => b, range: () => b, eq: (c, v) => add(r => r[c] === v), is: (c, v) => add(r => (r[c] ?? null) === v), in: (c, vs) => add(r => vs.includes(r[c])), gte: (c, v) => add(r => r[c] >= v), lte: (c, v) => add(r => r[c] <= v), upsert: rows => { written = rows; db[name].push(...rows); return b; },
      then: (ok, no) => Promise.resolve({ data: written || (db[name] || []).filter(r => filters.every(f => f(r))), error: null }).then(ok, no) }; return b; } };
  const counts = { errors: [] };
  await processLoanAlerts(admin, TODAY, counts, { configuredPush: () => false });
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(db.user_alerts.map(a => [a.user_id, a.kind, a.reference_id, a.event_date]).sort(), [['anna', 'loan', 'Teglia', TODAY], ['anna', 'loan', 'Trapano', '2026-12-20'], ['bruno', 'loan', 'Teglia', TODAY], ['bruno', 'loan', 'Trapano', '2026-12-20']]);
  const without = { errors: [] }, missing = {}; for (const k of ['select', 'order', 'range', 'eq', 'is', 'gte', 'lte']) missing[k] = () => missing; missing.then = ok => Promise.resolve({ data: null, error: { code: 'PGRST205' } }).then(ok);
  await processLoanAlerts({ from: () => missing }, TODAY, without);
  assert.deepEqual(without, { errors: [] });
});

test('Agenda, Home, calendario, backup, ricerca e notifiche', () => {
  assert.deepEqual(loanEvents([drill, pan, keys, back], '2026-12-01', '2026-12-31').map(e => e.id), ['Trapano', 'Teglia']);
  const items = agendaItems({ loans: [drill, pan] }, { from: '2026-12-21', to: '2026-12-27', today: TODAY });
  assert.deepEqual(items.map(i => [i.kind, i.tab, i.title, i.sub, i.detail, i.late]), [['loan', 'inventory', 'Trapano', 'lent', 'Marco', true], ['loan', 'inventory', 'Teglia', 'borrowed', 'Marco', false]]);
  assert.deepEqual(homeToday({ loans: [drill, pan] }, TODAY).map(i => [i.title, i.group]), [['Trapano', 'late'], ['Teglia', 'tomorrow']]);
  const ics = calendarText([], '20261224T090000Z', 'it', [], [], [{ uid: 'loan-1', date: '2026-12-25', key: 'loan', params: { loanKind: 'borrowed', title: 'Teglia', person: 'Zia Pina' } }]).replace(/\r\n /g, '');
  assert.match(ics, /SUMMARY:Da restituire: Teglia \(a Zia Pina\)/);
  assert.ok(BACKUP_TABLES.some(t => t.name === 'home_loans') && RESTORE_ORDER.includes('home_loans') && !NO_HOME.includes('home_loans'));
  assert.ok(SEARCH_SOURCES.some(s => s.table === 'home_loans' && s.tab === 'inventory'));
  assert.ok(pushKindAllowed({}, 'loan') && !pushKindAllowed({ push_loans: false }, 'loan'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_loans','extra\.alerts\.loans'\]/);
  assert.match(read('lib/daily-jobs.mjs'), /await processLoanAlerts\(admin,today,counts/);
});
