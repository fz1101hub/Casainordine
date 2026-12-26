// Turni delle faccende (scelta dell'utente del 24 dicembre 2026): lib/chores.mjs, l'avviso del mattino
// (lib/chore-alerts.mjs) e i collegamenti con «Attività casa», lavoro giornaliero, notifiche e backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHORE_EVERY, turnOf, upcomingOrder, choreState, swapWith, doneCounts, nextAfterDone, normalizeChore } from '../lib/chores.mjs';
import { processChoreAlerts, choreAlertCopy } from '../lib/chore-alerts.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, LINKS, NO_HOME, prepareRows } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'];
const anna = { name: 'Anna', user_id: 'anna' }, carlo = { name: 'Carlo', user_id: 'carlo' }, luca = { name: 'Luca' };
const dishes = { id: 'piatti', user_id: 'anna', home_id: 'h1', title: 'Lavastoviglie', every_days: 1, next_on: '2026-12-24', people: [anna, carlo, luca], turn: 1, remind: true };

test('a chi tocca, ordine dei prossimi turni, stato e data dopo «Fatto»', () => {
  assert.deepEqual(turnOf(dishes), carlo);
  assert.deepEqual(upcomingOrder(dishes).map(p => p.name), ['Carlo', 'Luca', 'Anna']);
  assert.equal(turnOf({ people: [] }), null);
  assert.deepEqual(turnOf({ people: [anna], turn: 7 }), anna, 'turno fuori elenco: l\'ultima persona');
  assert.equal(choreState(dishes, '2026-12-25'), 'late');
  assert.equal(choreState(dishes, '2026-12-24'), 'today');
  assert.equal(choreState(dishes, '2026-12-23'), 'tomorrow');
  assert.equal(choreState(dishes, '2026-12-20'), 'later');
  assert.equal(nextAfterDone(dishes, '2026-12-24'), '2026-12-25');
  assert.equal(nextAfterDone(dishes, '2026-12-28'), '2026-12-29', 'in ritardo: da oggi');
  assert.equal(nextAfterDone({ ...dishes, every_days: 7, next_on: '2026-12-26' }, '2026-12-24'), '2027-01-02', 'in anticipo: dalla data prevista');
});

test('«Scambia con…»: chi tocca e la persona scelta si scambiano di posto', () => {
  const swapped = swapWith(dishes, 2);
  assert.deepEqual(swapped.map(p => p.name), ['Anna', 'Luca', 'Carlo']);
  assert.deepEqual(turnOf({ ...dishes, people: swapped }), luca, 'ora tocca a Luca');
  assert.deepEqual(upcomingOrder({ ...dishes, people: swapped }).map(p => p.name), ['Luca', 'Carlo', 'Anna'], 'Carlo prende il posto di Luca');
  assert.equal(swapWith(dishes, 1), null, 'con sé stessi no');
  assert.equal(swapWith(dishes, 5), null);
  assert.deepEqual(dishes.people.map(p => p.name), ['Anna', 'Carlo', 'Luca'], 'l\'originale non cambia');
});

test('conto degli ultimi 30 giorni, anche di chi non è più nel turno', () => {
  const log = [
    { chore_id: 'piatti', done_on: '2026-12-20', done_by_name: 'Anna' }, { chore_id: 'piatti', done_on: '2026-12-21', done_by_name: 'Anna' },
    { chore_id: 'piatti', done_on: '2026-12-22', done_by_name: 'Giulia' }, { chore_id: 'piatti', done_on: '2026-10-01', done_by_name: 'Carlo' },
    { chore_id: 'altro', done_on: '2026-12-22', done_by_name: 'Luca' },
  ];
  assert.deepEqual(doneCounts(dishes, log, '2026-11-24'), [{ name: 'Anna', count: 2 }, { name: 'Carlo', count: 0 }, { name: 'Luca', count: 0 }, { name: 'Giulia', count: 1 }]);
});

