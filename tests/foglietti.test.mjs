import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_ABOUT, NOTE_COLUMNS, NOTE_TABLES, aboutFields, heartsOf, notesOf } from '../lib/board.mjs';
import { noteAlertCopy } from '../lib/note-alerts.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { RESTORE_ORDER, prepareRows } from '../lib/backup-restore.mjs';

const B = '20000000-0000-4000-8000-000000000001';

test('a che cosa si attacca: giorno, bolletta, spesa; niente a metà', () => {
  assert.deepEqual(NOTE_ABOUT, ['day', 'bill', 'shopping', 'lesson', 'chore', 'task', 'trip', 'meal', 'event']);
  assert.deepEqual(aboutFields({ about: 'day', on: '2027-01-14' }), { about: 'day', about_id: null, about_on: '2027-01-14', about_label: '', until_on: '2027-01-14' });
  assert.deepEqual(aboutFields({ about: 'bill', id: B, label: 'Bolletta della luce' }), { about: 'bill', about_id: B, about_on: null, about_label: 'Bolletta della luce' });
  assert.equal(aboutFields({ about: 'bill', id: B, label: 'x'.repeat(300) }).about_label.length, 120);
  assert.deepEqual(aboutFields({ about: 'shopping' }), { about: 'shopping', about_id: null, about_on: null, about_label: '' });
  for (const wrong of [{}, { about: 'day' }, { about: 'day', on: 'domani' }, { about: 'bill' }, { about: 'luna' }]) assert.throws(() => aboutFields(wrong), TypeError);
  for (const column of ['about', 'about_id', 'about_on', 'about_label']) assert.ok(NOTE_COLUMNS.split(',').includes(column));
});

test('i foglietti di una cosa sola, dal più vecchio; i cuori di chi li ha messi', () => {
  const notes = [{ id: 'b', about: 'day', about_on: '2027-01-14', created_at: '2027-01-02' }, { id: 'a', about: 'day', about_on: '2027-01-14', created_at: '2027-01-01' }, { id: 'c', about: 'day', about_on: '2027-01-15', created_at: '2027-01-01' }, { id: 'd', about: 'bill', about_id: B, created_at: '2027-01-01' }, { id: 'e', about: null, created_at: '2027-01-01' }];
  assert.deepEqual(notesOf(notes, { about: 'day', on: '2027-01-14' }).map(n => n.id), ['a', 'b']);
  assert.deepEqual(notesOf(notes, { about: 'bill', id: B }).map(n => n.id), ['d']); assert.deepEqual(notesOf(notes, { about: 'shopping' }), []);
  assert.deepEqual(heartsOf({ id: 'a' }, [{ note_id: 'a', user_id: 'x', heart: true }, { note_id: 'a', user_id: 'y', heart: false }, { note_id: 'b', user_id: 'z', heart: true }]), ['x']);
});

test('avviso: dice a che cosa è attaccato, nella lingua di chi legge', () => {
  assert.equal(noteAlertCopy({ name: 'marco', body: 'Stasera cucino io' }).body, 'Stasera cucino io');
  assert.equal(noteAlertCopy({ name: 'marco', body: 'La pago io', about: 'bill', about_label: 'Bolletta della luce' }).body, 'Bolletta della luce: La pago io');
  assert.equal(noteAlertCopy({ body: 'Quello senza lattosio', about: 'shopping' }, 'en').body, 'Shopping list: Quello senza lattosio');
  assert.match(noteAlertCopy({ body: 'La torta!', about: 'day', about_on: '2027-01-14' }, 'it').body, /^gio 14 gen: La torta!$/);
  assert.match(noteAlertCopy({ body: 'La torta!', about: 'day', about_on: '2027-01-14' }, 'de').body, /^Do\.?, 14\. Jan\.?: La torta!$/);
});

test('Home: il foglietto di oggi resta tutto il giorno anche letto e anche mio; gli altri finché non li leggo, una volta sola', () => {
  const note = (id, author, more) => ({ id, author, body: id, pinned: false, until_on: null, created_at: '2027-01-10T08:00:00Z', about: null, ...more });
  const notes = [note('mio-oggi', 'io', { about: 'day', about_on: '2027-01-11' }), note('letto-oggi', 'lui', { about: 'day', about_on: '2027-01-11' }), note('nuovo-oggi', 'lui', { about: 'day', about_on: '2027-01-11' }), note('nuovo-poi', 'lui', { about: 'day', about_on: '2027-01-14' }), note('mio-poi', 'io', { about: 'day', about_on: '2027-01-14' }), note('bolletta', 'lui', { about: 'bill', about_label: 'Luce' })];
  const items = homeToday({ notes, noteReads: [{ note_id: 'letto-oggi', user_id: 'io' }] }, '2027-01-11', { userId: 'io' }).filter(i => i.kind === 'note');
  assert.deepEqual(items.map(i => i.title).sort(), ['bolletta', 'letto-oggi', 'mio-oggi', 'nuovo-oggi', 'nuovo-poi']);
  assert.equal(items.find(i => i.title === 'bolletta').about_label, 'Luce'); assert.equal(items.find(i => i.title === 'mio-oggi').unread, false);
});

test('ripristino in un altro spazio: il foglietto segue la cosa a cui è attaccato', () => {
  for (const [about, table] of Object.entries(NOTE_TABLES)) { assert.ok(RESTORE_ORDER.includes(table), table); assert.equal(prepareRows('home_notes', [{ id: 'n', about, about_id: 'vecchio', body: 'x' }], { userId: 'u', ids: { [table]: { vecchio: 'nuovo' } } })[0].about_id, 'nuovo'); }
  assert.equal(prepareRows('home_meeting_points', [{ id: 'p', meeting_id: 'm' }], { userId: 'u', ids: { home_meetings: { m: 'nuova' }, home_condo_meetings: { m: 'altra' } } })[0].meeting_id, 'nuova');
});
