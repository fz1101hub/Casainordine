// Colf, babysitter e badanti (scelta dell'utente del 24 dicembre 2026): lib/staff.mjs, gli avvisi
// (lib/staff-alerts.mjs) e i collegamenti con menu, lavoro giornaliero, notifiche e backup.
// Scadenze INPS (pagina «Pagamento dei contributi al lavoratore domestico»): dal 1° al 10 del mese dopo
// il trimestre; di domenica o festivo il giorno dopo non festivo, il sabato resta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STAFF_ROLES, euroToCents, quarterOf, quarterKey, quarterRange, inpsDeadline, activeBetween, quarterSummary, yearSummary, nextInps, staffNotices, normalizeWorker, normalizeEntry,
} from '../lib/staff.mjs';
import { processStaffAlerts, staffAlertCopy } from '../lib/staff-alerts.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';
import { MENU_GROUPS, menuGroupOf } from '../lib/menu-groups.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, LINKS, NO_HOME } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'];
const maria = { id: 'maria', user_id: 'anna', home_id: 'h1', name: 'Maria', role: 'cleaner', started_on: '2025-03-01', ended_on: null, remind: true };
const entries = [
  { worker_id: 'maria', kind: 'hours', on_date: '2026-10-05', hours: 4 }, { worker_id: 'maria', kind: 'hours', on_date: '2026-12-21', hours: 3.5 },
  { worker_id: 'maria', kind: 'hours', on_date: '2026-07-01', hours: 2 },
  { worker_id: 'maria', kind: 'pay', on_date: '2026-10-31', amount_cents: 45600, period: '2026-10' }, { worker_id: 'maria', kind: 'pay', on_date: '2026-12-20', amount_cents: 41000, period: '2026-13' },
  { worker_id: 'maria', kind: 'inps', on_date: '2026-10-09', amount_cents: 18750, period: '2026-Q3' },
  { worker_id: 'maria', kind: 'inps', on_date: '2026-01-09', amount_cents: 17000, period: '2025-Q4' },
  { worker_id: 'altra', kind: 'hours', on_date: '2026-10-05', hours: 8 },
];

test('importi, trimestri e scadenze INPS', () => {
  assert.equal(euroToCents('9,50'), 950);
  assert.equal(euroToCents('1.200,00'), 120000);
  assert.equal(euroToCents('1.200'), 120000);
  assert.equal(euroToCents('12.5'), 1250);
  assert.equal(euroToCents(''), null);
  assert.ok(Number.isNaN(euroToCents('dieci')));
  assert.deepEqual(quarterOf('2026-12-24'), { year: 2026, quarter: 4 });
  assert.equal(quarterKey(2026, 3), '2026-Q3');
  assert.deepEqual(quarterRange(2026, 1), { from: '2026-01-01', to: '2026-03-31' });
  assert.deepEqual(quarterRange(2024, 1), { from: '2024-01-01', to: '2024-03-31' });
  assert.equal(inpsDeadline(2026, 3), '2026-10-10', 'sabato 10 ottobre 2026: resta il sabato');
  assert.equal(inpsDeadline(2026, 4), '2027-01-11', 'domenica 10 gennaio 2027 → lunedì 11');
  assert.equal(inpsDeadline(2027, 1), '2027-04-10');
  assert.equal(inpsDeadline(2022, 4), '2023-01-10');
  assert.ok(activeBetween(maria, '2026-10-01', '2026-12-31'));
  assert.ok(!activeBetween(maria, '2025-01-01', '2025-02-28'), 'prima dell\'inizio');
  assert.ok(!activeBetween({ ...maria, ended_on: '2026-06-30' }, '2026-07-01', '2026-09-30'), 'dopo la fine');
});

