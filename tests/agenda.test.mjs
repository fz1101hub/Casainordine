// Agenda unica e foglio della settimana (scelta dell'utente del 1° dicembre 2026): lib/agenda.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AGENDA_KINDS, AGENDA_TABS, agendaRange, agendaDays, agendaItems, agendaByDay, agendaTotal, shiftAnchor, weekStart, weeklySheet } from '../lib/agenda.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';
import { MENU_TOP } from '../lib/menu-groups.mjs';

const TODAY = '2026-12-01'; // martedì
const sources = () => ({
  bills: [
    { id: 'luce', title: 'Luce', supplier: 'Enel', amount: 84.5, due_date: '2026-12-03', paid_at: null },
    { id: 'gas', title: 'Gas', supplier: 'Eni', amount: 60, due_date: '2026-11-20', paid_at: null },
    { id: 'vecchia', title: 'Acqua', amount: 30, due_date: '2026-08-01', paid_at: null },
    { id: 'pagata', title: 'Tel', amount: 20, due_date: '2026-12-02', paid_at: '2026-12-01T10:00:00Z' },
    { id: 'stima', title: 'Luce · Enel', supplier: 'Enel', amount: 70, due_date: '2026-12-29', paid_at: null, is_estimate: true },
  ],
  plans: [{ id: 'p', title: 'Retta' }],
  installments: [{ id: 'r1', plan_id: 'p', label: 'Dicembre', due_on: '2026-12-05', amount_cents: 35000, paid_on: null }, { id: 'r0', plan_id: 'p', label: 'Novembre', due_on: '2026-11-05', amount_cents: 35000, paid_on: '2026-11-04' }],
  taxSettings: [{ id: 't', groups: ['imu'], remind_days: 14, done: [] }],
  people: [{ id: 'nonna', name: 'Nonna' }],
  appointments: [{ id: 'v', person_id: 'nonna', kind: 'visit', title: 'Cardiologo', on_date: '2026-12-04', at_time: '09:30:00', place: 'Ospedale' }, { id: 'fatta', person_id: 'nonna', kind: 'visit', title: 'Vecchia', on_date: '2026-12-02', done_on: '2026-12-02' }],
  documents: [{ id: 'ci', holder: 'Luca', kind: 'identity_card', label: '', expires_on: '2026-12-06' }],
  pets: [{ id: 'fido', name: 'Fido' }], petTasks: [{ id: 'anti', pet_id: 'fido', title: 'Antiparassitario', next_on: '2026-12-02', every_days: 14 }],
  contracts: [{ id: 'c', supplier: 'Assicurazione', service: 'Casa', renewal_on: '2026-12-15' }],
  assets: [{ id: 'cal', name: 'Caldaia', next_service_on: '2026-12-01', warranty_until: '2027-03-01' }],
  meters: [{ id: 'm', meter_name: 'Acqua', next_due_on: '2026-12-07' }],
  tasks: [{ id: 'k', title: 'Pulire grondaie', due_date: '2026-11-28', done_at: null }, { id: 'k2', title: 'Fatta', due_date: '2026-12-02', done_at: '2026-12-01T09:00:00Z' }],
});

test('settimane da lunedì, mesi con le settimane complete, avanti e indietro', () => {
  assert.equal(weekStart(TODAY), '2026-11-30');
  assert.equal(weekStart('2026-12-06'), '2026-11-30', 'la domenica chiude la settimana');
  assert.deepEqual(agendaRange(TODAY, 'week'), { from: '2026-11-30', to: '2026-12-06', first: '2026-11-30', last: '2026-12-06' });
  const month = agendaRange(TODAY, 'month');
  assert.deepEqual(month, { from: '2026-11-30', to: '2027-01-03', first: '2026-12-01', last: '2026-12-31' });
  assert.equal(agendaDays(month).length, 5);
  assert.ok(agendaDays(month).every(w => w.length === 7));
  assert.equal(agendaRange('2028-02-10', 'month').last, '2028-02-29');
  assert.equal(shiftAnchor('2026-12-15', 'month', 1), '2027-01-01');
  assert.equal(shiftAnchor('2026-01-31', 'month', -1), '2025-12-01');
  assert.equal(shiftAnchor(TODAY, 'week', -1), '2026-11-23');
  assert.throws(() => agendaRange('ieri'), TypeError);
});

