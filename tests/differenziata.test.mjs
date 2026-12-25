// Raccolta differenziata (scelta dell'utente del 24 dicembre 2026): lib/waste.mjs, l'avviso della sera
// prima (lib/waste-alerts.mjs), i collegamenti con menu, notifiche, backup e lavori programmati.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WASTE_KINDS, WASTE_DAY_TYPES, WASTE_HOURS, isoWeekday, ruleOccurs, collectionsBetween, nextCollection, normalizeRule, normalizeDay, ruleName, wasteHour,
} from '../lib/waste.mjs';
import { processWasteAlerts, wasteAlertCopy, bulkyAlertCopy } from '../lib/waste-alerts.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';
import { MENU_GROUPS, menuGroupOf } from '../lib/menu-groups.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, LINKS } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'];
const tr = (key, params) => translate('it', key, params);
const paper = { id: 'carta', user_id: 'anna', home_id: 'h1', kind: 'paper', label: '', weekdays: [2], every_weeks: 1, start_on: null, notes: 'Mastello blu', remind: true };
const organic = { id: 'umido', user_id: 'anna', home_id: 'h1', kind: 'organic', label: '', weekdays: [1, 4], every_weeks: 1, start_on: null, notes: '', remind: true };
const glass = { id: 'vetro', user_id: 'anna', home_id: 'h1', kind: 'glass', label: '', weekdays: [5], every_weeks: 2, start_on: '2026-12-04', notes: '', remind: true };

test('giorni della settimana e ritiri ogni settimana o ogni 2', () => {
  assert.equal(isoWeekday('2026-12-28'), 1);
  assert.equal(isoWeekday('2026-12-27'), 7);
  assert.ok(ruleOccurs(paper, '2026-12-29'));
  assert.ok(!ruleOccurs(paper, '2026-12-30'));
  assert.ok(ruleOccurs(glass, '2026-12-04') && ruleOccurs(glass, '2026-12-18') && ruleOccurs(glass, '2027-01-01'));
  assert.ok(!ruleOccurs(glass, '2026-12-11') && !ruleOccurs(glass, '2026-12-25'));
  assert.ok(ruleOccurs(glass, '2026-11-20'), 'anche prima della data di riferimento, nelle settimane giuste');
  assert.ok(!ruleOccurs({ ...glass, start_on: null }, '2026-12-04'), 'ogni 2 settimane senza data: mai');
  assert.ok(!ruleOccurs(paper, '2026-02-30'), 'data impossibile');
});

test('calendario: festivi, spostamenti, ritiri in più e ingombranti', () => {
  const days = [
    { id: 'capodanno', type: 'skip', rule_id: null, on_date: '2027-01-01', to_date: null },
    { id: 'sposta', type: 'move', rule_id: 'carta', on_date: '2026-12-29', to_date: '2026-12-30' },
    { id: 'piu', type: 'extra', rule_id: 'umido', on_date: '2026-12-31', to_date: null },
    { id: 'divano', type: 'bulky', rule_id: null, on_date: '2026-12-30', notes: 'Divano', done: false },
    { id: 'fatto', type: 'bulky', rule_id: null, on_date: '2026-12-31', notes: 'Vecchio', done: true },
    { id: 'altro', type: 'skip', rule_id: 'organic-di-altri', on_date: '2026-12-28', to_date: null },
  ];
  const cal = collectionsBetween([paper, organic, glass], days, '2026-12-24', '2027-01-01');
  const at = d => cal.find(c => c.date === d);
  assert.deepEqual(at('2026-12-24').items.map(x => x.rule.id), ['umido']);
  assert.equal(at('2026-12-25'), undefined, 'Natale: il vetro passa nelle altre settimane');
  assert.deepEqual(at('2026-12-28').items.map(x => x.rule.id), ['umido'], 'un giorno speciale di un altro ritiro non cambia niente');
  assert.equal(at('2026-12-29').items.length, 0);
  assert.equal(at('2026-12-29').skipped[0].to, '2026-12-30');
  assert.deepEqual(at('2026-12-30').items.map(x => [x.rule.id, x.from]), [['carta', '2026-12-29']]);
  assert.deepEqual(at('2026-12-30').bulky.map(b => b.id), ['divano']);
  assert.deepEqual(at('2026-12-31').items.map(x => [x.rule.id, Boolean(x.extra)]), [['umido', false]], 'il ritiro in più nel giorno normale non si ripete');
  assert.deepEqual(at('2026-12-31').bulky, [], 'ingombranti già ritirati: non più nel calendario');
  assert.deepEqual(at('2027-01-01').items, [], 'Capodanno: nessun ritiro');
  assert.deepEqual(at('2027-01-01').skipped.map(x => x.rule.id), ['vetro'], 'il vetro (settimana giusta) è saltato');
  assert.equal(cal.find(c => c.date === '2026-12-26'), undefined, 'giorni vuoti fuori dal calendario');
  const extra = collectionsBetween([paper], [{ id: 'x', type: 'extra', rule_id: 'carta', on_date: '2026-12-31' }], '2026-12-31', '2026-12-31');
  assert.ok(extra[0].items[0].extra);
  assert.deepEqual(collectionsBetween([paper], [], '2026-12-31', '2026-12-30'), []);
  assert.equal(nextCollection(paper, days, '2026-12-28'), '2026-12-30', 'il prossimo ritiro segue lo spostamento');
  assert.equal(nextCollection(glass, days, '2026-12-19'), '2027-01-15', 'Capodanno saltato: il prossimo vetro è il 15 gennaio');
});

