// Condominio (scelta dell'utente del 24 dicembre 2026, giro 11): lib/condo.mjs, l'avviso delle assemblee
// (lib/condo-alerts.mjs) e i collegamenti con Agenda, calendario, riepilogo, backup e notifiche. Il database
// è in supabase/tests/v86_test.sql, il browser in scripts/prove-condominio.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCondo, normalizeMeeting, normalizeDecision, shareOf, meetingDay, meetingTime, contestDeadline, splitRates, condoEvents } from '../lib/condo.mjs';
import { pendingMeetings, condoAlertCopy, processCondoAlerts } from '../lib/condo-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { loadSummaryExtras, summaryExtrasCopy, summaryExtraCount } from '../lib/summary-extras.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, LINKS, TABLE_LINKS } from '../lib/backup-restore.mjs';
import { binEntryTitle } from '../lib/undo.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'], TODAY = '2026-12-24';
const aurora = { id: 'aurora', user_id: 'anna', home_id: 'h1', name: 'Condominio Aurora', shares: [{ name: 'Proprietà', value: 85.32, total: 1000 }, { name: 'Scale', value: 120, total: 1000 }] };
const january = { id: 'gen', user_id: 'anna', home_id: 'h1', condo_id: 'aurora', kind: 'ordinary', first_on: '2026-12-29', first_time: '06:00:00', second_on: '2026-12-30', second_time: '19:00:00', place: 'Sala parrocchiale', attendance: 'undecided', remind_days: 7, minutes_on: null };
const facade = { id: 'facciata', user_id: 'anna', home_id: 'h1', condo_id: 'aurora', meeting_id: 'gen', kind: 'work', title: 'Facciata', decided_on: '2026-12-10', vote: 'against', status: 'approved', starts_on: '2027-01-07', ends_on: '2027-06-30' };

test('condominio dal modulo: millesimi, email e codice fiscale', () => {
  const ok = normalizeCondo({ name: ' Condominio  Aurora ', tax_code: '9712 3456 789', admin_email: 'studio@example.it', admin_pec: '', shares: [{ name: 'Proprietà', value: '85,32', total: '1000' }, { name: '', value: '', total: '1000' }, { name: 'Ascensore', value: '30', total: '' }] });
  assert.deepEqual(ok.value.shares, [{ name: 'Proprietà', value: 85.32, total: 1000 }, { name: 'Ascensore', value: 30, total: 1000 }], 'riga vuota ignorata, totale mille se non si scrive');
  assert.deepEqual([ok.value.name, ok.value.tax_code], ['Condominio Aurora', '97123456789']);
  const error = patch => normalizeCondo({ name: 'Aurora', shares: [], ...patch }).error;
  assert.equal(error({ name: 'A' }), 'condo.error.name');
  assert.equal(error({ admin_pec: 'non-una-pec' }), 'condo.error.email');
  assert.equal(error({ tax_code: '123' }), 'condo.error.taxCode');
  assert.equal(error({ shares: [{ name: 'Scale', value: '1' }, { name: 'scale', value: '2' }] }), 'condo.error.shareName');
  assert.equal(error({ shares: [{ name: '', value: '2' }] }), 'condo.error.shareName');
  assert.equal(error({ shares: [{ name: 'Scale', value: '1200', total: '1000' }] }), 'condo.error.shareValue');
  assert.equal(error({ shares: Array.from({ length: 13 }, (_, i) => ({ name: `T${i}`, value: '1' })) }), 'condo.error.shareLimit');
});

test('assemblea e decisione dal modulo; la propria parte dai millesimi', () => {
  const m = normalizeMeeting({ first_on: '2027-01-20', first_time: '06:00', second_on: '2027-01-21', second_time: '19:00', agenda: '1. Bilancio\r\n2. Facciata', attendance: 'proxy', proxy_to: 'Carla', remind_days: '3' }).value;
  assert.equal(m.agenda, '1. Bilancio\n2. Facciata', 'le righe restano');
  assert.deepEqual([m.proxy_to, m.remind_days, meetingDay(m), meetingTime(m)], ['Carla', 3, '2027-01-21', '19:00']);
  assert.equal(normalizeMeeting({ first_on: '2027-01-20', proxy_to: 'Carla' }).value.proxy_to, '', 'senza delega niente nome');
  assert.equal(normalizeMeeting({}).error, 'condo.error.meetingDate');
  assert.equal(normalizeMeeting({ first_on: '2027-01-20', second_on: '2027-01-20' }).error, 'condo.error.secondDate');
  assert.equal(shareOf(12000000, aurora.shares[0]), 1023840);
  assert.equal(shareOf('x', aurora.shares[0]), null);
  const d = patch => normalizeDecision({ kind: 'work', title: 'Facciata', decided_on: '2026-12-10', total: '120000', share_table: 'Proprietà', share: '', ...patch }, aurora);
  assert.deepEqual([d({}).value.total_cents, d({}).value.share_cents], [12000000, 1023840]);
  assert.equal(d({ share: '9000,50' }).value.share_cents, 900050, 'scritta a mano vale quella');
  assert.equal(d({ share_table: 'Inventata' }).value.share_cents, null);
  assert.equal(d({ share: '130000' }).error, 'condo.error.shareOver');
  assert.equal(d({ total: '-1' }).error, 'condo.error.amount');
  assert.equal(d({ starts_on: '2027-03-01', ends_on: '2027-02-01' }).error, 'condo.error.workDates');
  assert.equal(d({ title: 'x' }).error, 'condo.error.title');
  assert.equal(d({ kind: 'decision', starts_on: '2027-03-01', contractor: 'Rossi' }).value.starts_on, null, 'date e impresa solo per i lavori');
});

