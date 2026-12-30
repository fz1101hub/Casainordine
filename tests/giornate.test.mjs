// Quando stendere, via una cosa al giorno, riparare o ricomprare (30 dicembre 2026, giro 28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { airing, bestForHeavy, clock, drying, laundryDay, laundryDays } from '../lib/laundry.mjs';
import { DECLUTTER_ZONES, declutterLists, declutterStats, isRipe, normalizeThing, readPrice, zoneOf } from '../lib/declutter.mjs';
import { ageOf, compareRepair, lifeOf, normalizeRepair } from '../lib/repair-choice.mjs';
import { hourlyUrl, parseHours } from '../lib/weather.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const TODAY = '2026-12-30', it = TRANSLATIONS.it;
const day = (date, make) => Array.from({ length: 24 }, (_, hour) => ({ date, hour, temp: 20, humidity: 50, rain: 0, chance: 0, wind: 10, ...make?.(hour) }));

test('stendere: d’estate si asciuga in fretta, d’inverno umido no, con la pioggia nemmeno', () => {
  assert.ok(drying({ temp: 28, humidity: 45, wind: 15 }) > 3); assert.ok(drying({ temp: 8, humidity: 80, wind: 5 }) < 0.4); assert.equal(drying({ temp: 10, humidity: 100, wind: 40 }), 0);
  const summer = laundryDay('2026-07-10', day('2026-07-10', () => ({ temp: 28, humidity: 45, wind: 15 }))); assert.equal(summer.level, 'great'); assert.equal(summer.window.from, 8); assert.ok(summer.heavy);
  const winter = laundryDay(TODAY, day(TODAY, () => ({ temp: 6, humidity: 90, wind: 3 }))); assert.equal(winter.level, 'no'); assert.equal(winter.why, 'damp'); const rain = laundryDay(TODAY, day(TODAY, () => ({ rain: 1 }))); assert.deepEqual([rain.level, rain.why, rain.heavy], ['no', 'rain', null]);
});
test('stendere: si finisce prima della pioggia, mai a cavallo; oggi solo da adesso in poi', () => {
  const wetAt = hour => ({ rain: hour >= 14 ? 2 : 0, temp: 22, humidity: 45, wind: 12 }), d = laundryDay('2026-05-10', day('2026-05-10', wetAt)); assert.ok(d.window.until <= 14); assert.equal(d.rainAt, 14); assert.equal(laundryDay('2026-05-10', day('2026-05-10', wetAt), 13).level, 'no');
  const morning = laundryDay('2026-05-10', day('2026-05-10', hour => ({ rain: hour < 12 ? 1 : 0, temp: 22, humidity: 45, wind: 12 }))); assert.equal(morning.window.from, 12); assert.equal(laundryDay(TODAY, day(TODAY), 17), null, 'sera d’inverno: si guarda domani');
  const days = laundryDays([...day('2026-05-09'), ...day('2026-05-10', () => ({ temp: 14, humidity: 70 })), ...day('2026-05-11', () => ({ temp: 26, humidity: 40, wind: 20 }))], '2026-05-10', 9); assert.deepEqual(days.map(x => x.date), ['2026-05-10', '2026-05-11']); assert.equal(bestForHeavy(days).date, '2026-05-11'); assert.equal(bestForHeavy([]), null); assert.equal(clock(8), '08:00');
});
test('finestre: col caldo nelle ore fresche, col freddo in quelle tiepide, mai con la pioggia', () => {
  const wave = (low, high) => hour => ({ temp: low + (high - low) * Math.max(0, Math.sin((hour - 6) / 16 * Math.PI)) }); assert.deepEqual(airing('2026-07-10', day('2026-07-10', wave(19, 33))), { kind: 'cool', hour: 5, temp: 19 }); const cold = airing(TODAY, day(TODAY, wave(2, 10))); assert.equal(cold.kind, 'warm'); assert.equal(cold.hour, 14); assert.equal(airing(TODAY, day(TODAY, () => ({ rain: 1 }))), null);
});
test('previsioni ora per ora: indirizzo e lettura, righe storte scartate', () => {
  const url = new URL(hourlyUrl({ lat: 45.46, lon: 9.19 })); assert.equal(url.hostname, 'api.open-meteo.com'); assert.match(url.searchParams.get('hourly'), /relative_humidity_2m/);
  assert.deepEqual(parseHours({ hourly: { time: ['2026-12-30T10:00', '2026-12-30T11:00', 'x'], temperature_2m: [8, null, 3], relative_humidity_2m: [70, 60, 50], precipitation: [0, 0, 0], precipitation_probability: [null, 5, 5], wind_speed_10m: [12, 3, 3] } }), [{ date: '2026-12-30', hour: 10, temp: 8, humidity: 70, rain: 0, chance: 0, wind: 12 }]); assert.deepEqual(parseHours({}), []);
});
test('via una cosa: un posto al giorno, uguale per tutti, e tutti con il loro testo', () => {
  assert.equal(zoneOf(TODAY), zoneOf(TODAY)); assert.notEqual(zoneOf(TODAY), zoneOf('2026-12-31')); assert.equal(zoneOf(TODAY, 1), zoneOf('2026-12-31')); assert.equal(new Set(DECLUTTER_ZONES.map((_, i) => zoneOf(TODAY, i))).size, DECLUTTER_ZONES.length); for (const z of DECLUTTER_ZONES) assert.ok(it[`declutter.zone.${z}`] && it[`declutter.zoneHint.${z}`], z);
});
test('via una cosa: liste, conto e ricavi; in forse matura con la data o dopo sei mesi', () => {
  const r = (title, more) => ({ id: title, title, way: 'give', state: 'todo', created_at: '2026-12-01T10:00:00Z', ...more }), rows = [r('A', { way: 'undecided', review_on: '2027-02-01' }), r('B', { way: 'undecided', review_on: '2026-12-30' }), r('C', { way: 'sell', state: 'listed' }), r('D'), r('E', { state: 'gone', gone_on: TODAY, got_cents: 6000 }), r('F', { state: 'gone', gone_on: '2026-03-01', got_cents: 1550 }), r('G', { state: 'gone', gone_on: '2025-03-01', got_cents: 900 })];
  const l = declutterLists(rows, TODAY); assert.deepEqual([l.doubt, l.leaving, l.gone].map(x => x.map(y => y.id).join('')), ['BA', 'CD', 'EFG']); assert.deepEqual(declutterStats(rows, TODAY), { today: 1, week: 1, month: 1, year: 2, cents: 7550 });
  assert.ok(isRipe({ way: 'undecided', state: 'todo', created_at: '2026-05-01' }, TODAY)); assert.ok(!isRipe({ way: 'undecided', state: 'todo', created_at: '2026-11-01' }, TODAY)); assert.ok(!isRipe({ way: 'give', state: 'todo', review_on: '2020-01-01' }, TODAY));
  assert.equal(normalizeThing({ title: '' }).error, 'declutter.error.title'); assert.equal(normalizeThing({ title: 'X', way: 'sell', ask: '-3' }).error, 'declutter.error.price'); assert.equal(normalizeThing({ title: 'X', way: 'undecided', review_on: '2026-02-30' }).error, 'declutter.error.date'); assert.deepEqual(normalizeThing({ title: ' X ', way: 'give', ask: '20', review_on: '2027-01-01' }).value, { title: 'X', place: '', way: 'give', ask_cents: null, where_to: '', notes: '', review_on: null }); assert.equal(readPrice('12,5').value, 1250); assert.equal(readPrice('').value, null); assert.equal(readPrice('x').error, 'declutter.error.price');
});
test('riparare o ricomprare: quanto costa ogni anno, anche con i consumi', () => {
  const row = more => ({ title: 'Lavatrice', age_years: 4, life_years: 10, repair_cents: 12000, new_cents: 50000, old_year_cents: null, new_year_cents: null, ...more }); assert.equal(lifeOf('Lavatrice'), 10);
  const young = compareRepair(row()); assert.deepEqual([young.verdict, young.repairYear, young.newYear, young.left, young.half], ['repair', 2000, 5000, 6, false]);
  const old = compareRepair(row({ age_years: 11, repair_cents: 26000 })); assert.deepEqual([old.verdict, old.left, old.half], ['buy', 2, true]); assert.equal(compareRepair(row({ age_years: 11, repair_cents: 10000 })).verdict, 'close');
  assert.equal(compareRepair(row({ old_year_cents: 12000, new_year_cents: 4000 })).verdict, 'buy', 'consuma troppo'); assert.equal(compareRepair(row({ old_year_cents: 12000 })).running, false, 'un consumo solo non si conta'); assert.equal(compareRepair(row({ age_years: null, life_years: null })).ageKnown, false);
  assert.equal(ageOf('2016-12-30', TODAY), 10); assert.equal(ageOf('2027-01-01', TODAY), null); assert.equal(normalizeRepair({ title: 'X', repair: '10' }).error, 'repair.error.prices'); assert.equal(normalizeRepair({ title: 'X', repair: '10', fresh: '20', life_years: '0' }).error, 'repair.error.life'); const v = normalizeRepair({ title: ' X ', repair: '180', fresh: '520,5', age_years: '9,5', life_years: '' }).value; assert.deepEqual([v.repair_cents, v.new_cents, v.age_years, v.life_years, v.old_year_cents], [18000, 52050, 9.5, null, null]);
});