test('settimana: tutte le sezioni, in ordine, con le voci in ritardo', () => {
  const range = agendaRange(TODAY, 'week');
  const items = agendaItems(sources(), { from: range.from, to: range.to, today: TODAY });
  assert.deepEqual(items.map(i => `${i.date} ${i.kind} ${i.title || i.taxKey || ''}`), [
    '2026-11-20 bill Gas',
    '2026-11-28 task Pulire grondaie',
    '2026-12-01 maintenance Caldaia',
    '2026-12-02 pet Antiparassitario',
    '2026-12-03 bill Luce',
    '2026-12-04 health Cardiologo',
    '2026-12-05 installment Retta',
    '2026-12-06 document ',
  ]);
  assert.ok(!items.some(i => ['pagata', 'vecchia', 'fatta', 'k2', 'r0'].some(id => i.id.endsWith(id))), 'niente di pagato, fatto o in ritardo da più di 60 giorni');
  const gas = items.find(i => i.id === 'bill-gas');
  assert.equal(gas.late, true);
  assert.equal(gas.tab, 'bills');
  assert.deepEqual(items.find(i => i.kind === 'health'), { id: 'health-v', kind: 'health', date: '2026-12-04', time: '09:30', title: 'Cardiologo', detail: 'Nonna', cents: null, place: 'Ospedale', healthKind: 'visit', late: false, tab: 'health' });
  const { days, late } = agendaByDay(items, range);
  assert.deepEqual(late.map(i => i.id), ['bill-gas', 'task-k']);
  assert.equal(days.get('2026-12-03')[0].cents, 8450);
  assert.equal(agendaTotal(items, range), 8450 + 35000, 'bollette e rate della settimana, non quelle in ritardo');
  const onlyBills = agendaByDay(items, range, ['bill']);
  assert.deepEqual([...onlyBills.days.values()].flat().map(i => i.id), ['bill-luce']);
  assert.equal(agendaTotal(items, range, ['health']), 0);
});

test('mese: cure ripetute, scadenze fiscali, contratti e voci stimate; mesi passati senza ritardi', () => {
  const range = agendaRange(TODAY, 'month');
  const items = agendaItems(sources(), { from: range.from, to: range.to, today: TODAY });
  assert.deepEqual(items.filter(i => i.kind === 'pet').map(i => i.date), ['2026-12-02', '2026-12-16', '2026-12-30'], 'ogni 14 giorni');
  assert.deepEqual(items.filter(i => i.kind === 'tax').map(i => `${i.taxKey}@${i.date}`), ['imu_balance@2026-12-16']);
  assert.ok(items.some(i => i.kind === 'contract' && i.date === '2026-12-15'));
  assert.equal(items.find(i => i.id === 'bill-stima').estimate, true);
  const past = agendaRange('2026-10-10', 'month');
  const old = agendaItems(sources(), { from: past.from, to: past.to, today: TODAY });
  assert.ok(!old.some(i => i.date > past.to), 'un mese passato non mostra le voci di dopo');
  assert.deepEqual(agendaItems(sources(), { from: 'x', to: 'y', today: TODAY }), []);
});

test('foglio della settimana: terapie con gli orari di ogni giorno, voci per giorno e da recuperare', () => {
  const range = agendaRange(TODAY, 'week');
  const items = agendaItems(sources(), { from: range.from, to: range.to, today: TODAY });
  const therapies = [
    { id: 't1', person_id: 'nonna', name: 'Cardioaspirina', dose: '1 compressa', times: ['08:00:00'], every_days: 1, start_on: '2026-11-01', end_on: null },
    { id: 't2', person_id: 'nonna', name: 'Antibiotico', dose: '', times: ['08:00', '20:00'], every_days: 1, start_on: '2026-11-29', end_on: '2026-12-03' },
    { id: 't3', person_id: 'nonna', name: 'Finita', times: ['08:00'], every_days: 1, start_on: '2026-10-01', end_on: '2026-11-01' },
  ];
  const sheet = weeklySheet(items, { therapies, people: [{ id: 'nonna', name: 'Nonna' }] }, range.from);
  assert.equal(sheet.days.length, 7);
  assert.deepEqual(sheet.therapies.map(t => t.name), ['Antibiotico', 'Cardioaspirina'], 'la terapia finita non c\'è');
  assert.deepEqual(sheet.therapies[0].times, [['08:00', '20:00'], ['08:00', '20:00'], ['08:00', '20:00'], ['08:00', '20:00'], [], [], []]);
  assert.equal(sheet.therapies[1].person, 'Nonna');
  assert.deepEqual(sheet.days[3].items.map(i => i.id), ['bill-luce']);
  assert.deepEqual(sheet.late.map(i => i.id), ['bill-gas', 'task-k']);
  assert.deepEqual(weeklySheet(items, {}, range.from, ['health']).days.flatMap(d => d.items).map(i => i.id), ['health-v'], 'solo i tipi scelti');
  assert.throws(() => weeklySheet(items, {}, 'lunedì'), TypeError);
});

test('ogni tipo ha la sua sezione, i testi in 6 lingue e l\'Agenda è nel menu', () => {
  const page = readFileSync(new URL('../app/MainApp.jsx', import.meta.url), 'utf8');
  for (const kind of AGENDA_KINDS) {
    assert.match(page, new RegExp(`id:'${AGENDA_TABS[kind]}'`), kind);
    for (const lang of ['it', 'en', 'es', 'fr', 'de', 'pt']) assert.ok(TRANSLATIONS[lang][`agenda.kind.${kind}`], `${lang} ${kind}`);
  }
  assert.ok(MENU_TOP.includes('agenda'));
  assert.match(page, /tab==='agenda'&&<Agenda /);
});
