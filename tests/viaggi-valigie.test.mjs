// Viaggi e valigie (26 dicembre 2026; migrate_v100): liste, documenti, avvisi, controlli, Agenda e Home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRIP_KITS, TRIP_LIMITS, itemsToCopy, newItems, normalizeBooking, normalizeTrip, packing, parseItems, parsePeople, pendingTrips, tripDocuments, tripEvents, tripGroups, tripState } from '../lib/trips.mjs';
import { tripAlertCopy } from '../lib/trip-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const TODAY = '2027-06-30', tr = (key, params) => translate('it', key, params);
const sea = { id: 't', title: 'Mare', place: 'Rimini', starts_on: '2027-07-03', ends_on: '2027-07-10', people: ['Anna', 'Giulia'], remind: true };
const train = { id: 'b', trip_id: 't', kind: 'train', title: 'Treno per Rimini', on_date: '2027-07-03', at_time: '08:15:00', place: 'Bologna' };

test('prossimi, in corso e passati', () => {
  assert.deepEqual(['2027-07-02', '2027-07-03', '2027-07-10', '2027-07-11'].map(d => tripState(sea, d)), ['next', 'now', 'now', 'past']);
  const old = { ...sea, id: 'o', starts_on: '2026-08-01', ends_on: '2026-08-05' }, older = { ...old, id: 'oo', starts_on: '2025-08-01', ends_on: '2025-08-05' }, later = { ...sea, id: 'l', starts_on: '2027-08-01', ends_on: '2027-08-01' };
  const g = tripGroups([later, older, sea, old], TODAY); assert.deepEqual([g.coming.map(t => t.id), g.past.map(t => t.id)], [['t', 'l'], ['o', 'oo']]);
});

test('più cose insieme, con la quantità e senza doppioni', () => {
  assert.deepEqual(parseItems('3 magliette, costume; 2x calze\n crema solare ,, '), [{ title: 'Magliette', qty: 3 }, { title: 'Costume', qty: 1 }, { title: 'Calze', qty: 2 }, { title: 'Crema solare', qty: 1 }]);
  assert.deepEqual(parseItems('0 libri, 7up, 100 fogli'), [{ title: '0 libri', qty: 1 }, { title: '7up', qty: 1 }, { title: '100 fogli', qty: 1 }], 'zero, attaccato o di tre cifre: è parte del nome');
  const existing = [{ who: '', title: 'Documenti', position: 4 }];
  assert.deepEqual(newItems(parseItems('documenti, Libro, libro'), existing, ''), [{ who: '', title: 'Libro', qty: 1, packed: false, position: 5 }]);
  assert.equal(newItems([{ title: 'Documenti' }], existing, 'Anna').length, 1, 'per un\'altra persona è un\'altra cosa');
  assert.equal(newItems([{ title: 'Una' }, { title: 'Due' }], Array.from({ length: TRIP_LIMITS.items - 1 }, (_, n) => ({ title: `x${n}`, position: n })), '').length, 1, 'fino al limite');
});

test('valigia per persona, e la lista di un altro viaggio', () => {
  const items = [{ id: 1, who: 'Giulia', title: 'Costume', packed: true, position: 1 }, { id: 2, who: '', title: 'Documenti', packed: false, position: 0 }, { id: 3, who: 'Zio', title: 'Cappello', packed: false, position: 2 }, { id: 4, who: 'Anna', title: 'Libro', packed: false, position: 3 }];
  const bag = packing(items, ['Anna', 'Giulia', 'Bruno']);
  assert.deepEqual(bag.groups.map(g => [g.who, g.packed, g.items.length]), [['', 0, 1], ['Anna', 0, 1], ['Giulia', 1, 1], ['Zio', 0, 1]], 'tutti, poi chi parte, poi gli altri'); assert.deepEqual([bag.packed, bag.total], [1, 4]);
  assert.deepEqual(itemsToCopy(items, ['Anna']).map(i => i.title), ['Documenti', 'Libro'], 'chi non parte resta fuori'); assert.equal(itemsToCopy(items, []).length, 4);
  assert.ok(newItems(itemsToCopy(items, ['Giulia']), []).every(i => i.packed === false), 'da rimettere in valigia');
});

test('liste pronte: brevi, senza doppioni, in tutte le lingue', () => {
  for (const lang of Object.keys(TRANSLATIONS)) for (const kit of TRIP_KITS) {
    const items = parseItems(translate(lang, `trips.kit.${kit}.items`));
    assert.ok(items.length >= 8 && items.length <= 14 && items.every(i => i.qty === 1 && i.title.length <= TRIP_LIMITS.item), lang + kit); assert.equal(newItems(items, [], '').length, items.length, lang + kit);
  }
});

test('documenti di chi parte che scadono prima del ritorno', () => {
  const doc = (id, kind, holder, expires_on) => ({ id, kind, holder, expires_on });
  const docs = [doc(1, 'identity_card', 'Anna Rossi', '2027-07-09'), doc(2, 'passport', 'Giulia', '2027-10-01'), doc(3, 'passport', 'Bruno', '2027-07-01'), doc(4, 'identity_card', 'Giulia', '2027-10-01'), doc(5, 'sport_certificate', 'Anna', '2027-07-05'), doc(6, 'passport', 'anna', '2028-03-01'), doc(7, 'passport', 'Annalisa', '2027-07-01')];
  assert.deepEqual(tripDocuments(docs, sea).map(d => [d.id, d.when]), [[1, 'before'], [2, 'margin']]);
  assert.deepEqual(tripDocuments(docs, { ...sea, people: [] }).map(d => d.id), [3, 7, 1, 2], 'senza nomi: tutti');
});