test('termine per impugnare: 30 giorni dalla delibera, o dal verbale per chi era assente', () => {
  assert.deepEqual(contestDeadline(facade), { on: '2027-01-09' });
  assert.deepEqual(contestDeadline({ ...facade, vote: 'abstained' }), { on: '2027-01-09' });
  assert.deepEqual(contestDeadline({ ...facade, vote: 'absent' }, january), { waiting: true });
  assert.deepEqual(contestDeadline({ ...facade, vote: 'absent' }, { ...january, minutes_on: '2026-12-20' }), { on: '2027-01-19' });
  assert.equal(contestDeadline({ ...facade, vote: 'favor' }), null);
  assert.equal(contestDeadline({ ...facade, vote: null }), null);
});

test('rate uguali: centesimi all\'ultima, fine mese, anno nuovo', () => {
  assert.deepEqual(splitRates(1023840, 3, '2026-10-31', 2), [{ number: 1, due_on: '2026-10-31', amount_cents: 341280 }, { number: 2, due_on: '2026-12-31', amount_cents: 341280 }, { number: 3, due_on: '2027-02-28', amount_cents: 341280 }]);
  const rates = splitRates(10000, 3, '2027-01-10');
  assert.deepEqual(rates.map(r => r.amount_cents), [3333, 3333, 3334]);
  for (const bad of [[10000, 0, '2027-01-10'], [10000, 121, '2027-01-10'], [10000, 2, ''], [1, 2, '2027-01-10'], [10000, 2, '2027-01-10', 13]]) assert.deepEqual(splitRates(...bad), []);
});

test('Agenda, calendario e riepilogo', async () => {
  const all = { condos: [aurora], meetings: [january], decisions: [facade, { ...facade, id: 'x', title: 'Annullata', status: 'cancelled' }] };
  assert.deepEqual(condoEvents(all, TODAY, '2027-12-31').map(e => [e.sub, e.date, e.time || '']), [['first', '2026-12-29', '06:00'], ['second', '2026-12-30', '19:00'], ['start', '2027-01-07', ''], ['contest', '2027-01-09', ''], ['end', '2027-06-30', '']]);
  const items = agendaItems({ condos: [aurora], condoMeetings: [january], condoDecisions: [facade] }, { from: '2026-12-28', to: '2027-01-10', today: TODAY });
  assert.deepEqual(items.map(i => [i.tab, i.date, i.title]), [['condo', '2026-12-29', 'Condominio Aurora'], ['condo', '2026-12-30', 'Condominio Aurora'], ['condo', '2027-01-07', 'Facciata'], ['condo', '2027-01-09', 'Facciata']]);
  const ics = calendarText([], '20261224T090000Z', 'it', [], [], [{ uid: 'condo-gen', date: '2026-12-30', key: 'condo', params: { condoSub: 'second', name: 'Aurora', where: '19:00, Sala' } }]).replace(/\r\n /g, '');
  assert.match(ics, /SUMMARY:Assemblea\\, seconda convocazione: Aurora · 19:00\\, Sala/);
  const db = { home_condos: [aurora], home_condo_meetings: [january], home_condo_decisions: [facade] };
  const admin = { from: name => { const filters = []; const add = f => { filters.push(f); return b; };
    const b = { select: () => b, order: () => b, range: () => b, in: (c, vs) => add(r => vs.includes(r[c])), eq: (c, v) => add(r => r[c] === v), is: (c, v) => add(r => (r[c] ?? null) === v), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), gte: (c, v) => add(r => r[c] >= v), lte: (c, v) => add(r => r[c] <= v),
      then: (ok, no) => Promise.resolve(name in db ? { data: db[name].filter(r => filters.every(f => f(r))), error: null } : { data: null, error: { code: 'PGRST205' } }).then(ok, no) }; return b; } };
  const extras = await loadSummaryExtras(admin, { ids: ['anna'], memberships: new Map([['anna', [{ home_id: 'h1', user_id: 'anna' }]]]), today: TODAY });
  const [section] = summaryExtrasCopy({ language: 'it', extra: extras.get('anna') });
  assert.equal(section.heading, 'Condominio');
  assert.deepEqual(section.rows, ['Assemblea, prima convocazione: Condominio Aurora, 29 dic 2026, 06:00, Sala parrocchiale', 'Assemblea, seconda convocazione: Condominio Aurora, 30 dic 2026, 19:00, Sala parrocchiale']);
  assert.equal(summaryExtraCount(extras.get('anna')), 2, 'le assemblee contano: il riepilogo parte');
});

