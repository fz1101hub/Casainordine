// Patti di casa, decide la sorte, organizzare una festa (30 dicembre 2026, giro 29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACT_AREAS, PACT_IDEAS, isDue, normalizePact, pactLists, renew, rewrite } from '../lib/pacts.mjs';
import { DRAW_IDEAS, PEOPLE_IDEAS, counts, drawLog, eligible, normalizeDraw, pick, randomBelow, readOptions } from '../lib/draws.mjs';
import { PARTY_KINDS, PARTY_TASKS, REPLIES, daysTo, guestCount, normalizeGuest, normalizeItem, normalizeParty, partyLists, partyMoney, partyNeeds, partyTasks, readGuests } from '../lib/party.mjs';
import { addMonthsISO } from '../lib/dates.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2026-12-30', it = TRANSLATIONS.it, all = key => Object.keys(TRANSLATIONS).map(l => TRANSLATIONS[l][key]);

test('mesi dopo: a fine mese ci si ferma all’ultimo giorno che c’è', () => { assert.equal(addMonthsISO('2026-11-30', 3), '2027-02-28'); assert.equal(addMonthsISO('2026-01-15', -2), '2025-11-15'); assert.equal(addMonthsISO('2026-12-31', 12), '2027-12-31'); });
test('patti: quando è ora di riparlarne, si rinnova o si cambia e quello di prima resta', () => {
  const pact = { id: 'a', title: 'Telefoni', body: 'Nel cestino', area: 'screens', agreed_on: '2026-09-01', review_on: '2026-12-30', ended_on: null, history: [] }; assert.ok(isDue(pact, TODAY)); assert.ok(!isDue({ ...pact, ended_on: TODAY }, TODAY)); assert.ok(!isDue({ ...pact, review_on: null }, TODAY));
  assert.deepEqual(renew(pact, TODAY), { review_on: '2027-03-30', history: [{ on: TODAY, kept: true }] }); const value = normalizePact({ ...pact, body: 'Nel cestino in corridoio', review_on: '2027-03-30' }).value, changed = rewrite(pact, value, TODAY); assert.equal(changed.agreed_on, TODAY); assert.deepEqual(changed.history, [{ on: TODAY, from: '2026-09-01', title: 'Telefoni', body: 'Nel cestino' }]); assert.equal(rewrite(pact, normalizePact(pact).value, TODAY).history, undefined, 'solo le date cambiate: la storia non si tocca');
  assert.equal(renew({ ...pact, history: Array(20).fill({ on: 'x' }) }, TODAY).history.length, 20); assert.equal(normalizePact({ title: 'X', agreed_on: TODAY, review_on: '2026-01-01' }).error, 'pacts.error.dates'); assert.equal(normalizePact({ title: ' ', agreed_on: TODAY }).error, 'pacts.error.title');
  assert.deepEqual(pactLists([pact, { ...pact, id: 'b', review_on: '2027-01-30' }, { ...pact, id: 'c', ended_on: '2026-10-01' }], TODAY), { due: [pact], live: [{ ...pact, id: 'b', review_on: '2027-01-30' }], ended: [{ ...pact, id: 'c', ended_on: '2026-10-01' }] });
  for (const [k, area] of PACT_IDEAS) { assert.ok(PACT_AREAS.includes(area)); assert.ok(it[`pacts.idea.${k}`]); for (const text of all(`pacts.text.${k}`)) assert.ok(text.length <= 1000 && text.split('\n').length === 3, k); }
});
test('patti: venti cambi pieni di accenti stanno nei limiti del database', () => { let p = { title: 'è'.repeat(120), body: 'è'.repeat(1000), agreed_on: '2026-01-01', history: [] }; for (let i = 0; i < 25; i++) p = { ...p, ...rewrite(p, { ...p, body: 'è'.repeat(999 + i % 2) }, TODAY) }; assert.equal(p.history.length, 20); assert.ok(Buffer.byteLength(JSON.stringify(p.history)) * 1.02 < 60000); });
test('la sorte: a turno esce ognuno una volta prima di ricominciare, e mai lo stesso due volte di fila', () => {
  const draw = { id: 'd', options: ['Anna', 'Luca', 'Bea'], fair: true }; let log = [], seed = 7; const bytes = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) * 2; const out = []; for (let i = 0; i < 60; i++) { const p = pick(draw, log, bytes); out.push(p); log = [{ draw_id: 'd', picked: p, on_date: TODAY, created_at: String(i).padStart(4, '0') }, ...log]; }
  for (let i = 0; i < 60; i += 3) assert.equal(new Set(out.slice(i, i + 3)).size, 3, `giro ${i / 3}`); assert.ok(out.every((x, i) => i === 0 || x !== out[i - 1])); assert.deepEqual(counts(draw, log).map(c => c.times), [20, 20, 20]);
  assert.deepEqual(eligible({ ...draw, fair: false }, log), draw.options); assert.deepEqual(eligible(draw, [{ picked: 'Chi non c’è più' }]), draw.options); assert.deepEqual(eligible({ ...draw, options: ['Anna', 'Luca', 'Bea', 'Dino'] }, [{ picked: 'luca' }, { picked: 'Anna' }, { picked: 'Bea' }]), ['Dino'], 'chi arriva dopo recupera');
  assert.equal(drawLog(draw, [{ draw_id: 'd', picked: 'A', on_date: '2026-01-01', created_at: '1' }, { draw_id: 'x' }, { draw_id: 'd', picked: 'B', on_date: '2026-01-01', created_at: '2' }])[0].picked, 'B');
});
test('la sorte: tutti con la stessa probabilità, le possibilità senza doppioni', () => {
  const seen = [0, 0, 0]; for (let i = 0; i < 3000; i++) seen[randomBelow(3)]++; assert.ok(seen.every(n => n > 850 && n < 1150), seen.join()); let n = 0; assert.equal(randomBelow(3, () => [4294967295, 4][n++]), 1, 'il valore in più si scarta');
  assert.deepEqual(readOptions('Pizza\n pizza, Pasta;\n\nZuppa '), ['Pizza', 'Pasta', 'Zuppa']); assert.equal(normalizeDraw({ title: 'X', options: 'solo uno' }).error, 'draws.error.options'); for (const k of DRAW_IDEAS) { assert.ok(it[`draws.idea.${k}`]); if (!PEOPLE_IDEAS.includes(k)) assert.ok(all(`draws.options.${k}`).every(o => readOptions(o.split('|').join('\n')).length === 6), k); }
});
test('festa: le cose da fare con le date, mai nel passato', () => {
  const t = partyTasks('birthday', '2027-02-10', TODAY); assert.deepEqual(t.find(x => x.id === 'invite'), { id: 'invite', due_on: '2027-01-20' }); assert.equal(t.find(x => x.id === 'thanks').due_on, '2027-02-12'); assert.ok(partyTasks('kids', '2027-01-03', TODAY).every(x => x.due_on >= TODAY)); for (const k of PARTY_KINDS) { assert.ok(it[`party.kind.${k}`]); for (const [id] of PARTY_TASKS[k]) assert.ok(it[`party.task.${id}`], id); } for (const r of REPLIES) assert.ok(it[`party.reply.${r}`]);
});
test('festa: chi viene, che cosa non mangia, quanto comprare', () => {
  const g = (name, reply, adults = 1, kids = 0, food = '') => ({ name, reply, adults, kids, food }), count = guestCount([g('Rossi', 'yes', 2, 2), g('Pia', 'yes', 1, 0, 'senza glutine'), g('Leo', 'maybe'), g('Ada', 'asked'), g('Ugo', 'no', 1, 0, 'noci'), g('Eva', 'toask')]); assert.deepEqual([count.total, count.yes, count.maybe, count.waiting, count.toask, count.no], [5, { adults: 3, kids: 2 }, { adults: 1, kids: 0 }, 1, 1, 1]); assert.deepEqual(count.foods, [{ name: 'Pia', food: 'senza glutine' }]);
  const needs = partyNeeds('birthday', { adults: 3, kids: 2 }); assert.deepEqual(needs.find(n => n.id === 'water'), { id: 'water', unit: 'litres', amount: 3.5 }); assert.deepEqual(needs.find(n => n.id === 'cake'), { id: 'cake', unit: 'kg', amount: 0.6 }); assert.deepEqual(partyNeeds('birthday', { adults: 0, kids: 0 }), []); for (const k of PARTY_KINDS) for (const n of partyNeeds(k, { adults: 1, kids: 1 })) assert.ok(it[`party.need.${n.id}`], n.id);
  assert.deepEqual(readGuests('Giulia\nMarco, giulia; Leo', 'kids', ['Leo']), ['Giulia', 'Marco'].map(name => ({ name, adults: 0, kids: 1, reply: 'toask', food: '' })));
});
test('festa: moduli, conto e ordine', () => {
  assert.deepEqual(normalizeParty({ title: ' Otto anni ', kind: 'x', on_date: '2027-02-10', at_time: '16:00:00', ends_time: '', budget: '150,5' }).value, { title: 'Otto anni', kind: 'other', on_date: '2027-02-10', at_time: '16:00', ends_time: null, place: '', budget_cents: 15050, notes: '' }); assert.equal(normalizeParty({ title: 'X', on_date: '2027-02-30' }).error, 'party.error.date'); assert.equal(normalizeParty({ title: 'X', on_date: TODAY, at_time: '25:00' }).error, 'party.error.time');
  assert.equal(normalizeGuest({ name: 'X', adults: '0', kids: '' }).error, 'party.error.people'); assert.equal(normalizeItem({ title: 'X', cost: '-1' }).error, 'party.error.money'); assert.deepEqual(partyMoney({ budget_cents: 10000 }, [{ cents: 7000, done_on: TODAY }, { cents: 4000 }, {}]), { spent: 7000, planned: 11000, left: -1000 }); assert.equal(partyMoney({ budget_cents: null }, []).left, null); assert.equal(daysTo('2027-01-02', TODAY), 3);
  const lists = partyLists([{ id: 'a', on_date: '2026-12-28' }, { id: 'b', on_date: '2026-12-20' }, { id: 'c', on_date: '2027-05-01' }, { id: 'd', on_date: '2027-01-01', closed_on: TODAY }], TODAY); assert.deepEqual([lists.next.map(p => p.id).join(''), lists.past.map(p => p.id).join('')], ['ac', 'db']);
});