test('controlli prima di salvare un ritiro e un giorno speciale', () => {
  assert.equal(normalizeRule({ kind: 'uranio', weekdays: [1] }).error, 'waste.error.kind');
  assert.equal(normalizeRule({ kind: 'other', weekdays: [1] }).error, 'waste.error.label');
  assert.equal(normalizeRule({ kind: 'paper', weekdays: [] }).error, 'waste.error.weekdays');
  assert.equal(normalizeRule({ kind: 'paper', weekdays: [9] }).error, 'waste.error.weekdays');
  assert.equal(normalizeRule({ kind: 'paper', weekdays: [1], every_weeks: 5 }).error, 'waste.error.every');
  assert.equal(normalizeRule({ kind: 'glass', weekdays: [5], every_weeks: 2 }).error, 'waste.error.start');
  assert.equal(normalizeRule({ kind: 'glass', weekdays: [5], every_weeks: 2, start_on: '2026-12-03' }).error, 'waste.error.startDay');
  assert.deepEqual(normalizeRule({ kind: 'paper', label: '  Carta   e cartone ', weekdays: ['4', 2, 2], every_weeks: 1, start_on: '2026-12-01', notes: ' blu ' }).value,
    { kind: 'paper', label: 'Carta e cartone', weekdays: [2, 4], every_weeks: 1, start_on: null, notes: 'blu', remind: true });
  assert.equal(normalizeRule({ kind: 'glass', weekdays: [5], every_weeks: 2, start_on: '2026-12-04', remind: false }).value.remind, false);
  const rules = [paper];
  assert.equal(normalizeDay({ type: 'boh', on_date: '2026-12-25' }).error, 'waste.error.type');
  assert.equal(normalizeDay({ type: 'skip', on_date: '25/12' }).error, 'waste.error.date');
  assert.equal(normalizeDay({ type: 'move', on_date: '2026-12-29' }, rules).error, 'waste.error.rule');
  assert.equal(normalizeDay({ type: 'move', rule_id: 'carta', on_date: '2026-12-29' }, rules).error, 'waste.error.toDate');
  assert.equal(normalizeDay({ type: 'move', rule_id: 'carta', on_date: '2026-12-29', to_date: '2026-12-29' }, rules).error, 'waste.error.sameDay');
  assert.equal(normalizeDay({ type: 'extra', rule_id: 'sconosciuto', on_date: '2026-12-29' }, rules).error, 'waste.error.rule');
  assert.deepEqual(normalizeDay({ type: 'skip', rule_id: '', on_date: '2026-12-25', to_date: '2026-12-26' }, rules).value,
    { type: 'skip', rule_id: null, on_date: '2026-12-25', to_date: null, notes: '', remind: true });
  assert.deepEqual(normalizeDay({ type: 'bulky', rule_id: 'carta', on_date: '2027-01-12', notes: ' Divano ', remind: false }, rules).value,
    { type: 'bulky', rule_id: null, on_date: '2027-01-12', to_date: null, notes: 'Divano', remind: false });
  assert.equal(wasteHour(22), 22);
  assert.equal(wasteHour(9), 20);
  assert.equal(wasteHour(null), 20);
  assert.equal(ruleName(paper, tr), 'Carta e cartone');
  assert.equal(ruleName({ kind: 'other', label: 'Pile' }, tr), 'Pile');
});