test('avviso: prima dell\'assemblea vera (seconda convocazione) e il giorno stesso; non a chi non partecipa', async () => {
  assert.deepEqual(pendingMeetings([january], TODAY).map(p => [p.event_date, p.days]), [['2026-12-23', 6]]);
  assert.deepEqual(pendingMeetings([january], '2026-12-30').map(p => [p.event_date, p.days]), [['2026-12-30', 0]]);
  for (const patch of [{ attendance: 'absent' }, { remind_days: null }, { first_on: '2027-01-20', second_on: '2027-01-21' }, { first_on: '2026-12-10', second_on: '2026-12-11' }]) assert.deepEqual(pendingMeetings([{ ...january, ...patch }], TODAY), [], JSON.stringify(patch));
  for (const lang of LANGS) for (const days of [0, 1, 5]) {
    const copy = condoAlertCopy({ name: 'Aurora', date: '2026-12-30', time: '19:00', place: 'Sala', days, proxy: true }, lang);
    assert.ok(copy.body.includes('Aurora') && copy.body.includes('19:00') && !/\{|undefined|server\./.test(copy.title + copy.body), `${lang} ${JSON.stringify(copy)}`);
  }
  assert.throws(() => condoAlertCopy({ name: '' }), TypeError);
  const alerts = [], rows = { home_condo_meetings: [january], home_condos: [aurora], home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }], user_language_preferences: [] };
  const admin = { from: name => { const filters = []; let up = null; const add = f => { filters.push(f); return b; };
    const b = { select: () => { if (!up) return b; const added = []; for (const r of up) if (!alerts.some(a => ['user_id', 'kind', 'reference_id', 'event_date'].every(k => a[k] === r[k]))) { alerts.push(r); added.push(r); } return Promise.resolve({ data: added, error: null }); },
      order: () => b, range: (from, to) => b.then(r => ({ ...r, data: r.data.slice(from, to + 1) })), eq: (c, v) => add(r => r[c] === v), in: (c, vs) => add(r => vs.includes(r[c])), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), lte: (c, v) => add(r => r[c] <= v), gte: (c, v) => add(r => r[c] >= v),
      upsert: r => { up = [].concat(r); return b; }, then: (ok, no) => Promise.resolve({ data: (rows[name] || []).filter(r => filters.every(f => f(r))), error: null }).then(ok, no) }; return b; } };
  const counts = { errors: [] };
  await processCondoAlerts(admin, TODAY, counts);
  await processCondoAlerts(admin, '2026-12-26', { errors: [] });
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(alerts.map(a => [a.user_id, a.kind, a.event_date]), [['anna', 'condo', '2026-12-23'], ['bruno', 'condo', '2026-12-23']], 'una volta sola');
  assert.equal(alerts[0].title, 'Assemblea di condominio tra 6 giorni');
});

test('collegamenti: menu, notifiche, backup, cestino, testi accessibili', () => {
  assert.match(read('app/MainApp.jsx'), /<Condo client=\{client\} demo=\{demo\} user=\{user\} homeId=\{activeHomeId\} canWrite=\{canWrite\} onOpen=\{changePage\}/);
  assert.match(read('lib/daily-jobs.mjs'), /await processCondoAlerts\(admin,today,counts,/);
  assert.ok(pushKindAllowed({}, 'condo') && !pushKindAllowed({ push_condo: false }, 'condo'));
  const names = BACKUP_TABLES.map(t => t.name);
  for (const t of ['home_condos', 'home_condo_meetings', 'home_condo_decisions']) assert.ok(names.includes(t) && RESTORE_ORDER.includes(t), t);
  assert.ok(RESTORE_ORDER.indexOf('home_condos') < RESTORE_ORDER.indexOf('home_condo_meetings') && RESTORE_ORDER.indexOf('home_condo_meetings') < RESTORE_ORDER.indexOf('home_condo_decisions'));
  assert.ok(RESTORE_ORDER.indexOf('payment_plans') < RESTORE_ORDER.indexOf('home_condo_decisions'));
  assert.deepEqual([LINKS.condo_id, LINKS.meeting_id, TABLE_LINKS.home_condo_decisions.plan_id], ['home_condos', 'home_condo_meetings', 'payment_plans']);
  assert.equal(binEntryTitle({ source_table: 'home_condo_meetings', snapshot: { first_on: '2026-12-29', second_on: '2026-12-30', place: 'Sala' } }), '2026-12-30 · Sala');
  for (const lang of LANGS) for (const [full, short] of [['condo.addDecisionTo', 'condo.addDecision'], ['condo.makeRatesNamed', 'condo.makeRates'], ['condo.openRatesNamed', 'condo.openRates'], ['condo.editNamed', 'condo.edit']]) {
    assert.ok(translate(lang, full, { title: 'x' }).startsWith(translate(lang, short)), `${lang} ${full}`);
  }
});
