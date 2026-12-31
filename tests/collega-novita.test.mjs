// «Collegare le novità di oggi» (scelta dell'utente del 24 dicembre 2026, giro 11): ritiri della
// differenziata, turni delle faccende, colf e badanti e menu nell'Agenda, nella ricerca, nel calendario
// del telefono e nel riepilogo via email. L'«Annulla» del cestino è in annulla-altre.test.mjs e nel
// browser (scripts/prove-collega-novita.mjs); il database in supabase/tests/v83_test.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import { wasteEvents, choreEvents, staffEvents, mealEvents, bySpace } from '../lib/household-events.mjs';
import { AGENDA_KINDS, agendaItems, agendaKinds, savedAgendaKinds } from '../lib/agenda.mjs';
import { SEARCH_SOURCES, searchEverything } from '../lib/search.mjs';
import { loadSummaryExtras, summaryExtrasCopy, summaryExtraCount } from '../lib/summary-extras.mjs';
import { startFakeSupabase } from './helpers/fake-supabase.mjs';

const TODAY = '2026-12-24'; // giovedì
const rules = [
  { id: 'carta', user_id: 'anna', home_id: 'h1', kind: 'paper', label: '', weekdays: [2], every_weeks: 1, start_on: null, notes: '', remind: true },
  { id: 'umido', user_id: 'anna', home_id: 'h1', kind: 'organic', label: 'Mastello verde', weekdays: [1, 5], every_weeks: 1, start_on: null, notes: '', remind: true },
];
const days = [{ id: 'g1', user_id: 'anna', home_id: 'h1', type: 'skip', rule_id: 'umido', on_date: '2026-12-25', to_date: null, notes: '', done: false },
  { id: 'g2', user_id: 'anna', home_id: 'h1', type: 'bulky', rule_id: null, on_date: '2026-12-30', to_date: null, notes: 'Divano', done: false }];
const chore = { id: 'bagno', user_id: 'anna', home_id: 'h1', title: 'Pulire il bagno', every_days: 7, next_on: '2026-12-26', turn: 1, people: [{ name: 'Anna', user_id: 'anna' }, { name: 'Bruno', user_id: 'bruno' }] };
const maria = { id: 'maria', user_id: 'anna', home_id: 'h1', name: 'Maria', role: 'cleaner', started_on: '2025-03-01', ended_on: null, remind: true };
const meals = [{ id: 'm2', user_id: 'anna', home_id: 'h1', on_date: '2026-12-25', slot: 'dinner', title: 'Tortellini in brodo' }, { id: 'm1', user_id: 'anna', home_id: 'h1', on_date: '2026-12-25', slot: 'lunch', title: 'Arrosto' }];

test('ritiri: un evento al giorno con i giorni speciali, e gli ingombranti', () => {
  const out = wasteEvents(rules, days, TODAY, '2026-12-31');
  assert.deepEqual(out.map(e => [e.date, e.sub, (e.rules || []).map(r => r.id).join()]), [['2026-12-28', 'collection', 'umido'], ['2026-12-29', 'collection', 'carta'], ['2026-12-30', 'bulky', '']], 'a Natale l\'umido è saltato');
  assert.deepEqual(wasteEvents(rules, days, '2026-12-31', TODAY), [], 'periodo al contrario: niente');
  assert.deepEqual([...bySpace([{ id: 1, home_id: 'h' }, { id: 2, user_id: 'a', home_id: null }]).keys()], ['h', 'u:a']);
});

test('turni: il prossimo e quelli dopo, ognuno con la sua persona; in ritardo si riparte da oggi', () => {
  assert.deepEqual(choreEvents(chore, '2027-01-12', TODAY).map(e => [e.date, e.person.name, e.open]), [['2026-12-26', 'Bruno', true], ['2027-01-02', 'Anna', false], ['2027-01-09', 'Bruno', false]]);
  assert.deepEqual(choreEvents({ ...chore, next_on: '2026-12-20' }, '2027-01-02', TODAY).map(e => e.date), ['2026-12-20', '2026-12-31'], 'come «Fatto»: dal giorno in cui si fa');
  assert.equal(choreEvents({ ...chore, people: [] }, '2027-01-02', TODAY).length, 0);
  assert.equal(choreEvents({ ...chore, every_days: 1 }, '2027-12-31', TODAY, 5).length, 5);
});