test('testi in sei lingue: tipi, giorni speciali e avvisi', () => {
  for (const lang of LANGS) {
    for (const kind of WASTE_KINDS) assert.ok(translate(lang, `waste.kind.${kind}`) && !translate(lang, `waste.kind.${kind}`).startsWith('waste.'), `${lang} ${kind}`);
    for (const type of WASTE_DAY_TYPES) assert.ok(!translate(lang, `waste.type.${type}`).startsWith('waste.'), `${lang} ${type}`);
    const copy = wasteAlertCopy({ rules: [paper, organic], date: '2026-12-29' }, lang);
    assert.ok(copy.title.includes(translate(lang, 'waste.kind.paper')) && copy.body.includes('Mastello blu') && !/\{|undefined/.test(copy.title + copy.body), lang);
    const bulky = bulkyAlertCopy({ notes: 'Divano', date: '2027-01-12' }, lang);
    assert.ok(bulky.body.includes('Divano') && !/\{|undefined/.test(bulky.title + bulky.body), lang);
    // Pulsante «Ritirati»: il nome accessibile comincia con il testo visibile.
    assert.ok(translate(lang, 'waste.bulkyDoneAria', { date: 'x' }).startsWith(translate(lang, 'waste.bulkyDoneButton')), lang);
  }
  assert.throws(() => wasteAlertCopy({ rules: [], date: '2026-12-29' }), TypeError);
  assert.throws(() => bulkyAlertCopy({ date: 'domani' }), TypeError);
  assert.equal(wasteAlertCopy({ rules: [paper], date: '2026-12-29' }).title, 'Domani: Carta e cartone');
  for (const lang of LANGS) assert.ok(TRANSLATIONS[lang]['nav.waste'] && TRANSLATIONS[lang]['extra.alerts.waste'], lang);
});

// Admin finto: tabelle in memoria, filtri usati dall'avviso (anche or=), avvisi unici.
function fakeAdmin(tables) {
  const alerts = tables.user_alerts ||= [];
  const reads = tables.__reads ||= [];
  return {
    from(name) {
      const filters = []; let upsertRow = null;
      const builder = {
        select() {
          if (!upsertRow) { reads.push(name); return builder; }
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
        or(expr) {
          const parts = expr.split(',').map(p => p.split('.'));
          filters.push(row => parts.some(([col, op, value]) => op === 'eq' && row[col] === value));
          return builder;
        },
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

test('avviso della sera prima: all\'ora scelta, a chi c\'è, una volta sola', async () => {
  const tables = {
    home_waste_rules: [paper, organic, { ...glass, remind: false },
      { id: 'plastica-carla', user_id: 'carla', home_id: null, kind: 'plastic', label: '', weekdays: [2], every_weeks: 1, start_on: null, notes: '', remind: true }],
    home_waste_days: [
      { id: 'divano', user_id: 'anna', home_id: 'h1', type: 'bulky', rule_id: null, on_date: '2026-12-29', to_date: null, notes: 'Divano e materasso', remind: true, done: false },
      { id: 'vecchio', user_id: 'anna', home_id: 'h1', type: 'bulky', rule_id: null, on_date: '2026-12-29', to_date: null, notes: 'Già fatto', remind: true, done: true },
    ],
    home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }],
    user_alert_preferences: [{ user_id: 'bruno', waste_hour: 22 }],
    user_language_preferences: [{ user_id: 'carla', language: 'en' }],
  };
  // 16:30 a Roma: nessuno aspetta l'avviso, non si legge niente.
  await processWasteAlerts(fakeAdmin(tables), new Date('2026-12-28T15:30:00Z'), { errors: [] });
  assert.deepEqual(tables.__reads, []);
  // 20:10: Anna (le 20 di solito) e Carla; Bruno ha scelto le 22.
  const counts = { errors: [] };
  await processWasteAlerts(fakeAdmin(tables), new Date('2026-12-28T19:10:00Z'), counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(tables.user_alerts.map(a => [a.user_id, a.reference_id, a.event_date]).sort(), [
    ['anna', 'divano', '2026-12-29'], ['anna', 'h1', '2026-12-29'], ['carla', 'carla', '2026-12-29']]);
  assert.ok(tables.user_alerts.every(a => a.kind === 'waste'));
  const anna = tables.user_alerts.find(a => a.user_id === 'anna' && a.reference_id === 'h1');
  assert.equal(anna.title, 'Domani: Carta e cartone', 'il vetro senza promemoria e l\'organico (non di martedì) restano fuori');
  assert.match(anna.body, /Mastello blu/);
  assert.equal(tables.user_alerts.find(a => a.reference_id === 'carla').title, 'Tomorrow: Plastic');
  assert.match(tables.user_alerts.find(a => a.reference_id === 'divano').body, /Divano e materasso/);
  // 22:05: arriva anche a Bruno; Anna e Carla non lo ricevono di nuovo.
  await processWasteAlerts(fakeAdmin(tables), new Date('2026-12-28T21:05:00Z'), { errors: [] });
  assert.deepEqual(tables.user_alerts.filter(a => a.user_id === 'bruno').map(a => a.reference_id).sort(), ['divano', 'h1']);
  assert.equal(tables.user_alerts.length, 5);
  await processWasteAlerts(fakeAdmin(tables), new Date('2026-12-28T22:05:00Z'), { errors: [] });
  assert.equal(tables.user_alerts.length, 5, 'rilanciato non duplica');
});

test('avviso: festivo per tutti, ritiro spostato a domani, tabelle mancanti ed errori', async () => {
  const skip = { home_waste_rules: [paper], home_waste_days: [{ id: 's', user_id: 'anna', home_id: 'h1', type: 'skip', rule_id: null, on_date: '2026-12-29', to_date: null, remind: true, done: false }],
    home_members: [{ home_id: 'h1', user_id: 'anna' }] };
  await processWasteAlerts(fakeAdmin(skip), new Date('2026-12-28T19:10:00Z'), { errors: [] });
  assert.deepEqual(skip.user_alerts, [], 'festivo: nessun avviso');
  const moved = { home_waste_rules: [{ ...paper, weekdays: [1] }], home_waste_days: [{ id: 'm', user_id: 'anna', home_id: 'h1', type: 'move', rule_id: 'carta', on_date: '2026-12-28', to_date: '2026-12-29', remind: true, done: false }],
    home_members: [{ home_id: 'h1', user_id: 'anna' }] };
  await processWasteAlerts(fakeAdmin(moved), new Date('2026-12-28T19:10:00Z'), { errors: [] });
  assert.deepEqual(moved.user_alerts.map(a => a.title), ['Domani: Carta e cartone'], 'il ritiro spostato a domani avvisa');
  const missing = { error: { home_waste_rules: { code: 'PGRST205', message: 'missing' } } };
  const quiet = { errors: [] };
  await processWasteAlerts(fakeAdmin(missing), new Date('2026-12-28T19:10:00Z'), quiet);
  assert.deepEqual(quiet.errors, [], 'migrazione non eseguita: niente errori');
  const broken = { error: { home_waste_rules: { code: '57014', message: 'timeout' } } };
  const loud = { errors: [] };
  await processWasteAlerts(fakeAdmin(broken), new Date('2026-12-28T19:10:00Z'), loud);
  assert.match(loud.errors[0], /^Differenziata: timeout/);
  // Colonna dell'ora non ancora creata: le 20 per tutti.
  const noColumn = { home_waste_rules: [paper], home_waste_days: [], home_members: [{ home_id: 'h1', user_id: 'anna' }], error: { user_alert_preferences: { code: '42703', message: 'column' } } };
  const fine = { errors: [] };
  await processWasteAlerts(fakeAdmin(noColumn), new Date('2026-12-28T19:10:00Z'), fine);
  assert.deepEqual(fine.errors, []);
  assert.equal(noColumn.user_alerts.length, 1);
});

test('collegamenti: menu, notifiche, lavoro di ogni ora, backup e ripristino', () => {
  assert.equal(menuGroupOf('waste'), 'daily');
  assert.equal(menuGroupOf('tags'), 'tools', 'i QR degli oggetti tra gli strumenti, per fare posto');
  for (const g of MENU_GROUPS) assert.ok(g.items.length <= 12, g.id);
  assert.match(read('app/MainApp.jsx'), /\{tab==='waste'&&<Waste client=\{client\} demo=\{demo\}/);
  assert.ok(pushKindAllowed({}, 'waste') && !pushKindAllowed({ push_waste: false }, 'waste'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_waste','extra\.alerts\.waste'\]/);
  assert.match(read('app/api/cron/waste/route.js'), /scheduledCallAuthorized\(request, admin\)/);
  assert.match(read('supabase/migrate_v79_cron_differenziata.sql'), /cron\.schedule\('casa-differenziata', '4 \* \* \* \*'/);
  assert.ok(!read('scripts/db-tests.sh').includes('migrate_v79_cron_differenziata.sql'), 'pg_cron solo su Supabase');
  assert.ok(read('scripts/db-tests.sh').includes('migrate_v79_differenziata.sql'));
  const names = BACKUP_TABLES.map(t => t.name);
  assert.ok(names.includes('home_waste_rules') && names.includes('home_waste_days'));
  assert.ok(RESTORE_ORDER.indexOf('home_waste_rules') < RESTORE_ORDER.indexOf('home_waste_days'), 'prima i ritiri, poi i giorni che li citano');
  assert.equal(LINKS.rule_id, 'home_waste_rules');
  assert.deepEqual(WASTE_HOURS, [17, 18, 19, 20, 21, 22, 23]);
});