test('trimestri: ore, stipendi, contributi e stato', () => {
  const q4 = quarterSummary(maria, entries, 2026, 4, '2026-12-24');
  assert.deepEqual([q4.hours, q4.payCents, q4.inpsCents, q4.deadline, q4.status], [7.5, 45600, 0, '2027-01-11', 'open'], 'la tredicesima non entra nel trimestre');
  const q3 = quarterSummary(maria, entries, 2026, 3, '2026-12-24');
  assert.deepEqual([q3.hours, q3.inpsCents, q3.paidOn, q3.status], [2, 18750, '2026-10-09', 'paid']);
  assert.equal(quarterSummary(maria, entries, 2026, 2, '2026-12-24').status, 'late', 'secondo trimestre mai segnato');
  assert.equal(quarterSummary(maria, entries, 2026, 4, '2027-01-05').status, 'due');
  assert.equal(quarterSummary(maria, entries, 2026, 4, '2027-01-12').status, 'late');
  assert.equal(quarterSummary(maria, entries, 2024, 4, '2026-12-24').status, 'none', 'rapporto non ancora iniziato');
  assert.equal(quarterSummary(maria, entries, 2025, 1, '2026-12-24').status, 'late', 'iniziato a marzo: il primo trimestre conta');
  const year = yearSummary(maria, entries, 2026);
  assert.deepEqual(year, { year: 2026, hours: 9.5, payCents: 86600, thirteenthCents: 41000, inpsCents: 18750, inpsPaidInYearCents: 35750 });
  assert.deepEqual([nextInps(maria, entries, '2026-12-24').quarter, nextInps(maria, entries, '2026-12-24').status], [4, 'open'], 'terzo trimestre pagato: si guarda quello in corso');
  assert.deepEqual([nextInps(maria, entries, '2027-01-05').quarter, nextInps(maria, entries, '2027-01-05').status], [4, 'due']);
  assert.deepEqual([nextInps(maria, entries, '2026-08-01').quarter, nextInps(maria, entries, '2026-08-01').status], [2, 'late'], 'il trimestre appena finito non segnato');
  assert.equal(nextInps({ ...maria, ended_on: '2026-06-30' }, entries, '2026-12-24'), null, 'rapporto finito');
});

test('avvisi: contributi da 10 giorni prima a una settimana dopo la scadenza, tredicesima a dicembre', () => {
  const paid = [...entries, { worker_id: 'maria', kind: 'inps', on_date: '2026-07-09', amount_cents: 1, period: '2026-Q2' }];
  assert.deepEqual(staffNotices(maria, paid, '2026-12-24'), [], 'tredicesima già segnata; nessun trimestre in scadenza');
  const noThirteenth = paid.filter(e => e.period !== '2026-13');
  assert.deepEqual(staffNotices(maria, noThirteenth, '2026-12-24'), [{ type: 'thirteenth', year: 2026, event_date: '2026-12-20' }]);
  assert.deepEqual(staffNotices(maria, paid, '2027-01-02').map(n => [n.type, n.quarter, n.year, n.hours, n.event_date]), [['inps', 4, 2026, 7.5, '2027-01-11']]);
  assert.deepEqual(staffNotices(maria, paid, '2026-12-31').filter(n => n.type === 'inps'), [], 'il trimestre non è ancora finito');
  assert.deepEqual(staffNotices(maria, paid, '2027-01-18').map(n => n.event_date), ['2027-01-11'], 'una settimana dopo la scadenza ancora sì');
  assert.deepEqual(staffNotices(maria, paid, '2027-01-19'), [], 'poi basta');
  assert.deepEqual(staffNotices({ ...maria, remind: false }, paid, '2027-01-02'), []);
  assert.deepEqual(staffNotices({ ...maria, ended_on: '2026-09-30' }, paid, '2027-01-02'), [], 'rapporto finito: niente contributi del quarto trimestre');
});

