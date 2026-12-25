// Scadenze degli alimenti (scelta dell'utente del 24 dicembre 2026, giro 11): lib/food.mjs, l'avviso del
// mattino (lib/food-alerts.mjs) e i collegamenti con menu, Agenda, riepilogo, notifiche. Il database è in
// supabase/tests/v84_test.sql, il browser in scripts/prove-scadenze-alimenti.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOOD_PLACES, normalizeExpiries, lotRows, lotsOf, consumeLots, expiryState, useSoon, foodForWeek, foodEvents } from '../lib/food.mjs';
import { pendingFood, foodAlertCopy, processFoodAlerts } from '../lib/food-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { loadSummaryExtras, summaryExtrasCopy, summaryExtraCount } from '../lib/summary-extras.mjs';
import { pushKindAllowed } from '../lib/push-preferences.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LANGS = ['it', 'en', 'es', 'fr', 'de', 'pt'], TODAY = '2026-12-24'; // giovedì
const food = (id, name, quantity, expiries, extra = {}) => ({ id, user_id: 'anna', home_id: 'h1', name, unit: 'pcs', quantity, threshold: 0, place: 'fridge', expiry_remind_days: 3, expiries, next_expiry: expiries[0]?.on || null, ...extra });

test('dal modulo: una data vale per tutti, più date con le quantità, il resto alla riga vuota', () => {
  assert.deepEqual(normalizeExpiries([{ on: '', qty: '' }], 4), { value: [] });
  assert.deepEqual(normalizeExpiries([{ on: '2026-12-28', qty: '' }], 4), { value: [{ on: '2026-12-28', qty: 4 }] });
  assert.deepEqual(normalizeExpiries([{ on: '2027-01-05', qty: '' }, { on: '2026-12-28', qty: '1,5' }], 4).value, [{ on: '2026-12-28', qty: 1.5 }, { on: '2027-01-05', qty: 2.5 }]);
  assert.deepEqual(normalizeExpiries([{ on: '2026-12-28', qty: '1' }, { on: '2026-12-28', qty: '2' }], 4).value, [{ on: '2026-12-28', qty: 3 }], 'stessa data: un gruppo solo');
  const error = (rows, quantity) => normalizeExpiries(rows, quantity).error;
  assert.equal(error([{ on: '2026-02-30', qty: '1' }], 4), 'stock.error.expiryDate');
  assert.equal(error([{ on: '', qty: '2' }], 4), 'stock.error.expiryDate', 'quantità senza data');
  assert.equal(error([{ on: '2026-12-28', qty: '0' }], 4), 'stock.error.expiryQuantity');
  assert.equal(error([{ on: '2026-12-28', qty: '' }, { on: '2026-12-29', qty: '' }], 4), 'stock.error.expiryQuantities');
  assert.equal(error([{ on: '2026-12-28', qty: '5' }], 4), 'stock.error.expiryTooMany');
  assert.equal(error([{ on: '2026-12-28', qty: '' }], 0), 'stock.error.expiryTooMany', 'niente in casa: niente scadenza');
  assert.equal(error(Array.from({ length: 13 }, () => ({ on: '2026-12-28', qty: '1' })), 20), 'stock.error.lots');
  for (const lang of LANGS) for (const key of ['lots', 'expiryDate', 'expiryQuantity', 'expiryQuantities', 'expiryTooMany']) assert.ok(TRANSLATIONS[lang]['stock.error.' + key], `${lang} ${key}`);
  assert.deepEqual(lotRows(food('y', 'Yogurt', 4, [{ on: '2026-12-28', qty: 4 }])), [{ on: '2026-12-28', qty: '' }], 'tutti: la quantità resta vuota');
  assert.deepEqual(lotRows(food('y', 'Yogurt', 5, [{ on: '2026-12-28', qty: 4 }])), [{ on: '2026-12-28', qty: '4' }]);
});

