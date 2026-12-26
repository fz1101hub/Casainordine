// Chi usa l'auto (26 dicembre 2026; migrate_v106).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carEvents, carNow, conflictsOf, normalizeBooking, overlaps, repeatWeekly, romeNow } from '../lib/car-use.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle, agendaExtra } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { translate } from '../lib/i18n.mjs';

const tr = (key, params) => translate('it', key, params), vehicles = [{ id: 'v', name: 'Panda' }, { id: 'w', name: 'Golf' }];
const b = (id, starts_at, ends_at, extra) => ({ id, vehicle_id: 'v', who: id, purpose: '', starts_at: `${starts_at}:00`, ends_at: `${ends_at}:00`, ...extra });

test('si sovrappongono solo se si toccano davvero, e solo per lo stesso veicolo', () => {
  const one = b('Anna', '2027-02-01T09:00', '2027-02-01T12:00');
  assert.equal(overlaps(one, b('Luca', '2027-02-01T12:00', '2027-02-01T13:00')), false); assert.equal(overlaps(one, b('Luca', '2027-02-01T11:59', '2027-02-01T13:00')), true); assert.equal(overlaps(one, b('Luca', '2027-02-01T10:00', '2027-02-01T11:00', { vehicle_id: 'w' })), false);
  assert.deepEqual(conflictsOf(one, [one, b('Sara', '2027-01-31T20:00', '2027-02-02T08:00'), b('Luca', '2027-02-01T11:00', '2027-02-01T13:00')]).map(x => x.id), ['Sara', 'Luca']);
});

test('adesso: chi la usa, fino a quando, chi viene dopo', () => {
  const list = [b('Anna', '2027-02-01T09:00', '2027-02-01T11:00'), b('Luca', '2027-02-01T11:00', '2027-02-01T12:30'), b('Sara', '2027-02-01T15:00', '2027-02-01T16:00')];
  const now = carNow(list, '2027-02-01T10:00'); assert.deepEqual([now.using.map(x => x.id), now.until, now.next.id], [['Anna'], '2027-02-01T12:30', 'Luca'], 'due di fila senza pause: occupata fino alla fine della seconda');
  const free = carNow(list, '2027-02-01T12:30'); assert.deepEqual([free.using, free.until, free.next.id], [[], null, 'Sara']); assert.deepEqual(carNow(list, '2027-02-01T16:00'), { using: [], until: null, next: null });
  assert.equal(romeNow(new Date('2027-07-01T22:30:00Z')), '2027-07-02T00:30'); assert.equal(romeNow(new Date('2027-01-31T23:05:00Z')), '2027-02-01T00:05');
});

test('controlli prima di salvare', () => {
  const check = form => normalizeBooking({ vehicle_id: 'v', who: ' Anna ', on: '2027-02-01', from: '09:00', to: '11:30', ...form }, { vehicles });
  assert.deepEqual(check().value, { vehicle_id: 'v', who: 'Anna', purpose: '', starts_at: '2027-02-01T09:00', ends_at: '2027-02-01T11:30' });
  assert.equal(check({ from: '20:00', to: '01:00' }).value.ends_at, '2027-02-02T01:00', 'una cena finisce il giorno dopo'); assert.equal(check({ until: '2027-02-03' }).value.ends_at, '2027-02-03T11:30');
  assert.deepEqual([check({ vehicle_id: 'x' }), check({ who: '' }), check({ on: '2027-02-30' }), check({ from: '25:00' }), check({ to: '' }), check({ until: '2027-01-31' }), check({ until: '2027-02-01', to: '08:00' }), check({ until: '2027-05-01' })].map(r => r.error?.replace('caruse.error.', '')), ['vehicle', 'who', 'date', 'time', 'time', 'order', 'order', 'long']);
});

test('ogni settimana alla stessa ora, anche con il cambio dell\'ora', () => {
  const list = repeatWeekly({ who: 'Anna', starts_at: '2027-03-22T22:00', ends_at: '2027-03-23T01:00' }, 3);
  assert.deepEqual(list.map(x => [x.starts_at, x.ends_at]), [['2027-03-22T22:00', '2027-03-23T01:00'], ['2027-03-29T22:00', '2027-03-30T01:00'], ['2027-04-05T22:00', '2027-04-06T01:00']]); assert.deepEqual([repeatWeekly(list[0], 0).length, repeatWeekly(list[0], 999).length], [1, 26]);
});

test('Agenda, Home e avviso della sera', () => {
  const carBookings = [b('Anna', '2027-02-02T09:00', '2027-02-02T11:00', { purpose: 'dentista' }), b('Luca', '2027-01-30T18:00', '2027-02-02T00:00'), b('Sara', '2027-02-01T09:00', '2027-02-01T10:00', { vehicle_id: 'eliminato' })];
  assert.deepEqual(carEvents(carBookings, vehicles, '2027-02-01', '2027-02-28').map(e => [e.date, e.who, e.time, e.until]), [['2027-02-02', 'Anna', '09:00', '11:00'], ['2027-02-01', 'Luca', null, null]], 'a mezzanotte in punto il giorno dopo non conta');
  const items = agendaItems({ carBookings, vehicles }, { from: '2027-02-01', to: '2027-02-28', today: '2027-02-01' });
  assert.deepEqual(items.map(i => [agendaTitle(i, tr), agendaExtra(i, tr), i.time, i.tab]), [['Panda: Luca', '', null, 'vehicles'], ['Panda: Anna, fino alle 11:00', 'dentista', '09:00', 'vehicles']]);
  assert.deepEqual(homeToday({ carBookings, vehicles }, '2027-02-01').map(i => i.group), ['today', 'tomorrow']); assert.match(eveningCopy(eveningItems({ carBookings, vehicles }, '2027-02-01')).body, /09:00 Panda: Anna, fino alle 11:00/);
});

test('collegato a backup, cestino e calendario', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs', 'app/api/calendar/[token]/route.js']) assert.match(read(path), /'home_vehicle_bookings'/, path);
});