test('controlli prima di salvare', () => {
  assert.deepEqual(normalizeWorker({ name: ' Maria  Rossi ', role: 'carer', pay_type: 'monthly', pay: '1200.5', weekly_hours: '25', started_on: '2026-01-01', inps_code: ' 123 ' }).value,
    { name: 'Maria Rossi', role: 'carer', pay_type: 'monthly', pay_cents: 120050, weekly_hours: 25, started_on: '2026-01-01', ended_on: null, inps_code: '123', remind: true, notes: '' });
  assert.equal(normalizeWorker({ name: 'M', role: 'cleaner' }).error, 'staff.error.name');
  assert.equal(normalizeWorker({ name: 'Maria', role: 'cuoco' }).error, 'staff.error.role');
  assert.equal(normalizeWorker({ name: 'Maria', role: 'cleaner', pay: 'tanto' }).error, 'staff.error.pay');
  assert.equal(normalizeWorker({ name: 'Maria', role: 'cleaner', weekly_hours: '90' }).error, 'staff.error.weekly');
  assert.equal(normalizeWorker({ name: 'Maria', role: 'cleaner', started_on: '2026-05-01', ended_on: '2026-04-01' }).error, 'staff.error.ended');
  assert.deepEqual(normalizeEntry({ kind: 'hours', on_date: '2026-12-21', hours: '3,5' }).value, { kind: 'hours', on_date: '2026-12-21', hours: 3.5, amount_cents: null, period: null, document_id: null, notes: '' });
  assert.equal(normalizeEntry({ kind: 'hours', on_date: '2026-12-21', hours: '25' }).error, 'staff.error.hours');
  assert.equal(normalizeEntry({ kind: 'pay', on_date: '2026-12-21', amount: '456', period: '2026-14' }).error, 'staff.error.month');
  assert.equal(normalizeEntry({ kind: 'inps', on_date: '2026-12-21', amount: '187.5', period: '2026-12' }).error, 'staff.error.quarter');
  assert.equal(normalizeEntry({ kind: 'inps', on_date: '2026-12-21', amount: '0', period: '2026-Q4' }).error, 'staff.error.amount');
  assert.deepEqual(normalizeEntry({ kind: 'pay', on_date: '2026-12-20', amount: '410', period: '2026-13' }).value.amount_cents, 41000);
  assert.deepEqual(STAFF_ROLES, ['cleaner', 'babysitter', 'carer', 'other']);
});

