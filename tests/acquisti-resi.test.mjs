// Acquisti, pacchi e resi (26 dicembre 2026; migrate_v99): stati dalle date, avvisi, controlli, Agenda e Home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivedPatch, isLate, normalizePurchase, normalizeReturn, pendingPurchases, purchaseEvents, purchaseGroups, purchaseState, refundTotal, reopenPatch, trackingLink } from '../lib/purchases.mjs';
import { purchaseAlertCopy } from '../lib/purchase-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle, agendaExtra } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { eveningCopy, eveningItems } from '../lib/evening.mjs';
import { calendarText } from '../lib/calendar.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const TODAY = '2027-01-11';
const buy = extra => ({ id: 'p', title: 'Scarpe', shop: 'Negozio', amount_cents: 8990, online: true, bought_on: '2027-01-02', arrives_on: null, arrived_on: null, return_by: null, returned_on: null, refund_cents: null, refund_by: null, refunded_on: null, kept_on: null, remind: true, ...extra });
const waiting = buy({ arrives_on: '2027-01-12' }), open = buy({ id: 'o', arrived_on: '2027-01-04', return_by: '2027-01-14' }), refund = buy({ id: 'r', arrived_on: '2027-01-04', return_by: '2027-01-18', returned_on: '2027-01-05', refund_cents: 8000, refund_by: '2027-01-19' });

test('lo stato si ricava dalle date', () => {
  assert.deepEqual([waiting, open, refund, buy({ arrived_on: '2027-01-04' }), { ...open, kept_on: TODAY }, { ...open, return_by: '2027-01-10' }, { ...refund, refunded_on: TODAY }].map(p => purchaseState(p, TODAY)), ['waiting', 'open', 'refund', 'closed', 'closed', 'closed', 'closed']);
  assert.equal(purchaseState({ ...open, return_by: TODAY }, TODAY), 'open', 'l\'ultimo giorno si può ancora');
  assert.equal(purchaseState(buy({ returned_on: '2027-01-03' }), TODAY), 'refund', 'annullato prima della consegna');
  assert.deepEqual([isLate({ ...waiting, arrives_on: '2027-01-10' }, TODAY), isLate(waiting, TODAY), isLate(buy(), TODAY)], [true, false, false]);
  const groups = purchaseGroups([waiting, open, refund, buy({ id: 'x' }), buy({ id: 'y', arrives_on: '2027-01-08' })], TODAY);
  assert.deepEqual([groups.waiting.map(p => p.id), groups.open.map(p => p.id), groups.refund.map(p => p.id)], [['y', 'p', 'x'], ['o'], ['r']], 'prima chi scade prima, senza data in fondo');
  assert.equal(refundTotal([refund, buy({ id: 'z', returned_on: '2027-01-03' }), open], TODAY), 8000 + 8990);
});

test('arrivo, reso, ordine annullato e un passo indietro', () => {
  assert.deepEqual(arrivedPatch(waiting, TODAY), { arrived_on: TODAY, return_by: '2027-01-25' });
  assert.deepEqual(arrivedPatch({ ...waiting, return_by: '2027-02-28' }, TODAY).return_by, '2027-02-28', 'il negozio dà di più: resta la sua data');
  assert.equal(arrivedPatch({ ...waiting, online: false }, TODAY).return_by, null, 'in negozio non c\'è un termine di legge');
  assert.deepEqual(normalizeReturn({ returned_on: TODAY, amount: '80,00' }, open, { today: TODAY }).value, { returned_on: TODAY, refund_cents: 8000, refund_by: '2027-01-25', kept_on: null });
  assert.equal(normalizeReturn({ returned_on: '2027-01-12' }, open, { today: TODAY }).error, 'purchases.error.returned'); assert.equal(normalizeReturn({ returned_on: '2027-01-01' }, open, { today: TODAY }).error, 'purchases.error.returned');
  assert.equal(normalizeReturn({ amount: 'boh' }, open, { today: TODAY }).error, 'purchases.error.amount'); assert.equal(normalizeReturn({}, open, { today: TODAY }).value.refund_cents, null);
  assert.deepEqual([reopenPatch({ ...refund, refunded_on: TODAY }), reopenPatch(refund), reopenPatch({ ...open, kept_on: TODAY })], [{ refunded_on: null }, { returned_on: null, refund_cents: null, refund_by: null }, { kept_on: null }]);
});

test('controlli prima di salvare', () => {
  const check = (form, old) => normalizePurchase({ title: 'Scarpe', bought_on: '2027-01-05', online: true, ...form }, { today: TODAY, old });
  assert.deepEqual(check({ amount: '89,90', shop: '  Negozio  ' }).value, { title: 'Scarpe', shop: 'Negozio', amount_cents: 8990, online: true, bought_on: '2027-01-05', tracking: '', arrives_on: null, arrived_on: null, return_by: null, remind: true, notes: '' });
  assert.deepEqual([check({ title: 'S' }).error, check({ bought_on: '2027-01-12' }).error, check({ amount: '0' }).error, check({ arrives_on: '2027-01-04' }).error, check({ arrived_on: '2027-01-12' }).error, check({ return_by: '2027-01-04' }).error, check({ arrives_on: '2027-02-30' }).error],
    ['purchases.error.title', 'purchases.error.bought', 'purchases.error.amount', 'purchases.error.arrival', 'purchases.error.arrival', 'purchases.error.returnBy', 'purchases.error.date']);
  assert.equal(check({ arrived_on: '2027-01-08' }).value.return_by, '2027-01-22');
  assert.deepEqual([check({ online: false }).value.arrived_on, check({ online: false }).value.return_by], ['2027-01-05', null], 'comprato in negozio: è già in casa');
  assert.equal(check({ online: false, arrives_on: '2027-01-20' }).value.arrived_on, null, 'in negozio ma con la consegna');
  assert.equal(check({ bought_on: '2027-01-06' }, { returned_on: '2027-01-05' }).error, 'purchases.error.bought');
  assert.equal(check({}, { kept_on: '2027-01-07' }).value.kept_on, null, 'tolto l\'arrivo, non si tiene più');
  assert.equal('kept_on' in check({ arrived_on: '2027-01-06' }, { kept_on: '2027-01-07' }).value, false);
});

