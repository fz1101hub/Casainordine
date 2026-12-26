// Abbonamenti (26 dicembre 2026; migrate_v107).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextCharge, normalizeSubscription, pendingSubscriptions, renewalFrom, subscriptionEvents, subscriptionSummary, yearlyCents } from '../lib/subscriptions.mjs';
import { subscriptionAlertCopy } from '../lib/subscription-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { agendaTitle } from '../lib/agenda-text.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { TRANSLATIONS, translate } from '../lib/i18n.mjs';

const TODAY = '2027-02-10', tr = (key, params) => translate('it', key, params);
const s = extra => ({ id: 's', name: 'Cinema', category: 'video', price_cents: 1000, every_months: 1, renews_on: '2027-01-31', trial_until: null, notice_days: 1, remind_days: null, usage: 'often', who: '', cancelled_on: null, ...extra });

test('il prossimo rinnovo: anche a fine mese, anche da una data vecchia o futura', () => {
  assert.deepEqual(['2027-02-01', '2027-02-28', '2027-03-01', '2028-02-10', '2026-12-31'].map(d => renewalFrom(s(), d)), ['2027-02-28', '2027-02-28', '2027-03-31', '2028-02-29', '2026-12-31']);
  assert.equal(renewalFrom(s({ every_months: 12, renews_on: '2020-02-29' }), TODAY), '2027-02-28'); assert.equal(renewalFrom(s({ every_months: 12, renews_on: '2027-02-10' }), TODAY), TODAY); assert.equal(renewalFrom(s({ every_months: 24, renews_on: '2027-02-09' }), TODAY), '2029-02-09'); assert.equal(renewalFrom(s({ renews_on: '' }), TODAY), null);
  assert.deepEqual([1, 3, 12, 24].map(m => yearlyCents(s({ every_months: m }))), [12000, 4000, 1000, 500]);
});

test('la prossima volta che si paga e l\'ultimo giorno per disdire', () => {
  assert.deepEqual(nextCharge(s({ notice_days: 30, every_months: 12, renews_on: '2026-04-01' }), TODAY), { what: 'renewal', date: '2027-04-01', deadline: '2027-03-02' });
  assert.deepEqual(nextCharge(s({ trial_until: '2027-02-14', renews_on: '2027-02-14' }), TODAY), { what: 'trial', date: '2027-02-14', deadline: '2027-02-13' }); assert.equal(nextCharge(s({ cancelled_on: '2027-01-01' }), TODAY), null);
});

test('quanto costano, quali si usano poco, quanto non si spende più', () => {
  const rows = [s({ id: 'a', price_cents: 1000 }), s({ id: 'b', name: 'Palestra', category: 'fitness', price_cents: 36000, every_months: 12, usage: 'rarely' }), s({ id: 'c', name: 'Prova', price_cents: 0, usage: 'rarely' }), s({ id: 'd', name: 'Musica', cancelled_on: '2026-12-01' }), s({ id: 'e', name: 'Vecchio', cancelled_on: '2025-12-01' })];
  const r = subscriptionSummary(rows, TODAY); assert.deepEqual([r.active.map(x => x.id), r.cancelled.map(x => x.id), r.yearly, r.monthly, r.rare.map(x => x.id), r.rareCents, r.saved], [['b', 'a', 'c'], ['d', 'e'], 48000, 4000, ['b'], 36000, 12000]);
  assert.deepEqual(r.categories, [{ id: 'fitness', cents: 36000 }, { id: 'video', cents: 12000 }]);
});

test('Agenda e Home: quelli di ogni mese solo se si vuole l\'avviso, la prova gratuita sempre', () => {
  const rows = [s({ id: 'm' }), s({ id: 'r', name: 'Musica', remind_days: 3, renews_on: '2027-01-12' }), s({ id: 'y', name: 'Foto', every_months: 12, renews_on: '2027-02-15', trial_until: '2027-02-15' }), s({ id: 'x', every_months: 12, renews_on: '2027-02-20', cancelled_on: '2027-02-01' })];
  assert.deepEqual(subscriptionEvents(rows, TODAY, '2027-04-30').map(e => [e.title, e.date, e.sub]), [['Musica', '2027-02-12', 'renewal'], ['Musica', '2027-03-12', 'renewal'], ['Musica', '2027-04-12', 'renewal'], ['Foto', '2027-02-15', 'trial']], 'il giorno in cui finisce la prova non è anche un rinnovo');
  const items = agendaItems({ subscriptions: rows }, { from: TODAY, to: '2027-02-28', today: TODAY }); assert.deepEqual(items.map(i => [agendaTitle(i, tr), i.cents, i.tab]), [['Si rinnova: Musica', 1000, 'contracts'], ['Finisce la prova gratuita: Foto', 1000, 'contracts']]);
  assert.deepEqual(homeToday({ subscriptions: rows }, TODAY).map(i => i.group), ['soon', 'soon']);
});

