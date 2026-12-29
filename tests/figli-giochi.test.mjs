// Imparare a fare da soli, caccia al tesoro, buoni da regalare, sfide di famiglia e QR stampati (29 dicembre 2026, giro 27).
import test from 'node:test';
import assert from 'node:assert/strict';
import { byChild, childNames, isStill, nextStep, normalizeSkill, readSteps, stepsDone, toggleStep, SKILL_AGES, SKILL_IDEAS } from '../lib/skills.mjs';
import { huntFromUrl, huntNow, huntUrl, moveStop, newCode, normalizeHunt, noteText, readNote, HUNT_IDEAS } from '../lib/hunt.mjs';
import { couponLists, couponPeople, couponState, normalizeCoupon, COUPON_IDEAS } from '../lib/coupons.mjs';
import { endFor, normalizeChallenge, normalizeStep, progress, sortChallenges, CHALLENGE_IDEAS } from '../lib/challenges.mjs';
import { qrLink } from '../lib/qr-links.mjs';
import { LANGUAGES, TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2026-12-29', it = TRANSLATIONS.it, ID = '70000000-0000-4000-8000-000000000001'; let n = 0; const id = () => `n${++n}`;

test('imparare: i passi scritti uno per riga; quelli già fatti restano con la loro data', () => {
  const before = [{ id: 'a', text: 'Incrociare', done_on: '2026-12-01' }, { id: 'b', text: 'Fiocco', done_on: '' }], steps = readSteps(' Preparare \n\nfiocco\nIncrociare', before, id);
  assert.deepEqual(steps.map(s => [s.text, s.done_on, s.id === 'a' || s.id === 'b']), [['Preparare', '', false], ['fiocco', '', true], ['Incrociare', '2026-12-01', true]]);
  assert.equal(readSteps('x\nx', [{ id: 'a', text: 'x', done_on: '2026-01-01' }], id).filter(s => s.done_on).length, 1, 'due uguali: solo una eredita la data');
  assert.equal(normalizeSkill({ title: 'X' }).error, 'skills.error.child'); assert.equal(normalizeSkill({ child: 'Luca', title: ' ' }).error, 'skills.error.title');
});
test('imparare: il prossimo passo, chi è fermo, per figlio', () => {
  const skill = { child: 'Luca', title: 'Scarpe', created_at: '2026-11-01T10:00:00Z', done_on: null, steps: [{ id: 'a', text: '1', done_on: '2026-11-20' }, { id: 'b', text: '2', done_on: '' }] };
  assert.equal(nextStep(skill).id, 'b'); assert.equal(stepsDone(skill), 1); assert.ok(isStill(skill, TODAY)); assert.ok(!isStill({ ...skill, steps: toggleStep(skill, 'b', TODAY) }, TODAY)); assert.equal(toggleStep(skill, 'a', TODAY)[0].done_on, '');
  const list = byChild([skill, { child: 'luca', title: 'Denti', steps: [], done_on: '2026-05-01' }, { child: 'Bea', title: 'Bus', steps: [], done_on: null }]); assert.deepEqual(list.map(c => [c.child, c.now.length, c.done.length]), [['Bea', 1, 0], ['Luca', 1, 1]]);
  assert.deepEqual(childNames([{ name: 'Luca' }, { name: 'Bea' }], [{ child: 'luca' }]), ['Bea', 'Luca']);
});
test('imparare: ogni esempio ha i passi in tutte le lingue, lo stesso numero', () => {
  for (const [k, age] of SKILL_IDEAS) { assert.ok(SKILL_AGES.includes(age), k); const counts = Object.keys(TRANSLATIONS).map(l => TRANSLATIONS[l][`skills.steps.${k}`].split('|').length); assert.ok(counts[0] >= 3 && counts[0] <= 6 && counts.every(c => c === counts[0]), `${k}: ${counts}`); }
  assert.equal(Object.keys(TRANSLATIONS).length, LANGUAGES.length);
});
const HUNT = { id: ID, title: 'Domenica', prize: 'Gelato', found: 0, started_at: null, stops: ['aaaaaa', 'bbbbbb', 'cccccc'].map((code, i) => ({ id: code, clue: `Indizio ${i + 1}`, place: `Posto ${i + 1}`, code })) };
test('caccia: un foglietto porta al prossimo, uno troppo avanti no, l\'ultimo è il tesoro', () => {
  assert.deepEqual(huntNow(HUNT), { state: 'ready', found: 0, clue: 'Indizio 1' }); assert.deepEqual(readNote(HUNT, 'aaaaaa'), { result: 'next', found: 1, at: 0 }); assert.equal(huntNow(HUNT, 1).clue, 'Indizio 2'); assert.deepEqual(readNote(HUNT, 'cccccc', 1), { result: 'early', found: 1, at: 2 }); assert.equal(readNote(HUNT, 'aaaaaa', 2).result, 'again'); assert.equal(readNote(HUNT, 'zzzzzz').result, 'unknown'); assert.deepEqual(readNote(HUNT, 'cccccc', 2), { result: 'last', found: 3, at: 2 }); assert.equal(huntNow(HUNT, 3).state, 'finished');
  assert.deepEqual(noteText(HUNT, 0), { clue: 'Indizio 2' }); assert.deepEqual(noteText(HUNT, 2), { prize: 'Gelato' }); assert.deepEqual(moveStop(HUNT.stops, 0, 1).map(s => s.code), ['bbbbbb', 'aaaaaa', 'cccccc']); assert.equal(moveStop(HUNT.stops, 0, -1), HUNT.stops);
});
test('caccia: si salva solo con gli indizi; il QR porta la caccia e il codice', () => {
  assert.equal(normalizeHunt({ title: 'X', stops: [{ clue: '', place: '' }] }).error, 'hunt.error.stops'); assert.equal(normalizeHunt({ title: 'X', stops: [{ clue: '', place: 'Frigo' }] }).error, 'hunt.error.clue'); const saved = normalizeHunt({ title: ' X ', stops: [{ clue: 'Fa freddo', place: ' Nel  frigo ' }, { clue: ' ', place: '' }] }).value; assert.equal(saved.stops.length, 1); assert.equal(saved.stops[0].place, 'Nel frigo'); assert.match(saved.stops[0].code, /^[a-z0-9]{10}$/); assert.notEqual(newCode(), newCode());
  const url = huntUrl('https://casa.example', ID, 'aaaaaa'); assert.equal(url, `https://casa.example/?caccia=${ID}&t=aaaaaa`); assert.deepEqual(huntFromUrl(new URL(url).search), { id: ID, code: 'aaaaaa' }); assert.equal(huntUrl('javascript:alert(1)', ID, 'aaaaaa'), ''); assert.equal(huntFromUrl('?caccia=x&t=aaaaaa'), null); assert.equal(huntFromUrl(`?caccia=${ID}&t=<b>`), null);
  for (const k of HUNT_IDEAS) assert.ok(it[`hunt.clue.${k}`] && it[`hunt.spot.${k}`], k);
});
test('QR stampati: ognuno alla sua pagina, un identificativo storto non si cerca', () => {
  assert.deepEqual(qrLink(`?posto=${ID}`), { key: 'posto', id: ID, table: 'home_places', tab: 'places' }); assert.equal(qrLink(`?caccia=${ID}&t=aaaaaa`).tab, 'hunt'); assert.equal(qrLink(`?asset=${ID}`).table, 'maintenance_assets'); assert.equal(qrLink('?asset=1;drop').id, ''); assert.equal(qrLink('?x=1'), null); assert.equal(qrLink(''), null);
});
test('buoni: prima quelli che scadono; usati e scaduti a parte', () => {
  const c = (title, more = {}) => ({ id: title, title, from_name: 'Anna', to_name: 'Luca', expires_on: null, used_on: null, created_at: '2026-12-01', ...more }), rows = [c('A'), c('B', { expires_on: '2027-01-02' }), c('C', { expires_on: '2026-12-28' }), c('D', { used_on: '2026-12-29', expires_on: '2026-12-30' }), c('E', { expires_on: TODAY })];
  const { ready, past } = couponLists(rows, TODAY); assert.deepEqual(ready.map(x => x.id), ['E', 'B', 'A']); assert.deepEqual(past.map(x => [x.id, couponState(x, TODAY)]), [['D', 'used'], ['C', 'expired']]); assert.deepEqual(couponPeople(['anna'], rows), ['Anna', 'Luca']);
  assert.equal(normalizeCoupon({ from_name: 'A', to_name: '', title: 'x' }, TODAY).error, 'coupons.error.names'); assert.equal(normalizeCoupon({ from_name: 'A', to_name: 'B', title: '' }, TODAY).error, 'coupons.error.title'); assert.equal(normalizeCoupon({ from_name: 'A', to_name: 'B', title: 'x', expires_on: '2026-12-01' }, TODAY).error, 'coupons.error.date'); assert.equal(normalizeCoupon({ id: '1', from_name: 'A', to_name: 'B', title: 'x', expires_on: '2026-12-01' }, TODAY).value.expires_on, '2026-12-01', 'uno vecchio si può correggere');
  for (const k of COUPON_IDEAS) assert.ok(it[`coupons.idea.${k}`], k);
});
test('sfide: contano i passi di tutti, il giorno del traguardo, il tempo che resta', () => {
  const walks = { id: 'w', title: 'Passeggiate', goal: 5, unit: 'passeggiate', starts_on: '2026-12-20', ends_on: '2026-12-31' }, step = (on_date, amount, challenge_id = 'w') => ({ id: on_date + amount, challenge_id, on_date, amount, who: 'x' });
  const now = progress(walks, [step('2026-12-21', 2), step('2026-12-24', 1), step('2026-12-24', 9, 'altra')], TODAY); assert.deepEqual([now.total, now.left, now.state, now.days, now.wonOn], [3, 2, 'running', 3, '']); assert.equal(now.log[0].on_date, '2026-12-24');
  const won = progress(walks, [step('2026-12-21', 4), step('2026-12-24', 3), step('2026-12-26', 1)], TODAY); assert.deepEqual([won.state, won.wonOn, won.part], ['won', '2026-12-24', 1]); assert.equal(progress(walks, [], '2027-01-01').state, 'over'); assert.equal(progress(walks, [], '2026-12-19').state, 'waiting'); assert.equal(progress({ ...walks, ends_on: null }, [], TODAY).days, null);
  assert.deepEqual(sortChallenges([{ ...walks, id: 'o', ends_on: '2026-12-25' }, { ...walks, id: 'z', ends_on: null }, walks], [], TODAY).map(x => x.challenge.id), ['w', 'z', 'o']); assert.equal(endFor('2026-12-29', 7), '2027-01-04'); assert.equal(endFor('2026-12-29', 0), '');
  assert.equal(normalizeChallenge({ title: 'x', goal: '2.5', starts_on: TODAY }).error, 'challenges.error.goal'); assert.equal(normalizeChallenge({ title: 'x', goal: '3', starts_on: TODAY, ends_on: '2026-12-01' }).error, 'challenges.error.dates'); assert.equal(normalizeStep({ amount: 1, on_date: '2026-12-30' }, walks, TODAY).error, 'challenges.error.day'); assert.equal(normalizeStep({ amount: 1, on_date: '2026-12-19' }, walks, TODAY).error, 'challenges.error.day'); assert.equal(normalizeStep({ amount: 0, on_date: TODAY }, walks, TODAY).error, 'challenges.error.amount');
  for (const [k, goal] of CHALLENGE_IDEAS) assert.ok(it[`challenges.idea.${k}`] && it[`challenges.unit.${k}`] && goal > 0, k);
});
test('al massimo della lunghezza, con tutte le lettere accentate, passi e foglietti stanno nei limiti del database', () => {
  const bytes = value => Buffer.byteLength(JSON.stringify(value).replaceAll('":', '": ').replaceAll(',"', ', "')), long = 'è'.repeat(500);
  assert.ok(bytes(normalizeSkill({ child: 'L', title: 'T', steps: Array(30).fill(long).join('\n') }, [], () => ID).value.steps.map(s => ({ ...s, done_on: TODAY }))) <= 8000); assert.ok(bytes(normalizeHunt({ title: 'T', stops: Array.from({ length: 30 }, () => ({ clue: long, place: long })) }).value.stops) <= 20000);
});