test('testi in sei lingue', () => {
  for (const lang of LANGS) {
    for (const role of STAFF_ROLES) assert.ok(TRANSLATIONS[lang][`staff.role.${role}`], `${lang} ${role}`);
    for (const s of ['open', 'due', 'late', 'paid', 'none']) assert.ok(TRANSLATIONS[lang][`staff.status.${s}`], `${lang} ${s}`);
    const inps = staffAlertCopy({ type: 'inps', name: 'Maria', date: '2027-01-11', quarter: 4, year: 2026, hours: 7.5 }, lang);
    const thirteenth = staffAlertCopy({ type: 'thirteenth', name: 'Maria', date: '2026-12-20', year: 2026 }, lang);
    assert.ok(inps.title.includes('Maria') && inps.body.includes('2026') && /7[.,]5/.test(inps.body) && thirteenth.title.includes('Maria'), lang);
    assert.ok(![inps, thirteenth].some(c => /\{|undefined/.test(c.title + c.body)), lang);
    for (const k of ['Hours', 'Pay', 'Inps']) assert.ok(translate(lang, `staff.add${k}Aria`, { name: 'Maria' }).startsWith(translate(lang, `staff.add${k}`)), `${lang} ${k}: nome accessibile che comincia con il testo`);
    assert.ok(TRANSLATIONS[lang]['nav.staff'] && TRANSLATIONS[lang]['extra.alerts.staff'] && TRANSLATIONS[lang]['news.item.staff']);
  }
  assert.equal(staffAlertCopy({ type: 'inps', name: 'Maria', date: '2027-01-11', quarter: 4, year: 2026, hours: 0 }).body, '4° trimestre 2026: paga con l\'avviso pagoPA dell\'INPS e segna il versamento nell\'app.');
  assert.throws(() => staffAlertCopy({ type: 'boh', name: 'Maria', date: '2027-01-11' }), TypeError);
});

function fakeAdmin(tables) {
  const alerts = tables.user_alerts ||= [];
  return {
    from(name) {
      const filters = []; let upsertRow = null;
      const builder = {
        select() {
          if (!upsertRow) return builder;
          const added = [];
          for (const row of [].concat(upsertRow)) {
            if (!alerts.some(a => a.user_id === row.user_id && a.kind === row.kind && a.reference_id === row.reference_id && a.event_date === row.event_date)) { alerts.push(row); added.push(row); }
          }
          return Promise.resolve({ data: added, error: null });
        },
        order() { return builder; },
        range(from, to) { return builder.then(result => ({ data: result.data ? result.data.slice(from, to + 1) : null, error: result.error })); },
        eq(column, value) { filters.push(row => row[column] === value); return builder; },
        in(column, values) { filters.push(row => values.includes(row[column])); return builder; },
        gte(column, value) { filters.push(row => row[column] >= value); return builder; },
        upsert(row) { upsertRow = row; return builder; },
        then(resolve, reject) {
          if (tables.error?.[name]) return Promise.resolve({ data: null, error: tables.error[name] }).then(resolve, reject);
          return Promise.resolve({ data: (tables[name] || []).filter(row => filters.every(f => f(row))), error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

test('avvisi del lavoro giornaliero: a tutta la casa, nella sua lingua, una volta', async () => {
  const paid = [...entries, { worker_id: 'maria', kind: 'inps', on_date: '2026-07-09', amount_cents: 1, period: '2026-Q2' }];
  const tables = {
    home_workers: [maria, { id: 'giulia', user_id: 'carla', home_id: null, name: 'Giulia', role: 'babysitter', started_on: '2026-09-01', ended_on: null, remind: true },
      { id: 'muta', user_id: 'anna', home_id: 'h1', name: 'Senza avvisi', started_on: '2026-01-01', ended_on: null, remind: false }],
    home_worker_entries: paid,
    home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }],
    user_language_preferences: [{ user_id: 'bruno', language: 'en' }],
  };
  const counts = { errors: [] };
  await processStaffAlerts(fakeAdmin(tables), '2027-01-02', counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(tables.user_alerts.map(a => [a.user_id, a.reference_id, a.event_date]).sort(), [
    ['anna', 'maria', '2027-01-11'], ['bruno', 'maria', '2027-01-11'], ['carla', 'giulia', '2027-01-11']]);
  assert.equal(tables.user_alerts.find(a => a.user_id === 'bruno').title, 'INPS contributions for Maria: due by 11 Jan 2027');
  assert.ok(tables.user_alerts.every(a => a.kind === 'staff'));
  await processStaffAlerts(fakeAdmin(tables), '2027-01-03', { errors: [] });
  assert.equal(tables.user_alerts.length, 3, 'il giorno dopo non si ripete');
  const missing = { errors: [] };
  await processStaffAlerts(fakeAdmin({ error: { home_workers: { code: '42P01', message: 'missing' } } }), '2027-01-02', missing);
  assert.deepEqual(missing.errors, []);
  const broken = { errors: [] };
  await processStaffAlerts(fakeAdmin({ error: { home_workers: { code: '57014', message: 'timeout' } } }), '2027-01-02', broken);
  assert.match(broken.errors[0], /^Collaboratori: timeout/);
});

test('collegamenti: menu, lavoro giornaliero, notifiche, backup e ripristino', () => {
  assert.equal(menuGroupOf('staff'), 'money');
  assert.equal(menuGroupOf('insights'), 'tools', '«Consumi e previsioni» tra gli strumenti, per fare posto');
  for (const g of MENU_GROUPS) assert.ok(g.items.length <= 12, g.id);
  assert.match(read('app/MainApp.jsx'), /\{tab==='staff'&&<Staff client=\{client\} demo=\{demo\}/);
  assert.match(read('lib/daily-jobs.mjs'), /await processStaffAlerts\(admin,today,counts,/);
  assert.ok(pushKindAllowed({}, 'staff') && !pushKindAllowed({ push_staff: false }, 'staff'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_staff','extra\.alerts\.staff'\]/);
  const names = BACKUP_TABLES.map(t => t.name);
  assert.ok(names.includes('home_workers') && names.includes('home_worker_entries'));
  assert.ok(RESTORE_ORDER.indexOf('home_workers') < RESTORE_ORDER.indexOf('home_worker_entries'));
  assert.equal(LINKS.worker_id, 'home_workers');
  assert.ok(NO_HOME.includes('home_worker_entries'));
});