test('avvisi: contati dall\'ultimo giorno per disdire', () => {
  const on = (row, today) => pendingSubscriptions([row], today).map(e => [e.what, e.date, e.event_date, e.days]);
  const yearly = s({ every_months: 12, renews_on: '2026-04-01', notice_days: 30, remind_days: 7 });
  assert.deepEqual(['2027-02-22', '2027-02-23', '2027-03-01', '2027-03-02', '2027-03-03'].map(d => on(yearly, d)), [[], [['renewal', '2027-04-01', '2027-02-23', 7]], [['renewal', '2027-04-01', '2027-03-02', 1]], [['renewal', '2027-04-01', '2027-03-02', 0]], []], 'passato l\'ultimo giorno non serve più');
  const trial = s({ trial_until: '2027-02-14', renews_on: '2027-02-14' }); assert.deepEqual([on(trial, '2027-02-09'), on(trial, TODAY), on(trial, '2027-02-12')], [[], [['trial', '2027-02-14', TODAY, 3]], [['trial', '2027-02-14', '2027-02-13', 1]]], 'la prova gratuita si ricorda anche senza chiederlo');
  assert.deepEqual([on(s(), '2027-02-27'), on(s({ remind_days: 3, cancelled_on: TODAY }), '2027-02-27')], [[], []]);
  assert.deepEqual(on(s({ notice_days: 40, remind_days: 7 }), TODAY), [], 'preavviso più lungo del periodo: non si inventa niente');
});

test('testi degli avvisi in tutte le lingue', () => {
  assert.deepEqual(subscriptionAlertCopy({ name: 'Foto', what: 'trial', date: '2027-02-14', deadline: '2027-02-13', days: 1, price_cents: 2999 }).body.replace(/\s/g, ' '), 'Costa 29,99 € · Domani è l\'ultimo giorno per disdire');
  for (const lang of Object.keys(TRANSLATIONS)) for (const what of ['trial', 'renewal']) for (const days of [0, 1, 7]) { const c = subscriptionAlertCopy({ name: 'X', what, date: TODAY, deadline: TODAY, days, price_cents: 0 }, lang); assert.ok(c.title.includes('X') && c.body && !/server\.|\{/.test(c.title + c.body), lang + what + days); }
  assert.throws(() => subscriptionAlertCopy({ name: 'X', what: 'boh', days: 1 }), TypeError);
});

test('controlli prima di salvare', () => {
  const check = form => normalizeSubscription({ name: 'Cinema', category: 'video', price: '12.99', every_months: 1, renews_on: TODAY, notice_days: 1, remind_days: '', usage: 'often', ...form });
  assert.deepEqual([check().value.price_cents, check().value.remind_days, check({ remind_days: 7 }).value.remind_days, check({ price: '0' }).value.price_cents, check({ link: 'https://esempio.it/account' }).value.link], [1299, null, 7, 0, 'https://esempio.it/account']);
  assert.deepEqual([check({ name: ' ' }), check({ price: '' }), check({ price: '-1' }), check({ renews_on: '2027-02-30' }), check({ trial_until: 'x' }), check({ link: 'http://esempio.it' }), check({ link: 'javascript:alert(1)' }), check({ payment: 'carta 4111 1111 1111 1111' }), check({ notes: '4111-1111-1111-1111' })].map(r => r.error?.replace('subs.error.', '')), ['name', 'price', 'price', 'date', 'date', 'link', 'link', 'card', 'card']);
  assert.equal(check({ payment: 'carta di Anna, finisce con 1111' }).error, undefined);
});

test('collegati a backup, cestino, ricerca, notifiche e lavoro giornaliero', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['lib/backup-tables.mjs', 'lib/backup-restore.mjs', 'lib/undo.mjs', 'lib/history-filter.mjs', 'lib/search.mjs', 'app/api/calendar/[token]/route.js']) assert.match(read(path), /'home_subscriptions'/, path);
  assert.match(read('lib/push-preferences.mjs'), /subscription:'push_subscriptions'/); assert.match(read('app/HomeExtra.jsx'), /'push_subscriptions'/); assert.match(read('lib/daily-jobs.mjs'), /processSubscriptionAlerts\(admin,today/);
});
