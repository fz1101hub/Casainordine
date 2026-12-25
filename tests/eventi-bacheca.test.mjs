import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENT_LIMITS, EVENT_REPEATS, eventLists, eventTimes, familyEvents, nextTime, normalizeEvent, pendingEvents, personList } from '../lib/family-events.mjs';
import { NOTE_LIMITS, normalizeNote, noteStart, readersOf, sortNotes, unreadNotes } from '../lib/board.mjs';
import { eventAlertCopy } from '../lib/event-alerts.mjs';
import { noteAlertCopy, runNoteAlerts } from '../lib/note-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { prepareRows } from '../lib/backup-restore.mjs';
import { agendaExtra } from '../lib/agenda-text.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8'), it = (k, p) => translate('it', k, p);
const TODAY = '2027-01-11';
const event = (id, title, on_date, more = {}) => ({ id, title, on_date, until_on: null, at_time: null, ends_time: null, place: '', people: [], repeats: 'none', repeat_until: null, remind_days: 1, ...more });
const starts = (e, from, to) => eventTimes(e, from, to).map(t => t.start);

test('ripetizioni: settimana, due settimane, mese (31 e ultimo giorno), anno (29 febbraio)', () => {
  assert.deepEqual(starts(event('a', 'Coro', '2026-12-28', { repeats: 'week' }), TODAY, '2027-01-31'), ['2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual(starts(event('a', 'Coro', '2026-12-28', { repeats: 'biweek' }), TODAY, '2027-02-10'), ['2027-01-11', '2027-01-25', '2027-02-08']);
  assert.deepEqual(starts(event('a', 'Affitto', '2026-12-31', { repeats: 'month' }), '2026-12-01', '2027-04-30'), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(starts(event('a', 'Festa', '2024-02-29', { repeats: 'year' }), '2027-01-01', '2028-12-31'), ['2027-02-28', '2028-02-29']);
  assert.deepEqual(starts(event('a', 'Coro', '2026-12-28', { repeats: 'week', repeat_until: '2027-01-12' }), TODAY, '2027-03-01'), ['2027-01-11']);
  assert.deepEqual(starts(event('a', 'Coro', '2027-02-01', { repeats: 'week' }), TODAY, '2027-01-31'), []);
  // Anche partendo da molto lontano, sempre nel giorno giusto e senza saltarne.
  for (const repeats of EVENT_REPEATS.slice(1)) {
    const e = event('a', 'X', '2019-08-31', { repeats }), all = starts(e, '2019-08-31', '2027-12-31');
    for (const from of ['2020-02-29', '2023-03-01', '2026-08-31', '2027-01-30']) assert.deepEqual(starts(e, from, '2027-12-31'), all.filter(d => d >= from), `${repeats} da ${from}`);
  }
});

test('un viaggio di più giorni: in ogni giorno, con partenza e ritorno', () => {
  const trip = event('v', 'Montagna', '2027-01-09', { until_on: '2027-01-12', at_time: '18:00:00', ends_time: '12:00:00' });
  assert.deepEqual(familyEvents([trip], '2027-01-01', '2027-01-31').map(e => [e.date, e.time, `${e.part.n}/${e.part.of}`]), [['2027-01-09', '18:00', '1/4'], ['2027-01-10', '', '2/4'], ['2027-01-11', '', '3/4'], ['2027-01-12', '12:00', '4/4']]);
  assert.deepEqual(familyEvents([trip], TODAY, TODAY).map(e => e.part.n), [3], 'già iniziato: conta dal primo giorno');
  assert.equal(nextTime(trip, TODAY).start, '2027-01-09'); assert.equal(nextTime(trip, '2027-01-13'), null);
});

test('Agenda e «Oggi in casa»: eventi, viaggio una volta sola, messaggi non letti', () => {
  const events = [event('v', 'Montagna', '2027-01-09', { until_on: '2027-01-14' }), event('c', 'Coro', '2027-01-04', { repeats: 'week', at_time: '20:30:00', people: ['Anna', 'Bruno'] }), event('n', 'Nozze', '2027-02-20')];
  const items = agendaItems({ events }, { from: TODAY, to: '2027-01-17', today: TODAY });
  assert.deepEqual(items.map(i => [i.date, i.title]), [[TODAY, 'Coro'], [TODAY, 'Montagna'], ['2027-01-12', 'Montagna'], ['2027-01-13', 'Montagna'], ['2027-01-14', 'Montagna']]);
  assert.equal(items[0].tab, 'board'); assert.equal(agendaExtra(items[0], it), 'Anna, Bruno'); assert.equal(agendaExtra(items[1], it), 'giorno 3 di 6');
  const notes = [{ id: 'x', author: 'b', body: 'Domani arriva il tecnico', created_at: '2027-01-10T10:00:00Z' }, { id: 'y', author: 'a', body: 'mio', created_at: '2027-01-10T10:00:00Z' }, { id: 'z', author: 'b', body: 'scaduto', until_on: '2027-01-10', created_at: '2027-01-09T10:00:00Z' }, { id: 'w', author: 'b', body: 'letto', created_at: '2027-01-10T10:00:00Z' }];
  const home = homeToday({ events, notes, noteReads: [{ note_id: 'w', user_id: 'a' }] }, TODAY, { userId: 'a' });
  assert.deepEqual(home.map(i => [i.kind, i.group, i.title]), [['note', 'today', 'Domani arriva il tecnico'], ['event', 'today', 'Coro'], ['event', 'today', 'Montagna']]);
  assert.equal(homeToday({ notes }, TODAY).length, 0, 'senza sapere chi legge, niente messaggi');
});

test('avvisi: giorni di anticipo, il giorno prima, ogni ripetizione, mai due volte', () => {
  const on = (e, today) => pendingEvents([e], today).map(p => [p.event_date, p.date, p.days]);
  const once = event('c', 'Cena', '2027-01-14', { remind_days: 3 });
  assert.deepEqual([on(once, '2027-01-10'), on(once, TODAY), on(once, '2027-01-12'), on(once, '2027-01-13'), on(once, '2027-01-14'), on(once, '2027-01-15')],
    [[], [['2027-01-14', '2027-01-14', 3]], [['2027-01-14', '2027-01-14', 2]], [['2027-01-13', '2027-01-14', 1]], [['2027-01-13', '2027-01-14', 0]], []]);
  assert.deepEqual(on({ ...once, on_date: '2027-01-20', remind_days: 9 }, TODAY), [['2027-01-20', '2027-01-20', 9]], 'spostato: un avviso nuovo per la data nuova');
  const weekly = event('w', 'Coro', '2026-12-28', { repeats: 'week' });
  assert.deepEqual(on(weekly, '2027-01-17'), [['2027-01-18', '2027-01-18', 1]]);
  assert.deepEqual(on(event('x', 'X', '2027-01-20', { remind_days: null }), '2027-01-20'), []);
  assert.deepEqual(eventAlertCopy({ title: 'Cena', date: '2027-01-14', days: 1, at_time: '20:00:00', place: 'Via Po 3', people: ['Anna', 'Nonna'] }), { title: 'Domani: Cena', body: 'ore 20:00 · Via Po 3 · Con Anna, Nonna' });
  for (const lang of Object.keys(TRANSLATIONS)) for (const days of [0, 1, 5]) { const c = eventAlertCopy({ title: 'X', date: TODAY, days }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|\{/.test(c.title + c.body), lang); }
  assert.throws(() => eventAlertCopy({ title: '', days: 1 }), TypeError);
});

test('controlli degli eventi', () => {
  const ok = { title: 'Cena', on_date: '2027-01-14', repeats: 'none' };
  assert.equal(normalizeEvent({ ...ok, title: 'C' }).error, 'board.error.title');
  assert.equal(normalizeEvent({ ...ok, on_date: '2027-02-30' }).error, 'board.error.date');
  assert.equal(normalizeEvent({ ...ok, until_on: '2027-01-13' }).error, 'board.error.until');
  assert.equal(normalizeEvent({ ...ok, until_on: '2027-04-13' }).error, 'board.error.until');
  assert.equal(normalizeEvent({ ...ok, at_time: '20:00', ends_time: '19:00' }).error, 'board.error.times');
  assert.equal(normalizeEvent({ ...ok, ends_time: '19:00' }).error, 'board.error.times');
  assert.equal(normalizeEvent({ ...ok, until_on: '2027-01-15', at_time: '20:00', ends_time: '09:00' }).value.ends_time, '09:00', 'il giorno dopo');
  assert.equal(normalizeEvent({ ...ok, repeats: 'week', repeat_until: '2027-01-01' }).error, 'board.error.repeatUntil');
  const weekly = normalizeEvent({ ...ok, repeats: 'week', until_on: '2027-01-20' }).value;
  assert.equal(weekly.until_on, null, 'chi si ripete dura un giorno');
  assert.deepEqual(normalizeEvent({ ...ok, people: ['Anna'], others: 'nonna, anna ; Zio Ugo,' }).value.people, ['Anna', 'nonna', 'Zio Ugo']);
  assert.equal(normalizeEvent({ ...ok, others: Array.from({ length: 13 }, (_, n) => 'P' + n).join() }).error, 'board.error.people');
  assert.deepEqual(personList(null), []);
  const lists = eventLists([event('a', 'Ieri', '2027-01-10'), event('b', 'Dopo', '2027-01-20'), event('c', 'Prima', '2027-01-12')], TODAY);
  assert.deepEqual([lists.next.map(r => r.event.id), lists.past.map(e => e.id)], [['c', 'b'], ['a']]);
});

test('bacheca: ordine, chi ha letto, non letti, controlli', () => {
  const notes = [{ id: 'a', author: 'x', created_at: '2027-01-01' }, { id: 'b', author: 'x', created_at: '2027-01-05' }, { id: 'c', author: 'x', pinned: true, created_at: '2026-12-20' }];
  assert.deepEqual(sortNotes(notes).map(n => n.id), ['c', 'b', 'a']);
  assert.deepEqual(readersOf(notes[0], [{ note_id: 'a', user_id: 'y' }, { note_id: 'a', user_id: 'x' }, { note_id: 'b', user_id: 'z' }]), ['y'], 'chi scrive non conta');
  assert.deepEqual(unreadNotes([{ id: 'v', author: 'x', body: 'v', created_at: '2026-11-01' }], [], 'y', TODAY), [], 'dopo 30 giorni non torna in Home');
  assert.equal(normalizeNote({ body: ' \n ' }, { today: TODAY }).error, 'board.error.empty');
  assert.equal(normalizeNote({ body: 'x'.repeat(NOTE_LIMITS.body + 1) }, { today: TODAY }).error, 'board.error.long');
  assert.equal(normalizeNote({ body: 'x', until_on: '2027-01-10' }, { today: TODAY }).error, 'board.error.noteUntil');
  assert.equal(normalizeNote({ body: 'riga\r\n\r\n\r\n\r\ndue\u202e' }, { today: TODAY }).value.body, 'riga\n\ndue');
  assert.equal(noteStart('x'.repeat(100), 20).length, 20);
});

// Client finto: registra le letture e le scritture.
function admin({ notes, members, prefs = [], failAlerts = false }) {
  const done = { alerts: [], notified: [], pushed: [] };
  const rows = { home_notes: notes, home_members: members, user_language_preferences: [], user_alert_preferences: prefs, push_subscriptions: members.map(m => ({ id: 'd-' + m.user_id, user_id: m.user_id })) };
  const from = table => { let action = 'select', payload; const q = { select: () => q, is: () => q, not: () => q, gte: () => q, lte: () => q, order: () => q, range: () => q, limit: () => q, eq: () => q,
    in: (_c, ids) => { if (action === 'update') done.notified.push(...ids); return q; }, update: v => { action = 'update'; payload = v; return q; }, upsert: v => { action = 'upsert'; payload = [v].flat(); return q; }, insert: v => { action = 'insert'; payload = v; return q; },
    then: (ok, ko) => { let r = { data: rows[table] || [], error: null }; if (action === 'upsert' && table === 'user_alerts') { if (failAlerts) r = { data: null, error: { message: 'no' } }; else { const fresh = payload.filter(p => !done.alerts.some(a => a.user_id === p.user_id && a.reference_id === p.reference_id)); done.alerts.push(...fresh); r = { data: fresh, error: null }; } } else if (action !== 'select') r = { data: [], error: null }; return Promise.resolve(r).then(ok, ko); } }; return q; };
  return { from, done };
}
test('messaggio nuovo: notifica a tutti tranne chi scrive, una volta sola', async () => {
  const members = ['a', 'b', 'c'].map(id => ({ home_id: 'h', user_id: id, email: `${id}@x.it` })), notes = [{ id: 'n', user_id: 'a', home_id: 'h', author: 'a', body: 'Arriva il tecnico', created_at: '2027-01-11T08:00:00Z' }];
  const db = admin({ notes, members, prefs: [{ user_id: 'c', push_notes: false }] }), sent = [], push = { configured: () => true, send: async (d, p) => sent.push([d.user_id, p.title, p.body]) }, now = new Date('2027-01-11T08:05:00Z');
  const first = await runNoteAlerts(db, { now, push });
  assert.equal(first.status, 200); assert.deepEqual(db.done.alerts.map(a => [a.user_id, a.kind]), [['b', 'note'], ['c', 'note']]);
  assert.deepEqual(sent, [['b', 'a in bacheca', 'Arriva il tecnico']], 'chi ha spento il tipo ha solo l\'avviso nell\'app'); assert.deepEqual(db.done.notified, ['n']);
  await runNoteAlerts(db, { now, push }); assert.equal(sent.length, 1);
  const broken = admin({ notes, members, failAlerts: true }); assert.equal((await runNoteAlerts(broken, { now, push })).status, 207); assert.deepEqual(broken.done.notified, [], 'non riuscito: si riprova');
  assert.equal(noteAlertCopy({ name: '', body: 'x' }).title, 'Nuovo messaggio in bacheca'); assert.throws(() => noteAlertCopy({ body: ' ' }), TypeError);
  for (const lang of Object.keys(TRANSLATIONS)) assert.ok(noteAlertCopy({ name: 'Anna', body: 'x' }, lang).title.includes('Anna'));
});

test('ripristino: i messaggi degli altri tornano senza autore', () => {
  const rows = prepareRows('home_notes', [{ id: '1', author: 'a', body: 'x', notified_at: 'x', edited_at: 'x', user_id: 'a', home_id: 'h' }, { id: '2', author: 'b', body: 'y', user_id: 'b', home_id: 'h' }], { homeId: 'h', userId: 'a' });
  assert.deepEqual(rows.map(r => r.author), ['a', null]); assert.ok(rows.every(r => !('notified_at' in r) && !('edited_at' in r) && r.user_id === 'a'));
});

test('collegamenti', () => {
  assert.match(read('app/api/cron/health/route.js'), /runNoteAlerts\(admin\)\.catch/);
  assert.match(read('lib/daily-jobs.mjs'), /await processEventAlerts\(admin,today,counts,/);
  assert.match(read('app/api/calendar/[token]/route.js'), /familyEvents\(events,today/);
  const sql = read('supabase/migrate_v94_eventi_bacheca.sql');
  assert.ok(sql.includes(`then ${EVENT_LIMITS.perSpace} else ${NOTE_LIMITS.perSpace} end`) && sql.includes(`cardinality(people) <= ${EVENT_LIMITS.people}`) && sql.includes(`on_date + ${EVENT_LIMITS.days}`));
});
