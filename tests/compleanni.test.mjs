// Compleanni e ricorrenze (scelta dell'utente del 24 dicembre 2026, giro 11): lib/occasions.mjs, gli avvisi
// (lib/occasion-alerts.mjs) e i collegamenti con Agenda, riepilogo, backup e notifiche. Il database è in
// supabase/tests/v85_test.sql, il browser in scripts/prove-compleanni.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OCCASION_KINDS, occasionDate, nextOccasion, yearsAt, upcomingOccasions, occasionEvents, normalizeOccasion, normalizeGift, normalizeBudget, giftBoard, birthdaySuggestions, nameDays } from '../lib/occasions.mjs';
import { pendingOccasions, occasionAlertCopy, processOccasionAlerts } from '../lib/occasion-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { loadSummaryExtras, summaryExtrasCopy, summaryExtraCount } from '../lib/summary-extras.mjs';
import { BACKUP_TABLES } from '../lib/backup-tables.mjs';
import { RESTORE_ORDER, LINKS, NO_HOME, prepareRows } from '../lib/backup-restore.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'], TODAY = '2026-12-24';
const luca = { id: 'luca', user_id: 'anna', home_id: 'h1', kind: 'birthday', name: 'Luca', month: 12, day: 31, since_year: 2018, about_user: null, remind_days: 7 };
const ada = { id: 'ada', user_id: 'anna', home_id: 'h1', kind: 'birthday', name: 'Zia Ada', month: 2, day: 29, since_year: null, about_user: null, remind_days: null };
const nozze = { id: 'nozze', user_id: 'anna', home_id: 'h1', kind: 'anniversary', name: 'Matrimonio', month: 12, day: 24, since_year: 2001, about_user: null, remind_days: 3 };

test('la data di ogni anno, il 29 febbraio e gli anni compiuti', () => {
  assert.equal(occasionDate(ada, 2027), '2027-02-28');
  assert.equal(occasionDate(ada, 2028), '2028-02-29');
  assert.equal(nextOccasion(nozze, TODAY), TODAY, 'oggi compreso');
  assert.equal(nextOccasion(nozze, '2026-12-25'), '2027-12-24');
  assert.equal(yearsAt(luca, '2026-12-31'), 8);
  assert.equal(yearsAt({ ...luca, since_year: 2026 }, '2026-12-31'), null, 'l\'anno di nascita non è un compleanno');
  assert.equal(yearsAt(ada, '2027-02-28'), null);
  assert.deepEqual(upcomingOccasions([ada, luca, nozze], TODAY).map(x => [x.occasion.id, x.days, x.years]), [['nozze', 0, 25], ['luca', 7, 8], ['ada', 66, null]]);
  assert.deepEqual(occasionEvents([luca, nozze], '2026-12-25', '2027-12-31').map(e => [e.id, e.years]), [['luca-2026', 8], ['nozze-2027', 26], ['luca-2027', 9]]);
  assert.deepEqual(occasionEvents([{ ...luca, since_year: 2030 }], TODAY, '2027-12-31'), [], 'prima dell\'inizio non c\'è');
});

