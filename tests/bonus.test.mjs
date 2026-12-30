// Bonus e agevolazioni (scelta dell'utente del 28 dicembre 2026): lib/benefits.mjs e lib/benefit-alerts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BENEFITS, BENEFIT_KINDS, ISEE_STEPS, QUESTIONS, aboutOf, answered, asIncome, benefitEvents, benefitGroups, dueOf, nextYear, normalizeBenefit, pendingBenefits, suggest, yearly } from '../lib/benefits.mjs';
import { benefitAlertCopy, processBenefitAlerts } from '../lib/benefit-alerts.mjs';
import { normalizeIncome } from '../lib/income.mjs';
import { LANGUAGES, translate } from '../lib/i18n.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';

const TODAY = '2027-01-10', keys = (answers, today = TODAY) => suggest(answers, today).map(b => b.key), row = more => ({ id: 'b1', user_id: 'u', home_id: 'h', kind: 'child', title: 'Assegno unico', who: '', status: 'todo', amount_cents: null, every_months: 1, next_on: null, ends_on: null, remind: true, in_income: false, ...more });

test('ogni bonus ha i suoi testi in tutte le lingue, e un indirizzo sicuro', () => {
  for (const b of BENEFITS) { for (const lang of LANGUAGES) for (const part of ['name', 'about', 'papers']) { const text = translate(lang, `benefits.${part}.${b.key}`); assert.ok(text && !text.startsWith('benefits.'), `${lang} ${part} ${b.key}`); } assert.ok(!b.url || /^https:\/\/(www\.)?(inps|arera|agenziaentrate|cultura|mim)\.(it|gov\.it)\//.test(b.url), b.url); assert.ok(!b.who || b.who.every(w => w === 'born' || QUESTIONS.includes(w)), b.key); }
});
test('che cosa controllare: dipende dalla famiglia', () => {
  assert.ok(!answered({}) && !answered({ isee: 12345 }) && answered({ noTv: true }) && answered({ born: '2027-01-02' }));
  assert.deepEqual(keys({ noTv: true, isee: 999999 }), ['tvfee']); assert.deepEqual(keys({ under21: true, isee: 999999 }), ['child', 'school']);
  const young = keys({ born: '2026-12-20', under3: true, isee: 30000 }); for (const k of ['newborn', 'maternity', 'nursery', 'child', 'psychologist']) assert.ok(young.includes(k), k); assert.ok(!young.includes('foodcard') && !young.includes('inclusion') && !young.includes('mothers'));
  assert.ok(suggest({ under21: true }, TODAY).every(b => b.needsIsee === Boolean(b.isee || b.wants)), 'senza sapere l\'ISEE lo si dice');
});
test('l\'ISEE per fasce: si toglie solo quello che non può spettare', () => {
  const at = isee => keys({ under21: true, isee }); assert.ok(at(10000).includes('inclusion') && at(15000).includes('inclusion') && !at(20000).includes('inclusion'), 'fino a 10.140 €: anche fra 10 e 15 mila'); assert.ok(at(15000).includes('foodcard') && !at(20000).includes('foodcard'));
  assert.ok(at(20000).includes('bills') && !at(30000).includes('bills')); const mom = isee => keys({ born: '2026-12-20', isee }); assert.ok(mom(30000).includes('maternity') && !mom(40000).includes('maternity')); assert.ok(mom(40000).includes('newborn') && !mom(50000).includes('newborn')); assert.ok(at(50000).includes('psychologist') && !at(999999).includes('psychologist')); assert.equal(ISEE_STEPS.at(-1), 999999);
});
test('entro quando: dalla nascita, oppure il giorno fisso', () => {
  assert.equal(dueOf('newborn', { born: '2026-12-20' }, TODAY), '2027-04-19'); assert.equal(dueOf('maternity', { born: '2026-08-31' }, TODAY), '2027-02-28'); assert.equal(dueOf('newborn', {}, TODAY), null);
  assert.equal(dueOf('child', {}, TODAY), '2027-02-28'); assert.equal(dueOf('child', {}, '2027-03-01'), '2028-02-29'); assert.equal(dueOf('tvfee', {}, '2027-01-31'), '2027-01-31'); assert.equal(dueOf('tvfee', {}, '2027-02-01'), '2028-01-31');
  assert.equal(dueOf('mothers', {}, '2026-12-29'), '2026-12-31'); assert.equal(dueOf('mothers', {}, '2027-01-01'), null);
  assert.ok(!keys({ born: '2026-08-01' }).includes('newborn') && keys({ born: '2026-08-01' }).includes('maternity'), 'passati i 120 giorni non si propone più'); assert.ok(!keys({ born: '2027-02-01' }).includes('newborn'), 'una nascita nel futuro non conta');
  const list = suggest({ born: '2026-12-20', noTv: true }, TODAY).map(b => b.due || ''); assert.deepEqual(list.filter(Boolean), [...list.filter(Boolean)].sort(), 'prima le scadenze più vicine'); assert.ok(list.indexOf('') >= list.filter(Boolean).length);
});
test('quelli che si seguono: gruppi, soldi dell\'anno, rinnovo', () => {
  const rows = [row({ id: 'a', status: 'active', amount_cents: 20000 }), row({ id: 'b', status: 'active', amount_cents: 50000, every_months: 0 }), row({ id: 'c', status: 'active', amount_cents: 30000, every_months: 3 }), row({ id: 'd', status: 'asked', amount_cents: 99900 }), row({ id: 'e', next_on: '2027-03-01' }), row({ id: 'f', next_on: '2027-02-01' }), row({ id: 'g', status: 'no' })];
  assert.equal(yearly(rows), 240000 + 50000 + 120000); const g = benefitGroups(rows); assert.deepEqual([g.todo.map(r => r.id), g.asked.length, g.active.length, g.no.length], [['f', 'e'], 1, 3, 1]);
  assert.equal(nextYear('2027-02-28'), '2028-02-29'); assert.equal(nextYear('2028-02-29'), '2029-02-28'); assert.equal(nextYear('2027-01-31'), '2028-01-31');
  const income = asIncome(row({ title: 'x'.repeat(120), who: 'Anna', status: 'active', amount_cents: 19940 }), TODAY); assert.equal(income.name.length, 80); assert.ok(!normalizeIncome({ ...income, amount: income.amount_cents / 100 }).error); assert.equal(asIncome(row(), TODAY), null);
});
test('i controlli prima di salvare', () => {
  const ok = normalizeBenefit({ title: '  Assegno   unico ', amount: '199,40', every_months: '1', next_on: '2027-02-28', url: 'https://www.inps.it/x', status: 'active', kind: 'child' }).value; assert.deepEqual([ok.title, ok.amount_cents, ok.next_on, ok.status, ok.kind, ok.remind], ['Assegno unico', 19940, '2027-02-28', 'active', 'child', true]);
  for (const [bad, error] of [[{ title: ' ' }, 'title'], [{ title: 'x', amount: '0' }, 'amount'], [{ title: 'x', amount: 'boh' }, 'amount'], [{ title: 'x', next_on: '2027-02-30' }, 'date'], [{ title: 'x', url: 'javascript:alert(1)' }, 'url'], [{ title: 'x', url: 'http://inps.it' }, 'url']]) assert.equal(normalizeBenefit(bad).error, `benefits.error.${error}`);
  assert.deepEqual([normalizeBenefit({ title: 'x', kind: 'boh', status: 'boh', every_months: 5 }).value].map(v => [v.kind, v.status, v.every_months]), [['other', 'todo', 1]]);
});
test('in agenda: da chiedere anche in ritardo, da rinnovare quando si avvicina', () => {
  const tr = (k, p) => translate('it', k, p), benefits = [row({ id: 'a', next_on: '2027-01-08' }), row({ id: 'b', status: 'active', title: 'Bonus nido', next_on: '2027-01-20' }), row({ id: 'c', status: 'active', next_on: '2027-01-08' }), row({ id: 'd', status: 'asked', next_on: '2027-01-20' }), row({ id: 'e', status: 'no', next_on: '2027-01-20' })];
  const items = agendaItems({ benefits }, { today: TODAY, from: TODAY, to: '2027-02-10' }); assert.deepEqual(items.map(i => [agendaTitle(i, tr), i.date, i.late || false, i.tab]), [['Da chiedere: Assegno unico', '2027-01-08', true, 'benefits'], ['Da rinnovare: Bonus nido', '2027-01-20', false, 'benefits']]);
  assert.deepEqual(benefitEvents(benefits, '2027-01-01', '2027-01-31').map(e => e.id), ['a', 'c', 'b']);
});
test('l\'avviso: due settimane prima e il giorno prima, in tutte le lingue', async () => {
  const at = (today, more) => pendingBenefits([row({ next_on: '2027-02-28', ...more })], today).map(x => [x.what, x.event_date, x.days]); assert.deepEqual(at('2027-02-14'), [['ask', '2027-02-14', 14]]); assert.deepEqual(at('2027-02-27', { status: 'active' }), [['renew', '2027-02-28', 1]]); assert.deepEqual(at('2027-02-13'), []); assert.deepEqual(at('2027-03-01'), []); assert.deepEqual(at('2027-02-14', { remind: false }), []); assert.deepEqual(at('2027-02-14', { status: 'asked' }), []);
  const mine = benefitAlertCopy({ title: 'Assegno unico', who: 'Luca', what: 'ask', date: '2027-02-28', days: 14 }); assert.equal(mine.title, 'Bonus da chiedere: Assegno unico'); assert.match(mine.body, /^entro il 28.* · Luca$/);
  for (const lang of LANGUAGES) for (const what of ['ask', 'renew']) for (const days of [0, 1, 5]) { const c = benefitAlertCopy({ title: 'X', what, date: '2027-02-28', days }, lang); assert.ok(!/server\.|\{/.test(c.title + c.body), lang); }
  assert.throws(() => benefitAlertCopy({ title: '', what: 'ask', days: 1 }), TypeError);
  const counts = { errors: [] }, gone = { from: () => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? done => done({ data: null, error: { code: '42P01' } }) : () => q) }); return q; } }; await processBenefitAlerts(gone, TODAY, counts); assert.deepEqual(counts.errors, [], 'prima della migrazione, silenzio');
});
test('le novità della legge di bilancio 2027: un tipo che il database non conosce si salva come «altro» e si ritrova', () => {
  const sql = readFileSync(readdirSync('supabase').filter(f => f.startsWith('migrate_v128')).map(f => `supabase/${f}`)[0], 'utf8'), allowed = /kind in \(([^)]*)\)/.exec(sql)[1].split(',').map(x => x.trim().replace(/'/g, '')); assert.deepEqual([...BENEFIT_KINDS].sort(), allowed.sort());
  for (const b of BENEFITS.filter(x => x.extra)) { const { value } = normalizeBenefit({ kind: b.key, title: 'X', url: b.url }); assert.equal(value.kind, 'other'); assert.equal(aboutOf(value)?.key, b.key); } assert.equal(new Set(BENEFITS.filter(b => b.url && b.extra).map(b => b.url)).size, BENEFITS.filter(b => b.extra).length); assert.equal(aboutOf(row({ kind: 'other', url: '' })), null); assert.equal(aboutOf(row({}))?.key, 'child');
  assert.ok(keys({ over75: true }).includes('health75') && !keys({ over75: true }, '2027-06-01').includes('health75'), 'fino al 31 maggio 2027'); assert.ok(!keys({ born: '2026-12-20' }).includes('babyfund') && keys({ born: '2027-01-05' }).includes('babyfund'), 'solo per chi nasce dal 2027'); assert.deepEqual(keys({ car: true, isee: 999999 }), ['cartax']); assert.ok(keys({ under21: true, isee: 30000 }).includes('private') && !keys({ under21: true, isee: 40000 }).includes('private')); assert.ok(keys({ selfemp: true }).includes('sitter'));
});
