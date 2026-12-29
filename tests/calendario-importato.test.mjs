// Importare un calendario (scelta dell'utente del 29 dicembre 2026, giro 24): lib/ics.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alreadyHere, icsItems, readIcs, schoolKind } from '../lib/ics.mjs';
import { eventTimes, normalizeEvent } from '../lib/family-events.mjs';

// Domenica 10 gennaio 2027.
const today = '2027-01-10', cal = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Famiglia\\, tutti', ...events.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n'), get = (...events) => icsItems(readIcs(cal(...events)), { today }), brief = i => [i.title, i.on_date, i.until_on, i.at_time, i.ends_time, i.repeats, i.repeat_until];

test('una riga spezzata, i caratteri protetti, il nome del calendario; un file che non è un calendario', () => {
  const file = readIcs(cal(['UID:1@g', 'DTSTART;VALUE=DATE:20270120', 'SUMMARY:Saggio di\\, fine', '  anno', 'DESCRIPTION:<p>Portare&nbsp;le scarpe</p>\\nIngresso libero', 'LOCATION:Teatro\\; via Roma 1'])); assert.equal(file.name, 'Famiglia, tutti'); const [i] = icsItems(file, { today }).items; assert.deepEqual([i.title, i.notes, i.place, i.source_uid], ['Saggio di, fine anno', 'Portare le scarpe\nIngresso libero', 'Teatro; via Roma 1', '1@g']); assert.equal(readIcs('ciao'), null); assert.equal(readIcs(''), null);
});
test('orari: UTC, un altro fuso, quello di Outlook, senza fuso; ora legale', () => {
  const at = start => get(['UID:x', start, 'SUMMARY:Volo']).items.map(i => [i.on_date, i.at_time])[0]; assert.deepEqual(at('DTSTART:20270115T170000Z'), ['2027-01-15', '18:00']); assert.deepEqual(at('DTSTART:20270715T170000Z'), ['2027-07-15', '19:00'], 'd\'estate due ore'); assert.deepEqual(at('DTSTART;TZID=America/New_York:20270115T200000'), ['2027-01-16', '02:00']); assert.deepEqual(at('DTSTART;TZID="Romance Standard Time":20270115T200000'), ['2027-01-15', '20:00']); assert.deepEqual(at('DTSTART;TZID=Europe/London:20270115T200000'), ['2027-01-15', '21:00']); assert.deepEqual(at('DTSTART:20270115T200000'), ['2027-01-15', '20:00']); assert.deepEqual(at('DTSTART;TZID=Luna/Cratere:20270115T200000'), ['2027-01-15', '20:00']);
});
test('la durata: tutto il giorno, più giorni, una sera che finisce dopo mezzanotte, DURATION', () => {
  assert.deepEqual(get(['UID:a', 'DTSTART;VALUE=DATE:20270120', 'DTEND;VALUE=DATE:20270121', 'SUMMARY:Un giorno'], ['UID:b', 'DTSTART;VALUE=DATE:20270122', 'DTEND;VALUE=DATE:20270125', 'SUMMARY:Tre giorni'], ['UID:c', 'DTSTART:20270126T210000', 'DTEND:20270127T010000', 'SUMMARY:Festa'], ['UID:d', 'DTSTART:20270128T090000', 'DURATION:PT1H30M', 'SUMMARY:Visita']).items.map(brief), [
    ['Un giorno', '2027-01-20', '', '', '', 'none', ''], ['Tre giorni', '2027-01-22', '2027-01-24', '', '', 'none', ''], ['Festa', '2027-01-26', '2027-01-27', '21:00', '01:00', 'none', ''], ['Visita', '2027-01-28', '', '09:00', '10:30', 'none', '']]);
});
test('ripetizioni: ogni settimana, più giorni, ogni due, il mese, l\'anno; le altre diventano date', () => {
  assert.deepEqual(get(['UID:a', 'DTSTART:20250908T170000', 'DTEND:20250908T180000', 'RRULE:FREQ=WEEKLY;UNTIL=20270531T215959Z;BYDAY=MO,TH', 'SUMMARY:Nuoto']).items.map(brief), [['Nuoto', '2027-01-11', '', '17:00', '18:00', 'week', '2027-05-31'], ['Nuoto', '2027-01-14', '', '17:00', '18:00', 'week', '2027-05-27']], 'una voce per giorno, dalla prossima volta');
  assert.deepEqual(get(['UID:b', 'DTSTART;VALUE=DATE:20150312', 'RRULE:FREQ=YEARLY', 'SUMMARY:Compleanno di Luca']).items.map(brief), [['Compleanno di Luca', '2015-03-12', '', '', '', 'year', '']]); assert.deepEqual(get(['UID:c', 'DTSTART:20270112T200000', 'RRULE:FREQ=WEEKLY;INTERVAL=2', 'SUMMARY:Coro']).items.map(i => [i.repeats, i.repeat_until]), [['biweek', '']]); assert.deepEqual(get(['UID:d', 'DTSTART:20270115T200000', 'RRULE:FREQ=MONTHLY;COUNT=3', 'SUMMARY:Libri']).items.map(i => [i.repeats, i.repeat_until]), [['month', '2027-03-15']]);
  const first = get(['UID:e', 'DTSTART:20270105T200000', 'RRULE:FREQ=MONTHLY;BYDAY=1TU', 'SUMMARY:Riunione']).items; assert.equal(first.length, 12); assert.deepEqual(first.slice(0, 2).map(i => [i.on_date, i.repeats, i.source_uid]), [['2027-02-02', 'none', 'e#2027-02-02'], ['2027-03-02', 'none', 'e#2027-03-02']], 'il primo martedì del mese'); assert.deepEqual(get(['UID:f', 'DTSTART;VALUE=DATE:20270108', 'RRULE:FREQ=DAILY;COUNT=5', 'SUMMARY:Cura']).items.map(i => i.on_date), ['2027-01-10', '2027-01-11', '2027-01-12']);
});
test('una data tolta divide la serie, una spostata va al suo giorno; annullati e passati no', () => {
  const { items, past } = get(['UID:a', 'DTSTART:20270111T170000', 'RRULE:FREQ=WEEKLY', 'EXDATE:20270125T170000', 'SUMMARY:Danza'], ['UID:a', 'RECURRENCE-ID:20270208T170000', 'DTSTART:20270209T180000', 'SUMMARY:Danza spostata'], ['UID:b', 'DTSTART:20270120T100000', 'STATUS:CANCELLED', 'SUMMARY:Annullato'], ['UID:c', 'DTSTART:20260101T100000', 'SUMMARY:Passato']);
  assert.deepEqual(items.map(i => [i.title, i.on_date, i.repeats, i.repeat_until]), [['Danza', '2027-01-11', 'week', '2027-01-18'], ['Danza', '2027-02-01', 'week', '2027-02-01'], ['Danza spostata', '2027-02-09', 'none', ''], ['Danza', '2027-02-15', 'week', '']]); assert.equal(past, 1); assert.equal(new Set(items.map(i => i.source_uid)).size, 4);
  for (const i of items) { const { value, error } = normalizeEvent({ ...i, remind_days: '' }); assert.equal(error, undefined, i.title); assert.ok(eventTimes(value, today, '2027-12-31').length >= 1); }
});
test('già portato, oppure scritto a mano; per la scuola si indovina che cos\'è; gli avvisi dentro un evento non confondono', () => {
  const [i] = get(['UID:z@g', 'DTSTART:20270120T100000', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'DESCRIPTION:Promemoria', 'END:VALARM', 'SUMMARY:Dentista, Luca']).items; assert.equal(i.notes, ''); assert.ok(alreadyHere(i, [{ source_uid: 'z@g', title: 'altro', on_date: '2020-01-01' }])); assert.ok(alreadyHere(i, [{ title: 'dentista luca', on_date: '2027-01-20', at_time: '10:00:00' }])); assert.ok(!alreadyHere(i, [{ title: 'dentista luca', on_date: '2027-01-21', at_time: '10:00:00' }]));
  assert.deepEqual(['Chiusura per carnevale', 'Verifica di storia', 'Gita a Ravenna', 'Colloqui generali', 'Festa di fine anno', 'Vacances de Pâques', 'Klassenarbeit Mathe'].map(schoolKind), ['closed', 'test', 'trip', 'meeting', 'other', 'closed', 'test']);
});