test('controlli prima di salvare', () => {
  const members = [{ user_id: 'anna' }, { user_id: 'carlo' }];
  const ok = { title: '  Lavastoviglie ', every_days: 1, next_on: '2026-12-24', people: [anna, { name: ' Luca  ' }], turn: 5 };
  assert.deepEqual(normalizeChore(ok, { members, homeId: 'h1' }).value,
    { title: 'Lavastoviglie', every_days: 1, next_on: '2026-12-24', people: [anna, { name: 'Luca' }], turn: 1, remind: true, notes: '' });
  assert.equal(normalizeChore({ ...ok, title: 'x' }, { members, homeId: 'h1' }).error, 'chores.error.title');
  assert.equal(normalizeChore({ ...ok, every_days: 91 }, { members, homeId: 'h1' }).error, 'chores.error.every');
  assert.equal(normalizeChore({ ...ok, next_on: '2026-02-30' }, { members, homeId: 'h1' }).error, 'chores.error.date');
  assert.equal(normalizeChore({ ...ok, people: [] }, { members, homeId: 'h1' }).error, 'chores.error.people');
  assert.equal(normalizeChore({ ...ok, people: [{ name: ' ' }] }, { members, homeId: 'h1' }).error, 'chores.error.name');
  assert.equal(normalizeChore({ ...ok, people: [luca, { name: 'LUCA' }] }, { members, homeId: 'h1' }).error, 'chores.error.duplicate');
  assert.equal(normalizeChore({ ...ok, people: [{ name: 'Dora', user_id: 'dora' }] }, { members, homeId: 'h1' }).error, 'chores.error.member');
  assert.equal(normalizeChore({ ...ok, people: Array.from({ length: 13 }, (_, i) => ({ name: `P${i}` })) }, { members, homeId: 'h1' }).error, 'chores.error.tooMany');
  assert.equal(normalizeChore({ ...ok, people: [carlo] }, { userId: 'anna' }).error, 'chores.error.member', 'spazio personale: solo il proprio account');
  assert.ok(normalizeChore({ ...ok, people: [anna, luca] }, { userId: 'anna' }).value);
  assert.deepEqual(CHORE_EVERY, [1, 2, 3, 7, 14, 30]);
});