test('avvisi: tre giorni e un giorno prima', () => {
  const on = (trip, today) => pendingTrips([trip], today).map(p => [p.event_date, p.days]);
  assert.deepEqual(['2027-06-29', TODAY, '2027-07-01', '2027-07-02', '2027-07-03', '2027-07-04'].map(d => on(sea, d)), [[], [[TODAY, 3]], [[TODAY, 2]], [['2027-07-03', 1]], [['2027-07-03', 0]], []]);
  assert.deepEqual(on({ ...sea, remind: false }, TODAY), []);
  assert.deepEqual(tripAlertCopy({ title: 'Mare', starts_on: '2027-07-03', days: 1, left: 1, total: 5, first: { title: 'Treno', time: '08:15' } }), { title: 'Si parte domani: Mare', body: '08:15 Treno · Una cosa ancora da mettere in valigia' });
  assert.equal(tripAlertCopy({ title: 'Mare', starts_on: '2027-07-03', days: 1, left: 0, total: 5 }).body, 'La valigia è pronta'); assert.match(tripAlertCopy({ title: 'Mare', starts_on: '2027-07-03', days: 3 }).body, /Prepara la lista/);
  for (const lang of Object.keys(TRANSLATIONS)) for (const days of [0, 1, 3]) for (const left of [0, 1, 7]) { const c = tripAlertCopy({ title: 'X', starts_on: TODAY, days, left, total: 9 }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|\{/.test(c.title + c.body), lang); }
  assert.throws(() => tripAlertCopy({ title: '', days: 1 }), TypeError);
});

test('controlli prima di salvare', () => {
  const trip = form => normalizeTrip({ title: 'Mare', starts_on: '2027-07-03', ends_on: '2027-07-10', ...form });
  assert.deepEqual(trip({ people: 'Anna, giulia ,Anna,, ' }).value, { title: 'Mare', place: '', starts_on: '2027-07-03', ends_on: '2027-07-10', people: ['Anna', 'giulia'], remind: true, notes: '' });
  assert.deepEqual([trip({ title: 'M' }).error, trip({ starts_on: '' }).error, trip({ ends_on: '2027-07-01' }).error, trip({ ends_on: '2028-07-20' }).error, trip({ people: Array.from({ length: 13 }, (_, n) => 'p' + n).join() }).error], ['trips.error.title', 'trips.error.dates', 'trips.error.order', 'trips.error.order', 'trips.error.people']);
  assert.equal(trip({ ends_on: '' }).value.ends_on, '2027-07-03', 'un giorno solo'); assert.deepEqual(parsePeople(null), []);
  const booking = form => normalizeBooking({ kind: 'train', title: 'Treno', on_date: '2027-07-03', ...form });
  assert.equal(booking({ at_time: '08:15' }).value.at_time, '08:15'); assert.equal(booking({ kind: 'razzo' }).value.kind, 'other');
  assert.deepEqual([booking({ at_time: '25:00' }).error, booking({ title: 'T' }).error, booking({ until_on: '2027-07-01' }).error], ['trips.error.dates', 'trips.error.bookingTitle', 'trips.error.order']);
});

test('Agenda, Home, avviso della sera e calendario', () => {
  const hotel = { ...train, id: 'h', kind: 'hotel', title: 'Pensione', at_time: null, place: '' }, dinner = { ...hotel, id: 'd', kind: 'activity', title: 'Acquario', on_date: '2027-07-05' }, sources = { trips: [sea], tripBookings: [train, hotel, dinner, { ...train, id: 'x', trip_id: 'altro' }] };
  assert.deepEqual(tripEvents(sources.trips, sources.tripBookings, TODAY, '2027-07-31').map(e => [e.sub, e.date, e.time]), [['booking', '2027-07-03', null], ['start', '2027-07-03', null], ['booking', '2027-07-03', '08:15'], ['booking', '2027-07-05', null], ['end', '2027-07-10', null]]);
  const items = agendaItems(sources, { from: TODAY, to: '2027-07-31', today: TODAY });
  assert.deepEqual(items.map(i => agendaTitle(i, tr)), ['Treno per Rimini', 'Pensione', 'Partenza: Mare', 'Acquario', 'Ritorno: Mare']); assert.ok(items.every(i => i.tab === 'trips' && !i.late));
  assert.deepEqual(homeToday(sources, TODAY).map(i => [i.group, i.sub]), [['soon', 'start']], 'le prenotazioni solo il giorno prima'); assert.deepEqual(homeToday(sources, '2027-07-02').map(i => i.sub).sort(), ['booking', 'booking', 'start']);
  assert.match(eveningCopy(eveningItems(sources, '2027-07-02')).body, /^08:15 Treno per Rimini \(Bologna\); /);
  assert.match(calendarText([], undefined, 'it', [], [], [{ uid: 'agenda-x', date: items[2].date, key: 'event', params: { agenda: items[2] } }]), /SUMMARY:.*Partenza: Mare/);
  assert.equal(tripEvents([{ ...sea, ends_on: sea.starts_on }], [], TODAY, '2027-07-31').length, 1, 'una gita: niente ritorno');
});

test('collegato a backup, cestino, ricerca, notifiche e lavoro giornaliero', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs']) for (const t of ['home_trips', 'home_trip_bookings', 'home_trip_items']) assert.match(read(path), new RegExp(`'${t}'`), path + t);
  assert.match(read('lib/search.mjs'), /'home_trips'/); assert.match(read('lib/push-preferences.mjs'), /trip:'push_trips'/); assert.match(read('app/HomeExtra.jsx'), /'push_trips'/); assert.match(read('lib/daily-jobs.mjs'), /processTripAlerts\(admin,today/);
});