test('dal modulo: ricorrenza, regalo e budget', () => {
  const ok = normalizeOccasion({ kind: 'birthday', name: '  Luca ', month: '12', day: '31', since_year: '2018', about_user: 'x', remind_days: '7', notes: '' }, { members: [{ user_id: 'anna' }], homeId: 'h1', today: TODAY });
  assert.deepEqual(ok.value, { kind: 'birthday', name: 'Luca', month: 12, day: 31, since_year: 2018, about_user: null, remind_days: 7, notes: '' }, 'chi non è nella casa non si collega');
  const one = (patch, options = {}) => normalizeOccasion({ kind: 'birthday', name: 'Luca', month: '2', day: '29', since_year: '', remind_days: '', ...patch }, { today: TODAY, ...options });
  assert.equal(one({}).value.remind_days, null);
  assert.equal(one({ about_user: 'anna' }, { members: [{ user_id: 'anna' }], homeId: 'h1' }).value.about_user, 'anna');
  assert.equal(one({ about_user: 'anna' }, { members: [{ user_id: 'anna' }], homeId: null }).value.about_user, null, 'nello spazio personale nessuno');
  assert.equal(one({ kind: 'name_day', since_year: '1990' }).value.since_year, null, 'l\'onomastico non ha anni');
  assert.equal(one({ name: ' ' }).error, 'occasions.error.name');
  assert.equal(one({ day: '30' }).error, 'occasions.error.date');
  assert.equal(one({ month: '' }).error, 'occasions.error.date');
  for (const since_year of ['2027', '90', 'abc']) assert.equal(one({ since_year }).error, 'occasions.error.year', since_year);
  assert.deepEqual(normalizeGift({ title: ' Zaino ', price: '45,50', link: 'negozio.example/zaino' }).value, { title: 'Zaino', price_cents: 4550, link: 'https://negozio.example/zaino' });
  assert.deepEqual(normalizeGift({ title: 'Libro', price: '', link: '' }).value, { title: 'Libro', price_cents: null, link: '' });
  for (const link of ['javascript:alert(1)', 'https://', 'zaino', 'ftp://x.it']) assert.equal(normalizeGift({ title: 'X', link }).error, 'occasions.error.link', link);
  assert.equal(normalizeGift({ title: '' }).error, 'occasions.error.gift');
  assert.equal(normalizeGift({ title: 'X', price: '-1' }).error, 'occasions.error.price');
  assert.deepEqual([normalizeBudget('60'), normalizeBudget(''), normalizeBudget('abc').error], [{ value: 6000 }, { value: null }, 'occasions.error.price']);
});

test('regali: idee, comprati per quest\'anno, quelli degli anni prima', () => {
  const board = giftBoard([{ id: 1, title: 'Zaino', for_year: null }, { id: 2, title: 'Libro', for_year: 2026, price_cents: 1800 }, { id: 3, title: 'Penna', for_year: 2026, price_cents: null }, { id: 4, title: 'Sciarpa', for_year: 2024, price_cents: 2000 }, { id: 5, title: 'Gioco', for_year: 2025 }], 2026);
  assert.deepEqual([board.ideas.length, board.bought.length, board.spentCents, board.past.map(g => g.title)], [1, 2, 1800, ['Gioco', 'Sciarpa']]);
  assert.deepEqual(giftBoard([{ title: 'Libro', for_year: 2026 }], 2027).past.length, 1, 'passata la festa, va tra quelli già fatti');
});

test('proposte: persone della Salute senza compleanno, onomastici', () => {
  assert.deepEqual(birthdaySuggestions([{ id: 'p1', name: 'luca', birth_on: '2018-12-31' }, { id: 'p2', name: 'Nonna', birth_on: '1945-02-01' }, { id: 'p3', name: 'Senza data', birth_on: null }], [luca]).map(p => [p.name, p.month, p.day, p.since_year]), [['Nonna', 2, 1, 1945]]);
  const days = name => nameDays(name).map(d => `${d.day}/${d.month}`);
  assert.deepEqual(days('Francesca Rossi'), ['9/3', '4/10']);
  assert.deepEqual(days('  Nicolò '), ['6/12']);
  assert.deepEqual(days('Stefano'), ['26/12']);
  assert.deepEqual(days('Xyz'), []);
  assert.deepEqual(days(''), []);
});