test('colf e badanti: contributi non segnati nel periodo e tredicesima di dicembre', () => {
  const entries = ['2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3'].map((period, i) => ({ id: `e${i}`, worker_id: 'maria', kind: 'inps', on_date: '2026-10-05', period }));
  const out = staffEvents(maria, entries, '2026-12-01', '2027-01-31', TODAY);
  assert.deepEqual(out.map(e => [e.sub, e.date]), [['thirteenth', '2026-12-20'], ['inps', '2027-01-11']], 'il 10 gennaio 2027 è domenica: lunedì 11');
  assert.deepEqual([out[1].quarter, out[1].year], [4, 2026]);
  assert.deepEqual(staffEvents(maria, [...entries, { id: 't', worker_id: 'maria', kind: 'pay', on_date: '2026-12-18', period: '2026-13' }, { id: 'q', worker_id: 'maria', kind: 'inps', on_date: '2027-01-04', period: '2026-Q4' }], '2026-12-01', '2027-01-31', TODAY), []);
  assert.deepEqual(staffEvents({ ...maria, ended_on: '2026-10-31' }, entries, '2026-12-15', '2026-12-31', TODAY), [], 'rapporto finito: niente tredicesima di dicembre');
});

test('pasti in ordine di giorno e momento', () => {
  assert.deepEqual(mealEvents(meals, TODAY, '2026-12-31').map(e => e.title), ['Arrosto', 'Tortellini in brodo']);
});

test('Agenda: le voci nuove, accese anche per chi aveva già scelto i tipi', () => {
  const items = agendaItems({ wasteRules: rules, wasteDays: days, chores: [chore], workers: [maria], workerEntries: [], meals }, { from: '2026-12-21', to: '2027-01-03', today: TODAY });
  const by = kind => items.filter(i => i.kind === kind);
  assert.deepEqual(by('waste').map(i => i.date), ['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-01'], 'da oggi in poi');
  assert.deepEqual(by('chore').map(i => [i.title, i.detail, i.date]), [['Pulire il bagno', 'Bruno', '2026-12-26'], ['Pulire il bagno', 'Anna', '2027-01-02']]);
  const late = agendaItems({ chores: [{ ...chore, next_on: '2026-12-22' }] }, { from: '2026-12-21', to: '2026-12-27', today: TODAY });
  assert.deepEqual(late.map(i => [i.date, i.late]), [['2026-12-22', true]], 'il turno saltato resta, in ritardo');
  assert.ok(by('staff').some(i => i.sub === 'thirteenth'));
  assert.deepEqual(by('meal').map(i => i.slot), ['lunch', 'dinner']);
  assert.equal(new Set(items.map(i => i.id)).size, items.length, 'ogni voce ha il suo id');
  // La scelta salvata prima elencava i tipi accesi: quelli nuovi partono accesi.
  assert.deepEqual(agendaKinds(['bill', 'health']), ['bill', 'health', 'waste', 'chore', 'staff', 'meal', 'food', 'occasion', 'condo', 'allowance', 'loan', 'school', 'event', 'voucher', 'purchase', 'trip', 'procedure', 'car', 'subscription', 'policy', 'shift', 'fine', 'care', 'custody', 'material', 'cover', 'benefit', 'kit', 'break', 'meeting', 'planb', 'move', 'pact', 'party', 'challenge', 'favor', 'away', 'letter', 'sale', 'freetime', 'countdown']);
  assert.deepEqual(agendaKinds(savedAgendaKinds(['bill', 'waste'])), ['bill', 'waste']);
  assert.deepEqual(agendaKinds(null), AGENDA_KINDS);
});

