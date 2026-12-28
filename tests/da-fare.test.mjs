// Da vedere e da fare (scelta dell'utente del 28 dicembre 2026): lib/wishes.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDone, normalizeWish, pickOne, tally, wishLists } from '../lib/wishes.mjs';

const wish = (id, patch) => ({ id, title: id, kind: 'film', place: '', created_at: '2026-12-01', done_on: null, ...patch }), vote = (wish_id, user_id, patch) => ({ id: wish_id + user_id, wish_id, user_id, wants: null, stars: null, comment: '', ...patch });

test('i voti: chi vuole, chi no, il mio, la media a mezze stelle', () => {
  const t = tally(wish('a'), [vote('a', 'anna', { wants: 1, stars: 4 }), vote('a', 'bruno', { wants: -1, stars: 5 }), vote('a', 'carla', { wants: 1 }), vote('b', 'anna', { wants: 1 })], 'anna');
  assert.deepEqual([t.all.length, t.yes.length, t.no.length, t.mine.wants, t.stars], [3, 2, 1, 1, 4.5]); assert.equal(tally(wish('c'), [], 'anna').stars, null);
});
test('prima quello che va a più persone; le cose fatte dall\'ultima', () => {
  const wishes = [wish('a'), wish('b', { kind: 'book' }), wish('c'), wish('d', { done_on: '2026-12-01' }), wish('e', { done_on: '2026-12-20' })], votes = [vote('c', 'anna', { wants: 1 }), vote('c', 'bruno', { wants: 1 }), vote('a', 'anna', { wants: -1 })], l = wishLists(wishes, votes, 'anna');
  assert.deepEqual(l.todo.map(r => r.wish.id), ['c', 'b', 'a']); assert.deepEqual(l.done.map(r => r.wish.id), ['e', 'd']); assert.deepEqual(wishLists(wishes, votes, 'anna', 'book').todo.map(r => r.wish.id), ['b']);
});
test('«Scegli tu»: mai quello che a qualcuno non va, se c\'è altro; non due volte di fila', () => {
  const rows = wishLists([wish('a'), wish('b'), wish('c')], [vote('a', 'anna', { wants: 1 }), vote('a', 'bruno', { wants: 1 }), vote('c', 'anna', { wants: -1 })]).todo;
  assert.deepEqual([0, 0.5, 0.82, 0.84, 0.999].map(r => pickOne(rows, r).wish.id), ['a', 'a', 'a', 'b', 'b'], 'cinque possibilità su sei per quello che va a due'); assert.equal(pickOne(rows, 0, 'a').wish.id, 'b');
  assert.equal(pickOne(rows.filter(r => r.wish.id === 'c'), 0.3).wish.id, 'c', 'se c\'è solo quello'); assert.equal(pickOne([], 0.3), null); assert.equal(pickOne(rows.slice(0, 1), 0.3, rows[0].wish.id).wish.id, 'a');
});
test('i controlli prima di salvare', () => {
  assert.deepEqual(normalizeWish({ title: ' Il  film ', kind: 'boh', link: 'example.org/film' }).value, { title: 'Il film', kind: 'other', place: '', link: 'https://example.org/film', notes: '' }); assert.equal(normalizeWish({ title: '' }).error, 'wishes.error.title');
  for (const link of ['javascript:alert(1)', 'https://', 'http://senzapunto', 'ftp://example.org/x']) assert.equal(normalizeWish({ title: 'X', link }).error, 'wishes.error.link', link);
  assert.deepEqual(normalizeDone({ done_on: '2026-12-27', stars: '4', comment: ' bello ' }, { today: '2026-12-28' }).value, { done_on: '2026-12-27', stars: 4, comment: 'bello' }); assert.equal(normalizeDone({ done_on: '2026-12-29' }, { today: '2026-12-28' }).error, 'wishes.error.date'); assert.equal(normalizeDone({ done_on: '2026-12-27', stars: 6 }, { today: '2026-12-28' }).error, 'wishes.error.stars');
});