test('avvisi: in anticipo una volta sola, il giorno stesso, mai a chi festeggia', async () => {
  const pending = pendingOccasions([luca, ada, nozze, { ...luca, id: 'gen', month: 1, day: 20, remind_days: 7 }], TODAY);
  assert.deepEqual(pending.map(p => [p.occasion.id, p.event_date, p.source.days]), [['luca', '2026-12-24', 7], ['nozze', '2026-12-24', 0]], 'senza avviso o ancora lontano: niente');
  assert.equal(pendingOccasions([luca], '2026-12-29')[0].event_date, '2026-12-24', 'giro saltato: stesso avviso, stessa data');
  assert.equal(pendingOccasions([luca], '2026-12-31')[0].event_date, '2026-12-31');
  for (const lang of LANGS) for (const kind of OCCASION_KINDS) for (const [days, years] of [[7, 8], [1, 1], [0, null]]) {
    const copy = occasionAlertCopy({ kind, name: 'Luca', date: '2026-12-31', years, days }, lang);
    assert.ok(copy.title.includes('Luca') && !/\{|undefined|server\./.test(copy.title + copy.body), `${lang} ${kind} ${JSON.stringify(copy)}`);
  }
  assert.deepEqual(occasionAlertCopy({ kind: 'birthday', name: 'Luca', date: '2026-12-31', years: 8, days: 7 }, 'it'), { title: 'Tra 7 giorni: compleanno di Luca', body: '31 dic 2026 · compie 8 anni' });
  assert.throws(() => occasionAlertCopy({ kind: 'x', name: 'Luca', date: '2026-12-31' }), TypeError);

  const alerts = [];
  const rows = { home_occasions: [{ ...luca, about_user: 'bruno' }, { ...nozze, home_id: null }], home_members: ['anna', 'bruno', 'carla'].map(user_id => ({ home_id: 'h1', user_id })), user_language_preferences: [] };
  const admin = { from: name => { const filters = []; let up = null; const add = f => { filters.push(f); return b; };
    const b = { select: () => { if (!up) return b; const added = []; for (const r of up) if (!alerts.some(a => ['user_id', 'kind', 'reference_id', 'event_date'].every(k => a[k] === r[k]))) { alerts.push(r); added.push(r); } return Promise.resolve({ data: added, error: null }); },
      order: () => b, range: (from, to) => b.then(r => ({ ...r, data: r.data.slice(from, to + 1) })), eq: (c, v) => add(r => r[c] === v), in: (c, vs) => add(r => vs.includes(r[c])), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), lte: (c, v) => add(r => r[c] <= v), gte: (c, v) => add(r => r[c] >= v),
      upsert: r => { up = [].concat(r); return b; }, then: (ok, no) => Promise.resolve({ data: (rows[name] || []).filter(r => filters.every(f => f(r))), error: null }).then(ok, no) }; return b; } };
  const counts = { errors: [] };
  await processOccasionAlerts(admin, TODAY, counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(alerts.map(a => `${a.user_id}|${a.reference_id}`).sort(), ['anna|luca', 'anna|nozze', 'carla|luca'], 'Bruno, che festeggia, non riceve niente');
  await processOccasionAlerts(admin, '2026-12-26', { errors: [] });
  assert.equal(alerts.length, 3, 'due giorni dopo non si ripete');
  const missing = { errors: [] };
  await processOccasionAlerts({ from: () => { const b = { select: () => b, not: () => b, order: () => b, range: () => b, then: ok => Promise.resolve({ data: null, error: { code: 'PGRST205' } }).then(ok) }; return b; } }, TODAY, missing);
  assert.deepEqual(missing.errors, []);
});

test('Agenda, calendario e riepilogo: ogni anno da sole', async () => {
  const items = agendaItems({ occasions: [luca, nozze] }, { from: '2027-12-20', to: '2028-01-02', today: TODAY });
  assert.deepEqual(items.map(i => [i.kind, i.tab, i.date, i.sub, i.years]), [['occasion', 'occasions', '2027-12-24', 'anniversary', 26], ['occasion', 'occasions', '2027-12-31', 'birthday', 9]]);
  const extra = [{ uid: 'occasion-luca-2026', date: '2026-12-31', key: 'occasionYears', params: { occasionKind: 'birthday', name: 'Luca', count: 8 } }, { uid: 'occasion-ada-2027', date: '2027-02-28', key: 'occasion', params: { occasionKind: 'birthday', name: 'Ada', count: 0 } }];
  const ics = calendarText([], '20261224T090000Z', 'it', [], [], extra).replace(/\r\n /g, '');
  assert.match(ics, /SUMMARY:Compleanno di Luca \(8 anni\)/);
  assert.match(ics, /SUMMARY:Compleanno di Ada\r?\n/);
  const db = { home_occasions: [luca, nozze, ada] };
  const admin = { from: name => { const filters = []; const add = f => { filters.push(f); return b; };
    const b = { select: () => b, order: () => b, range: () => b, in: (c, vs) => add(r => vs.includes(r[c])), eq: (c, v) => add(r => r[c] === v), is: (c, v) => add(r => (r[c] ?? null) === v), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), gte: (c, v) => add(r => r[c] >= v), lte: (c, v) => add(r => r[c] <= v),
      then: (ok, no) => Promise.resolve(name in db ? { data: db[name].filter(r => filters.every(f => f(r))), error: null } : { data: null, error: { code: 'PGRST205' } }).then(ok, no) }; return b; } };
  const extras = await loadSummaryExtras(admin, { ids: ['anna'], memberships: new Map([['anna', [{ home_id: 'h1', user_id: 'anna' }]]]), today: TODAY });
  const [section] = summaryExtrasCopy({ language: 'it', extra: extras.get('anna') });
  assert.deepEqual([section.heading, section.rows], ['Compleanni e ricorrenze', ['Anniversario «Matrimonio»: 24 dic 2026 (25 anni)', 'Compleanno di Luca: 31 dic 2026 (8 anni)']]);
  assert.equal(summaryExtraCount(extras.get('anna')), 0, 'da sole non fanno partire il riepilogo');
});