test('ricerca: le quattro sezioni, con i tipi di rifiuto a parole', async () => {
  for (const [type, tab] of [['wasteRules', 'waste'], ['chores', 'tasks'], ['workers', 'staff'], ['meals', 'shopping']]) assert.equal(SEARCH_SOURCES.find(s => s.type === type)?.tab, tab);
  const source = SEARCH_SOURCES.find(s => s.type === 'wasteRules');
  assert.deepEqual(source.codes, { column: 'kind', group: 'waste' });
  // «vetro» trova il ritiro del vetro (salvato come «glass»); senza un nome scritto la voce porta la chiave
  // del tipo e la finestra la traduce.
  const fake = await startFakeSupabase();
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const token = fake.addUser('anna', 'anna@example.org');
    fake.seed('home_waste_rules', [{ id: 'r', user_id: 'anna', home_id: null, kind: 'glass', label: '', notes: 'campana verde' }, { id: 'x', user_id: 'altro', home_id: null, kind: 'glass', label: '', notes: '' }]);
    fake.seed('home_workers', [{ id: 'w', user_id: 'anna', home_id: null, name: 'Maria Vetrano', role: 'cleaner' }]);
    const client = createClient(fake.url, 'chiave-pubblica-finta', { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const out = await searchEverything(client, { text: 'vetr', userId: 'anna', homeId: null, categories: { waste: { Vetro: 'glass' } } });
    assert.deepEqual(out.results.filter(r => ['waste', 'staff'].includes(r.tab)).map(r => [r.type, r.id, r.title, r.titleKey || null]), [['wasteRules', 'r', '', 'waste.kind.glass'], ['workers', 'w', 'Maria Vetrano', null]]);
  } finally { await fake.close(); }
});

function fakeAdmin(db) {
  const missing = { data: null, error: { code: 'PGRST205', message: 'missing' } };
  return { from(name) {
    const filters = [];
    const add = f => { filters.push(f); return b; };
    const b = { select: () => b, order: () => b, range: () => b, in: (c, vs) => add(r => vs.includes(r[c])), eq: (c, v) => add(r => r[c] === v), is: (c, v) => add(r => (r[c] ?? null) === v),
      not: (c, _o, v) => add(r => (r[c] ?? null) !== v), gte: (c, v) => add(r => r[c] >= v), lte: (c, v) => add(r => r[c] <= v),
      then: (ok, no) => Promise.resolve(name in db ? { data: db[name].filter(r => filters.every(f => f(r))), error: null } : missing).then(ok, no) };
    return b;
  } };
}
const memberships = new Map([['anna', [{ home_id: 'h1', user_id: 'anna' }]], ['bruno', [{ home_id: 'h1', user_id: 'bruno' }]], ['carla', []]]);

test('riepilogo: contributi, turni, ritiri e menu; ritiri e menu da soli non lo fanno partire', async () => {
  const db = { home_waste_rules: rules, home_waste_days: days, home_chores: [chore], home_workers: [maria], home_worker_entries: [], home_meals: meals };
  const extras = await loadSummaryExtras(fakeAdmin(db), { ids: ['anna', 'bruno', 'carla'], memberships, today: TODAY });
  const anna = extras.get('anna'), bruno = extras.get('bruno');
  assert.deepEqual(anna.chores.map(c => [c.person, c.mine]), [['Bruno', false]]);
  assert.equal(bruno.chores[0].mine, true);
  const it = summaryExtrasCopy({ language: 'it', extra: bruno });
  const rows = heading => it.find(s => s.heading === heading)?.rows || [];
  assert.ok(rows('Colf, babysitter e badanti').some(r => r === 'Tredicesima 2026 di Maria: da pagare a dicembre'), JSON.stringify(rows('Colf, babysitter e badanti')));
  assert.deepEqual(rows('Turni delle faccende'), ['Pulire il bagno: tocca a te, 26 dic 2026']);
  assert.deepEqual(rows('Raccolta differenziata'), ['28 dic 2026: Mastello verde', '29 dic 2026: Carta e cartone', '30 dic 2026: ritiro degli ingombranti (Divano)']);
  assert.deepEqual(rows('Menu della settimana'), ['25 dic 2026 – Pranzo: Arrosto · Cena: Tortellini in brodo']);
  assert.equal(summaryExtrasCopy({ language: 'it', extra: extras.get('carla') }).length, 0, 'chi non è nella casa non vede nulla');
  for (const lang of ['en', 'es', 'fr', 'de', 'pt']) {
    const words = summaryExtrasCopy({ language: lang, extra: bruno }).flatMap(s => [s.heading, ...s.rows]).join(' | ');
    assert.ok(!/\{|\}|undefined|server\.summary|waste\.|meals\./.test(words), `${lang}: ${words}`);
  }
  // Solo ritiri, menu e turni di altri: niente email da sola.
  const quiet = await loadSummaryExtras(fakeAdmin({ ...db, home_workers: [] }), { ids: ['anna', 'bruno'], memberships, today: TODAY });
  assert.equal(summaryExtraCount(quiet.get('anna')), 0);
  assert.equal(summaryExtraCount(quiet.get('bruno')), 1, 'il suo turno invece conta');
});

test('calendario del telefono: ritiri, turni, contributi e pasti nella lingua di chi ha creato il collegamento', async () => {
  const fake = await startFakeSupabase();
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: fake.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'chiave-pubblica-finta', SUPABASE_SECRET_KEY: 'chiave-di-servizio-finta' });
  try {
    const ANNA = '11111111-1111-4111-8111-111111111111', HOME = '10000000-0000-4000-8000-0000000000c1', OTHER = '10000000-0000-4000-8000-0000000000c2';
    const token = fake.addUser(ANNA, 'anna@example.org');
    fake.seed('home_members', [{ home_id: HOME, user_id: ANNA, role: 'owner' }]);
    fake.seed('user_language_preferences', [{ user_id: ANNA, language: 'en' }]);
    const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    const every = [1, 2, 3, 4, 5, 6, 7];
    fake.seed('home_waste_rules', [{ ...rules[0], user_id: ANNA, home_id: HOME, weekdays: every }, { ...rules[1], id: 'altri', user_id: 'altro', home_id: OTHER, weekdays: every }]);
    fake.seed('home_waste_days', [{ id: 'b', user_id: ANNA, home_id: HOME, type: 'bulky', rule_id: null, on_date: day(3), to_date: null, notes: 'Sofa', done: false }]);
    fake.seed('home_chores', [{ ...chore, user_id: ANNA, home_id: HOME, next_on: day(2) }]);
    fake.seed('home_workers', [{ ...maria, user_id: ANNA, home_id: null, started_on: day(-20) }]);
    fake.seed('home_worker_entries', []);
    fake.seed('home_meals', [{ id: 'cena', user_id: ANNA, home_id: HOME, on_date: day(1), slot: 'dinner', title: 'Pizza' }, { id: 'loro', user_id: 'altro', home_id: OTHER, on_date: day(1), slot: 'dinner', title: 'Di altri' }]);
    const feed = await import('../app/api/calendar/feed/route.js');
    const reader = await import('../app/api/calendar/[token]/route.js');
    const { url } = await (await feed.POST(new Request('https://casa.example/api/calendar/feed', { method: 'POST', headers: { authorization: `Bearer ${token}` } }))).json();
    const res = await reader.GET(new Request(url), { params: Promise.resolve({ token: url.split('/').pop() }) });
    assert.equal(res.status, 200);
    const events = new ICAL.Component(ICAL.parse(await res.text())).getAllSubcomponents('vevent').map(v => new ICAL.Event(v));
    const titles = events.map(e => e.summary);
    const waste = events.filter(e => e.uid.startsWith('waste-') && e.summary.startsWith('Collection'));
    assert.ok(waste.length >= 60 && waste.length <= 62, `un ritiro al giorno per 60 giorni (${waste.length})`);
    assert.equal(waste[0].summary, 'Collection: Paper and cardboard');
    assert.ok(titles.includes('Bulky waste pickup: Sofa'));
    assert.ok(titles.includes("Pulire il bagno: Bruno's turn") && titles.includes("Pulire il bagno: Anna's turn"), 'i turni dei prossimi 30 giorni');
    assert.ok(titles.some(t => t.startsWith('INPS contributions for Maria (Q')), titles.filter(t => !t.startsWith('Collection')).join(' | '));
    assert.ok(titles.includes('Dinner: Pizza'));
    assert.ok(!titles.some(t => t.includes('Di altri')), 'niente delle case di altri');
    assert.equal(new Set(events.map(e => e.uid)).size, events.length, 'ogni evento ha il suo uid');
  } finally { await fake.close(); }
});