test('si consuma prima quello che scade prima; da usare presto', () => {
  const lots = [{ on: '2026-12-28', qty: 2 }, { on: '2027-01-05', qty: 3 }];
  assert.deepEqual(consumeLots(lots, 1), [{ on: '2026-12-28', qty: 1 }, { on: '2027-01-05', qty: 3 }]);
  assert.deepEqual(consumeLots(lots, 3), [{ on: '2027-01-05', qty: 2 }]);
  assert.deepEqual(consumeLots(lots, 99), []);
  assert.deepEqual(lotsOf({ expiries: [{ on: 'rotta', qty: 1 }, null, { on: '2027-01-05', qty: 1 }, { on: '2026-12-28', qty: 0 }] }), [{ on: '2027-01-05', qty: 1 }]);
  assert.equal(expiryState('2026-12-23', TODAY), 'expired');
  assert.equal(expiryState('2026-12-27', TODAY, 1), 'soon', 'almeno tre giorni, anche con un preavviso più corto');
  assert.equal(expiryState('2027-01-03', TODAY, 14), 'soon');
  assert.equal(expiryState('2027-01-03', TODAY, null), 'ok');
  const soon = useSoon([food('a', 'Yogurt', 5, lots), food('b', 'Latte', 1, [{ on: '2026-12-24', qty: 1 }]), food('c', 'Prosciutto', 1, [{ on: '2026-12-20', qty: 1 }]), food('d', 'Pasta', 2, [{ on: '2028-01-01', qty: 2 }]), food('e', 'Sale', 1, [])], TODAY);
  assert.deepEqual(soon.map(s => [s.item.name, s.state, s.days]), [['Prosciutto', 'expired', -4], ['Latte', 'soon', 0]]);
  assert.deepEqual(useSoon([food('a', 'Yogurt', 5, lots)], '2026-12-25').map(s => [s.qty, s.more]), [[2, 1]]);
});

test('menu: alimenti della settimana con il giorno proposto e il pasto che già li usa', () => {
  const items = [food('y', 'Yogurt', 2, [{ on: '2026-12-26', qty: 2 }]), food('z', 'Zucchine', 3, [{ on: '2026-12-28', qty: 3 }]), food('m', 'Merluzzo', 1, [{ on: '2027-01-20', qty: 1 }]),
    food('p', 'Pile', 4, [{ on: '2026-12-25', qty: 4 }], { place: null }), food('s', 'Panna', 1, [{ on: '2026-12-22', qty: 1 }])];
  const meals = [{ id: 'm1', on_date: '2026-12-25', title: 'Frittata', ingredients: [{ name: 'zucchine', qty: '2' }] }, { id: 'm2', on_date: '2026-12-29', title: 'Tardi', ingredients: [{ name: 'Yogurt' }] }];
  const week = foodForWeek(items, meals, '2026-12-21', TODAY);
  assert.deepEqual(week.map(e => [e.item.name, e.day, e.meal?.title || null]), [['Yogurt', '2026-12-26', null], ['Zucchine', '2026-12-27', 'Frittata']], 'fino a due giorni dopo la domenica; non pile, non cose già scadute, non un pasto dopo la scadenza');
  assert.deepEqual(foodForWeek(items, [], '2026-12-14', TODAY), [], 'settimana passata: niente');
  assert.deepEqual(foodForWeek(items, [], '2026-12-28', TODAY).map(e => [e.item.name, e.day]), [['Zucchine', '2026-12-28']], 'la settimana dopo: solo quello che dura fino a lunedì');
});