test('collegamenti: menu, notifiche, backup e ripristino, testi accessibili', () => {
  assert.match(read('app/MainApp.jsx'), /<Occasions client=\{client\} demo=\{demo\} user=\{user\} homeId=\{activeHomeId\} canWrite=\{canWrite\} members=\{homeMembers\}/);
  assert.match(read('lib/daily-jobs.mjs'), /await processOccasionAlerts\(admin,today,counts,/);
  assert.ok(pushKindAllowed({}, 'occasion') && !pushKindAllowed({ push_occasions: false }, 'occasion'));
  const names = BACKUP_TABLES.map(t => t.name);
  for (const t of ['home_occasions', 'home_gifts', 'home_gift_budgets']) assert.ok(names.includes(t) && RESTORE_ORDER.includes(t), t);
  assert.ok(RESTORE_ORDER.indexOf('home_occasions') < RESTORE_ORDER.indexOf('home_gifts'));
  assert.equal(LINKS.occasion_id, 'home_occasions');
  assert.ok(NO_HOME.includes('home_gifts') && NO_HOME.includes('home_gift_budgets'));
  const about = (homeId, members) => prepareRows('home_occasions', [{ ...luca, about_user: 'bruno' }], { homeId, userId: 'anna', members })[0].about_user;
  assert.deepEqual([about('h2', ['anna']), about('h2', ['anna', 'bruno']), about(null, null)], [null, 'bruno', null]);
  for (const lang of LANGS) {
    const starts = (full, params, short, shortParams = {}) => assert.ok(translate(lang, full, params).startsWith(translate(lang, short, shortParams)), `${lang} ${full}`);
    starts('occasions.markBoughtNamed', { title: 'x' }, 'occasions.markBought');
    starts('occasions.giftsAria', { count: 2, name: 'x' }, 'occasions.gifts', { count: 2 });
    starts('occasions.addNamed', { name: 'x' }, 'occasions.addSuggested');
  }
});