test('testi in sei lingue', () => {
  for (const lang of LANGS) {
    for (const n of CHORE_EVERY) assert.ok(TRANSLATIONS[lang][`chores.every.${n}`], `${lang} ${n}`);
    const copy = choreAlertCopy({ title: 'Lavastoviglie', person: 'Luca', date: '2026-12-24', today: '2026-12-24' }, lang);
    const mine = choreAlertCopy({ title: 'Lavastoviglie', person: 'Anna', date: '2026-12-24', today: '2026-12-24' }, lang, true);
    const late = choreAlertCopy({ title: 'Lavastoviglie', person: 'Luca', date: '2026-12-22', today: '2026-12-24' }, lang);
    assert.ok(copy.title.includes('Luca') && copy.title.includes('Lavastoviglie') && !mine.title.includes('Anna') && late.body !== copy.body, lang);
    assert.ok(![copy, mine, late].some(c => /\{|undefined/.test(c.title + c.body)), lang);
    assert.ok(translate(lang, 'chores.doneAria', { title: 'x', name: 'y' }).startsWith(translate(lang, 'chores.done')), `${lang}: nome accessibile che comincia con il testo`);
    assert.ok(TRANSLATIONS[lang]['news.title.chores'] && TRANSLATIONS[lang]['extra.alerts.chores']);
  }
  assert.equal(translate('it', 'chores.everyDays', { days: 5 }), 'ogni 5 giorni');
  assert.throws(() => choreAlertCopy({ title: '', person: 'Luca', date: '2026-12-24' }), TypeError);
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
        lte(column, value) { filters.push(row => row[column] <= value); return builder; },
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

test('avviso del mattino: a chi tocca, o a chi ha scritto la faccenda se tocca a un bambino; una volta', async () => {
  const today = '2026-12-24';
  const tables = {
    home_chores: [
      dishes,
      { ...dishes, id: 'bagno', title: 'Bagno', turn: 2, next_on: '2026-12-23' },
      { ...dishes, id: 'futura', title: 'Futura', next_on: '2026-12-26' },
      { ...dishes, id: 'muta', title: 'Senza avviso', remind: false },
      { ...dishes, id: 'vecchia', title: 'Troppo vecchia', next_on: '2026-12-10' },
      { ...dishes, id: 'ex', title: 'Ex membro', people: [{ name: 'Dora', user_id: 'dora' }], turn: 0 },
    ],
    home_members: [{ home_id: 'h1', user_id: 'anna', role: 'owner' }, { home_id: 'h1', user_id: 'carlo', role: 'viewer' }],
    user_language_preferences: [{ user_id: 'carlo', language: 'en' }],
  };
  const counts = { errors: [] };
  await processChoreAlerts(fakeAdmin(tables), today, counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(tables.user_alerts.map(a => [a.user_id, a.reference_id, a.event_date]).sort(), [['anna', 'bagno', '2026-12-23'], ['anna', 'ex', today], ['carlo', 'piatti', today]]);
  assert.equal(tables.user_alerts.find(a => a.reference_id === 'ex').title, 'Oggi tocca a Dora: Ex membro', 'chi tocca non è più nella casa: lo sa chi può farla');
  assert.equal(tables.user_alerts.find(a => a.reference_id === 'piatti').title, 'Your turn today: Lavastoviglie');
  const forAnna = tables.user_alerts.find(a => a.reference_id === 'bagno');
  assert.equal(forAnna.title, 'Oggi tocca a Luca: Bagno', 'tocca a Luca (senza account): avvisata chi ha scritto la faccenda');
  assert.match(forAnna.body, /^Era prevista il /);
  assert.ok(tables.user_alerts.every(a => a.kind === 'chore'));
  await processChoreAlerts(fakeAdmin(tables), today, { errors: [] });
  assert.equal(tables.user_alerts.length, 3, 'rilanciato non duplica; l\'ex membro non riceve niente');
  const missing = { errors: [] };
  await processChoreAlerts(fakeAdmin({ error: { home_chores: { code: 'PGRST205', message: 'missing' } } }), today, missing);
  assert.deepEqual(missing.errors, []);
  const broken = { errors: [] };
  await processChoreAlerts(fakeAdmin({ error: { home_chores: { code: '57014', message: 'timeout' } } }), today, broken);
  assert.match(broken.errors[0], /^Faccende: timeout/);
});

test('collegamenti: Attività casa, lavoro giornaliero, notifiche, backup e ripristino', () => {
  assert.match(read('app/MainApp.jsx'), /<Chores client=\{client\} demo=\{demo\} user=\{user\} homeId=\{activeHomeId\} canWrite=\{canWrite\} members=\{homeMembers\}/);
  assert.match(read('lib/daily-jobs.mjs'), /await processChoreAlerts\(admin,today,counts,/);
  assert.ok(pushKindAllowed({}, 'chore') && !pushKindAllowed({ push_chores: false }, 'chore'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_chores','extra\.alerts\.chores'\]/);
  const names = BACKUP_TABLES.map(t => t.name);
  assert.ok(names.includes('home_chores') && names.includes('home_chore_log'));
  assert.ok(RESTORE_ORDER.indexOf('home_chores') < RESTORE_ORDER.indexOf('home_chore_log'));
  assert.equal(LINKS.chore_id, 'home_chores');
  assert.ok(NO_HOME.includes('home_chore_log'));
  // Ripristino: resta collegato all'account solo chi è nello spazio di destinazione.
  const [home] = prepareRows('home_chores', [{ id: 'c1', user_id: 'old', home_id: 'h0', people: [anna, carlo, luca] }], { homeId: 'h2', userId: 'anna', members: ['anna'] });
  assert.deepEqual(home.people, [anna, { name: 'Carlo' }, luca]);
  assert.equal(home.home_id, 'h2');
  const [mine] = prepareRows('home_chores', [{ id: 'c1', people: [anna, carlo] }], { homeId: null, userId: 'anna' });
  assert.deepEqual(mine.people, [anna, { name: 'Carlo' }]);
  const [same] = prepareRows('home_chores', [{ id: 'c1', people: [anna, carlo] }], { homeId: 'h1', userId: 'anna' });
  assert.deepEqual(same.people, [anna, carlo], 'senza elenco dei membri decide il database');
});