test('Agenda e riepilogo', async () => {
  const items = [food('y', 'Yogurt', 4, [{ on: '2026-12-26', qty: 2 }, { on: '2026-12-29', qty: 2 }]), food('v', 'Vecchio', 1, [{ on: '2026-12-21', qty: 1 }])];
  assert.deepEqual(foodEvents(items, TODAY, '2026-12-31').map(e => [e.date, e.qty]), [['2026-12-26', 2], ['2026-12-29', 2]]);
  const agenda = agendaItems({ food: items }, { from: '2026-12-21', to: '2026-12-27', today: TODAY });
  assert.deepEqual(agenda.map(i => [i.kind, i.tab, i.date, i.title]), [['food', 'stock', '2026-12-26', 'Yogurt']], 'da oggi in poi: lo scaduto resta segnato nelle Scorte');
  const admin = { from: name => { const filters = []; const add = f => { filters.push(f); return b; };
    const b = { select: () => b, order: () => b, range: () => b, in: (c, vs) => add(r => vs.includes(r[c])), eq: (c, v) => add(r => r[c] === v), is: (c, v) => add(r => (r[c] ?? null) === v), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), gte: (c, v) => add(r => r[c] >= v), lte: (c, v) => add(r => r[c] <= v),
      then: (ok, no) => Promise.resolve(name === 'home_stock_items' ? { data: items.filter(r => filters.every(f => f(r))), error: null } : { data: null, error: { code: 'PGRST205' } }).then(ok, no) }; return b; } };
  const extras = await loadSummaryExtras(admin, { ids: ['anna'], memberships: new Map([['anna', [{ home_id: 'h1', user_id: 'anna' }]]]), today: TODAY });
  const [section, ...others] = summaryExtrasCopy({ language: 'it', extra: extras.get('anna') });
  assert.equal(others.length, 0);
  assert.equal(section.heading, 'Alimenti da usare presto');
  assert.deepEqual(section.rows, ['Yogurt: scade il 26 dic 2026', 'Yogurt: scade il 29 dic 2026']);
  assert.equal(summaryExtraCount(extras.get('anna')), 0, 'da soli non fanno partire il riepilogo');
});