test('avvisi: tre giorni e un giorno prima della fine del reso; ritardi una volta a settimana', () => {
  const on = (p, today) => pendingPurchases([p], today).map(x => [x.what, x.event_date, x.days]);
  assert.deepEqual(['2027-01-10', TODAY, '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'].map(d => on(open, d)), [[], [['return', TODAY, 3]], [['return', TODAY, 2]], [['return', '2027-01-14', 1]], [['return', '2027-01-14', 0]], []]);
  assert.deepEqual(['2027-01-12', '2027-01-13', '2027-01-19', '2027-01-20', '2027-02-09', '2027-02-10'].map(d => on(waiting, d)), [[], [['arrival', '2027-01-13', -1]], [['arrival', '2027-01-13', -7]], [['arrival', '2027-01-20', -8]], [['arrival', '2027-02-03', -28]], []]);
  assert.deepEqual(on(refund, '2027-01-20'), [['refund', '2027-01-20', -1]]); assert.deepEqual(on(refund, '2027-01-19'), []);
  assert.deepEqual([on({ ...open, remind: false }, TODAY), on({ ...open, kept_on: TODAY }, TODAY), on(buy(), TODAY), on({ ...refund, refunded_on: '2027-01-15' }, '2027-01-20')], [[], [], [], []]);
});

test('testi degli avvisi in tutte le lingue', () => {
  const copy = extra => purchaseAlertCopy({ title: 'Scarpe\u202e', shop: 'Negozio', what: 'return', days: 1, date: '2027-01-14', ...extra });
  assert.deepEqual(copy(), { title: 'Reso entro domani: Scarpe', body: 'Lo tieni o lo rendi? · Negozio' });
  assert.match(copy({ what: 'refund', days: -1, date: '2027-01-19', cents: 8000 }).body, /^Era atteso entro il .*2027 · Negozio · 80,00\s€$/);
  for (const lang of Object.keys(TRANSLATIONS)) for (const what of ['return', 'arrival', 'refund']) for (const days of [0, 1, 3]) { const c = purchaseAlertCopy({ title: 'X', what, days, date: TODAY }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|\{/.test(c.title + c.body), lang + what); }
  assert.throws(() => purchaseAlertCopy({ title: 'X', what: 'boh', days: 1 }), TypeError); assert.throws(() => purchaseAlertCopy({ title: '', what: 'return', days: 1 }), TypeError);
});

test('Agenda, Home, avviso della sera e calendario', () => {
  const late = buy({ id: 'l', title: 'Lampada', arrives_on: '2027-01-08' }), purchases = [waiting, open, refund, late, { ...open, id: 'k', kept_on: TODAY }], tr = (key, params) => translate('it', key, params);
  assert.deepEqual(purchaseEvents(purchases, TODAY, '2027-01-31', TODAY).map(e => [e.sub, e.date, e.cents]), [['waiting', '2027-01-12', null], ['open', '2027-01-14', null], ['refund', '2027-01-19', 8000]]);
  const items = agendaItems({ purchases }, { from: TODAY, to: '2027-01-31', today: TODAY });
  assert.deepEqual(items.map(i => [agendaTitle(i, tr), i.late, i.tab]), [['In arrivo: Lampada', true, 'purchases'], ['In arrivo: Scarpe', false, 'purchases'], ['Ultimo giorno per il reso: Scarpe', false, 'purchases'], ['Rimborso atteso: Scarpe', false, 'purchases']]);
  assert.equal(agendaExtra(items[1], tr), 'Negozio');
  assert.deepEqual(homeToday({ purchases }, TODAY).map(i => [i.group, i.sub, i.title]), [['late', 'waiting', 'Lampada'], ['tomorrow', 'waiting', 'Scarpe'], ['soon', 'open', 'Scarpe']]);
  assert.match(eveningCopy(eveningItems({ purchases }, TODAY)).body, /In arrivo: Scarpe \(Negozio\)/);
  assert.match(calendarText([], undefined, 'it', [], [], [{ uid: 'agenda-x', date: items[2].date, key: 'event', params: { agenda: items[2] } }]), /SUMMARY:.*Ultimo giorno per il reso: Scarpe/);
});

test('la spedizione è un collegamento solo se è un indirizzo web', () => {
  assert.equal(trackingLink('https://corriere.example/x?id=1'), 'https://corriere.example/x?id=1');
  for (const text of ['AB123', 'javascript:alert(1)', 'https://', 'http://a b', '', null]) assert.equal(trackingLink(text), null, String(text));
});

test('collegato a backup, cestino, ricerca, notifiche e lavoro giornaliero', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs', 'lib/search.mjs']) assert.match(read(path), /'home_purchases'/, path);
  assert.match(read('lib/push-preferences.mjs'), /purchase:'push_purchases'/); assert.match(read('app/HomeExtra.jsx'), /'push_purchases'/); assert.match(read('lib/daily-jobs.mjs'), /processPurchaseAlerts\(admin,today/);
  for (const lang of Object.keys(TRANSLATIONS)) for (const key of ['nav.purchases', 'news.item.purchases', 'extra.alerts.purchases', 'undo.kind.home_purchases', 'history.table.home_purchases', 'agenda.kind.purchase']) assert.ok(TRANSLATIONS[lang][key], lang + key);
});
