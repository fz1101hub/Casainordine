// «Oggi in casa» nella Home (scelta dell'utente del 24 dicembre 2026, giro 12): lib/home-today.mjs, le letture
// condivise con l'Agenda (lib/household-sources.mjs) e la preferenza. Nel browser: scripts/prove-home-oggi.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homeToday, HOME_TODAY_GROUPS } from '../lib/home-today.mjs';
import { loadHousehold } from '../lib/household-sources.mjs';
import { undoChoreDone } from '../lib/chore-actions.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const TODAY = '2026-12-24'; // giovedì
const rule = (id, weekday, kind) => ({ id, kind, label: '', weekdays: [weekday], every_weeks: 1, start_on: null });
const chore = (id, next_on, extra = {}) => ({ id, title: id, every_days: 1, next_on, turn: 0, people: [{ name: 'Anna', user_id: 'anna' }, { name: 'Bruno' }], ...extra });
const food = (id, on) => ({ id, name: id, unit: 'pcs', quantity: 1, expiries: [{ on, qty: 1 }], expiry_remind_days: 7 });

test('oggi, domani e nei prossimi giorni: ogni cosa nel suo gruppo', () => {
  const items = homeToday({
    wasteRules: [rule('oggi', 4, 'paper'), rule('domani', 5, 'glass'), rule('sabato', 6, 'organic')], wasteDays: [],
    chores: [chore('Bagno', '2026-12-22'), chore('Piatti', TODAY), chore('Spesa', '2026-12-25'), chore('Vetri', '2026-12-27')],
    meals: [{ id: 'm1', on_date: TODAY, slot: 'dinner', title: 'Capitone' }, { id: 'm2', on_date: '2026-12-25', slot: 'lunch', title: 'Arrosto' }, { id: 'm3', on_date: '2026-12-26', slot: 'lunch', title: 'Avanzi' }],
    food: [food('Panna', '2026-12-23'), food('Latte', TODAY), food('Yogurt', '2026-12-25'), food('Burro', '2026-12-28')],
    occasions: [{ id: 'o', kind: 'birthday', name: 'Luca', month: 12, day: 28, since_year: 2018 }, { id: 'p', kind: 'birthday', name: 'Lontano', month: 1, day: 20, since_year: null }],
    condos: [{ id: 'c', name: 'Aurora' }], condoMeetings: [{ id: 'a', condo_id: 'c', first_on: '2026-12-29', first_time: '06:00', second_on: '2026-12-30', second_time: '19:00', place: 'Sala' }], condoDecisions: [],
    workers: [{ id: 'w', name: 'Maria', started_on: '2026-10-02', ended_on: null }], workerEntries: [],
  }, TODAY);
  const by = group => items.filter(i => i.group === group).map(i => [i.kind, i.title || i.rules?.[0].id, i.when || '']);
  assert.deepEqual(by('late'), [['chore', 'Bagno', ''], ['food', 'Panna', 'expired'], ['staff', 'Maria', '']]);
  assert.deepEqual(by('today'), [['waste', 'oggi', 'pickup'], ['waste', 'domani', 'tonight'], ['chore', 'Piatti', ''], ['food', 'Latte', 'expires'], ['meal', 'Capitone', '']], 'il ritiro di domani si espone stasera');
  assert.deepEqual(by('tomorrow'), [['chore', 'Spesa', ''], ['food', 'Yogurt', 'expires'], ['meal', 'Arrosto', '']]);
  assert.deepEqual(by('soon'), [['occasion', 'Luca', ''], ['condo', 'Aurora', '']], 'in ordine di data; la prima convocazione no');
  assert.equal(new Set(items.map(i => i.id)).size, items.length);
  assert.equal(items.find(i => i.title === 'Piatti').chore.id, 'Piatti', 'per segnarla fatta');
  assert.deepEqual(homeToday({}, TODAY), [], 'niente da ricordare: niente riquadro');
});

test('letture condivise: una tabella vuota non ferma le altre, le voci dei collaboratori solo se ci sono', async () => {
  const asked = [];
  const readers = { all: async table => { asked.push(table); return table === 'home_workers' ? [{ id: 'w' }] : []; }, children: async (table, _c, column, ids) => { asked.push(`${table}:${column}:${ids}`); return []; } };
  const out = await loadHousehold(readers, { from: TODAY, to: '2026-12-31', today: TODAY });
  assert.ok(asked.includes('home_worker_entries:worker_id:w') && asked.length === 71);
  assert.deepEqual(Object.keys(out).sort(), ['allowanceEntries', 'allowances', 'aways', 'benefits', 'breakPlans', 'carBookings', 'cardUses', 'cards', 'careChecks', 'carePeople', 'careSlots', 'careVisits', 'challengeLog', 'challenges', 'chores', 'claims', 'condoDecisions', 'condoMeetings', 'condos', 'countdowns', 'coupons', 'covers', 'custody', 'custodyCosts', 'custodyDays', 'custodyItems', 'custodyPayments', 'custodyRequests', 'custodySupports', 'events', 'favors', 'fines', 'food', 'freeTime', 'homework', 'lessons', 'letters', 'loans', 'materials', 'meals', 'meetingSettings', 'noteReads', 'notes', 'occasions', 'pacts', 'parties', 'partyItems', 'plansB', 'policies', 'procedures', 'purchases', 'relatives', 'routineLog', 'routines', 'safetyItems', 'safetyPlans', 'sales', 'savingMoves', 'shiftDays', 'shifts', 'skills', 'studentEvents', 'studentRides', 'studentSlots', 'students', 'subscriptions', 'tripBookings', 'trips', 'vehicles', 'wasteDays', 'wasteRules', 'workerEntries', 'workers']);
  for (const file of ['lib/agenda-sources.mjs', 'app/HomeToday.jsx']) assert.match(read(file), /loadHousehold\(/, file);
});

test('«Annulla» di una faccenda: solo se nessuno l\'ha cambiata', async () => {
  const client = rows => ({ from: table => { const b = { update: () => b, delete: () => b, eq: () => b, select: () => b, then: ok => Promise.resolve(table === 'home_chores' ? { data: rows, error: null } : { error: null }).then(ok) }; return b; } });
  const result = { log_id: 'l', turn: 1, next_on: '2026-12-25', previous_turn: 0, previous_next_on: TODAY };
  assert.deepEqual(await undoChoreDone(client([{ id: 'x' }]), 'x', result), { ok: true });
  assert.deepEqual(await undoChoreDone(client([]), 'x', result), { late: true });
});

test('preferenza e testi', () => {
  assert.match(read('app/PersonalizedHome.jsx'), /showToday&&!prefsLoading&&!demo&&<HomeToday/);
  assert.match(read('supabase/migrate_v87_oggi_in_casa.sql'), /show_today boolean not null default true/);
  for (const lang of Object.keys(TRANSLATIONS)) for (const g of HOME_TODAY_GROUPS) assert.ok(TRANSLATIONS[lang]['home.today.group.' + g], `${lang} ${g}`);
  for (const lang of Object.keys(TRANSLATIONS)) assert.ok(TRANSLATIONS[lang]['home.today.doneNamed'].startsWith(TRANSLATIONS[lang]['home.today.done']), lang);
});