test('avviso: uno per alimento e scadenza, dal preavviso alla scadenza; una notifica sola per giro', async () => {
  const items = [
    food('y', 'Yogurt', 2, [{ on: '2026-12-27', qty: 2 }]), food('l', 'Latte', 1, [{ on: '2026-12-25', qty: 1 }], { expiry_remind_days: 1 }),
    food('p', 'Prosciutto', 1, [{ on: '2026-12-25', qty: 1 }], { expiry_remind_days: 9 }), // comprato già dentro il preavviso
    food('f', 'Formaggio', 1, [{ on: '2026-12-30', qty: 1 }]), food('n', 'Senza avviso', 1, [{ on: '2026-12-25', qty: 1 }], { expiry_remind_days: null }),
    food('x', 'Scaduto', 1, [{ on: '2026-12-23', qty: 1 }]), food('mio', 'Tonno', 1, [{ on: '2026-12-27', qty: 1 }], { home_id: null }),
  ];
  assert.deepEqual(pendingFood(items, TODAY).map(p => [p.item.name, p.on]), [['Latte', '2026-12-25'], ['Prosciutto', '2026-12-25'], ['Tonno', '2026-12-27'], ['Yogurt', '2026-12-27']]);
  for (const lang of LANGS) {
    const one = foodAlertCopy({ foods: [{ name: 'Yogurt', on: '2026-12-27' }] }, lang), many = foodAlertCopy({ foods: Array.from({ length: 7 }, (_, i) => ({ name: `Cibo ${i}`, on: '2026-12-27' })) }, lang);
    assert.ok(one.title.includes('Yogurt') && many.title.includes('7') && many.body.includes('Cibo 4') && !many.body.includes('Cibo 5') && /2/.test(many.body), lang);
    assert.ok(![one, many].some(c => /\{|undefined/.test(c.title + c.body)), lang);
    assert.ok(translate(lang, 'stock.finishedNamed', { name: 'x', quantity: 'y' }).startsWith(translate(lang, 'stock.finished')), `${lang}: nome accessibile che comincia con il testo`);
    assert.ok(translate(lang, 'meals.soonUseAria', { name: 'x', day: 'y' }).startsWith(translate(lang, 'meals.soonUse')), lang);
    assert.ok(translate(lang, 'stock.setExpiryNamed', { name: 'x' }).startsWith(translate(lang, 'stock.setExpiry')), lang);
  }
  assert.throws(() => foodAlertCopy({ foods: [] }), TypeError);

  const alerts = [];
  const admin = { from: name => { const filters = []; let up = null; const add = f => { filters.push(f); return b; };
    const rows = { home_stock_items: items, home_members: [{ home_id: 'h1', user_id: 'anna' }, { home_id: 'h1', user_id: 'bruno' }], user_language_preferences: [] };
    const b = { select: () => { if (!up) return b; const added = []; for (const r of up) if (!alerts.some(a => ['user_id', 'kind', 'reference_id', 'event_date'].every(k => a[k] === r[k]))) { alerts.push(r); added.push(r); } return Promise.resolve({ data: added, error: null }); },
      order: () => b, range: (from, to) => b.then(r => ({ ...r, data: r.data.slice(from, to + 1) })), eq: (c, v) => add(r => r[c] === v), in: (c, vs) => add(r => vs.includes(r[c])), not: (c, _o, v) => add(r => (r[c] ?? null) !== v), lte: (c, v) => add(r => r[c] <= v), gte: (c, v) => add(r => r[c] >= v),
      upsert: r => { up = [].concat(r); return b; }, then: (ok, no) => Promise.resolve({ data: (rows[name] || []).filter(r => filters.every(f => f(r))), error: null }).then(ok, no) }; return b; } };
  const counts = { errors: [] };
  await processFoodAlerts(admin, TODAY, counts);
  assert.deepEqual(counts.errors, []);
  assert.deepEqual(alerts.map(a => [a.user_id, a.reference_id, a.event_date]).sort().map(x => x.join('|')), ['anna|l|2026-12-25', 'anna|mio|2026-12-27', 'anna|p|2026-12-25', 'anna|y|2026-12-27', 'bruno|l|2026-12-25', 'bruno|p|2026-12-25', 'bruno|y|2026-12-27']);
  await processFoodAlerts(admin, TODAY, { errors: [] });
  assert.equal(alerts.length, 7, 'rilanciato non duplica');
  // Aggiunto dopo il giro del mattino, con la stessa scadenza del latte: l'avviso arriva lo stesso, da solo.
  items.push(food('b', 'Burro', 1, [{ on: '2026-12-25', qty: 1 }]));
  await processFoodAlerts(admin, TODAY, { errors: [] }); assert.deepEqual(alerts.slice(7).map(a => [a.user_id, a.title]), [['anna', 'Da usare presto: Burro'], ['bruno', 'Da usare presto: Burro']]);
  const missing = { errors: [] };
  await processFoodAlerts({ from: () => { const b = { select: () => b, not: () => b, lte: () => b, order: () => b, range: () => b, then: ok => Promise.resolve({ data: null, error: { code: '42703', message: 'column does not exist' } }).then(ok) }; return b; } }, TODAY, missing);
  assert.deepEqual(missing.errors, [], 'senza la migrazione: niente');
});

test('collegamenti: lavoro giornaliero, notifiche, testi', () => {
  assert.match(read('lib/daily-jobs.mjs'), /await processFoodAlerts\(admin,today,counts,/);
  assert.ok(pushKindAllowed({}, 'food') && !pushKindAllowed({ push_food: false }, 'food'));
  assert.match(read('app/HomeExtra.jsx'), /\['push_food','extra\.alerts\.food'\]/);
  for (const lang of LANGS) for (const place of FOOD_PLACES) assert.ok(TRANSLATIONS[lang]['stock.place.' + place], `${lang} ${place}`);
  assert.match(translate('it', 'stock.useByNote'), /1169\/2011/);
});
