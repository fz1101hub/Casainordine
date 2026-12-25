import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CODE_FORMATS, barcodeBars, barcodeModules, checkDigit, guessFormat, normalizeCode, validCode } from '../lib/barcode.mjs';
import { CARD_LIMITS, balanceOf, cardEvents, cardGroups, cardState, normalizeCard, normalizeUse, pendingCards } from '../lib/cards.mjs';
import { voucherAlertCopy } from '../lib/voucher-alerts.mjs';
import { agendaItems } from '../lib/agenda.mjs';
import { homeToday } from '../lib/home-today.mjs';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const TODAY = '2027-01-11';
// Moduli controllati uno per uno con un lettore indipendente (ZXing), insieme ad altri 1100 codici a caso.
const KNOWN = [
  ['ean13', '4006381333931', '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101'],
  ['ean8', '96385074', '1010001011010111101111010110111010101001110111001010001001011100101'],
  ['upca', '036000291452', '10100011010111101010111100011010001101000110101010110110011101001100110101110010011101101100101'],
  ['code128', 'CASA-2027', '11010010000100010001101010001100011011101000101000110001001101110011001110010100111011001100111001011101101110101111000101100011101011'],
  ['code128', '12345', '1101001000010011100110101110111101110110111010111011000110111011101100011101011'],
  ['code39', 'RSSMRA85T10A562S', '10001011101110101110101011100010101110101110001010111010111000101110111010100010111010101110001011101010001011101110100010111010111010001110101010101110111000101110100010101110101000111011101011101010001011101110100011101010101110001110101010111000101011101011101011100010100010111011101']];

test('codici a barre: gli stessi moduli che un lettore vero ha riconosciuto', () => {
  for (const [format, code, modules] of KNOWN) assert.equal(barcodeModules(code, format), modules, `${format} ${code}`);
  assert.deepEqual([barcodeModules('4006381333931', 'ean13').length, barcodeModules('96385074', 'ean8').length], [95, 67]);
  assert.equal(barcodeModules('ciao', 'qr'), '', 'il QR lo disegna la libreria');
  assert.deepEqual(barcodeBars('1101000'), [[0, 2], [3, 1]]);
});

test('cifra di controllo, codici sbagliati, tipo dal numero', () => {
  assert.equal(checkDigit('400638133393'), '1'); assert.equal(checkDigit('9638507'), '4');
  assert.equal(validCode('4006381333932', 'ean13'), false); assert.equal(barcodeModules('4006381333932', 'ean13'), '');
  assert.deepEqual(['4006381333931', '96385074', '036000291452', 'A-123', '4006381333932', 'è'].map(guessFormat), ['ean13', 'ean8', 'upca', 'code128', 'code128', 'qr']);
  assert.equal(guessFormat('4 006381 333931'), 'ean13', 'con gli spazi della tessera');
  assert.equal(normalizeCode('4 006381-333931', 'ean13'), '4006381333931'); assert.equal(normalizeCode(' rssmra ', 'code39'), 'RSSMRA');
  assert.equal(validCode('A+B', 'code39'), false); assert.equal(validCode('x'.repeat(49), 'code128'), false); assert.equal(validCode('', 'qr'), false);
});

const gift = { id: 'g', kind: 'gift', title: 'Libreria', amount_cents: 5000, expires_on: '2027-01-20', remind_days: 7, used_on: null };
const card = more => ({ id: 'x', kind: 'voucher', title: 'Sconto', amount_cents: null, expires_on: null, remind_days: 14, used_on: null, ...more });
const uses = [{ card_id: 'g', amount_cents: 3000 }, { card_id: 'altro', amount_cents: 9999 }];

test('saldo e stato', () => {
  assert.equal(balanceOf(gift, uses), 2000); assert.equal(balanceOf(card({}), uses), null);
  assert.deepEqual([gift, { ...gift, amount_cents: 3000 }, { ...gift, expires_on: '2027-01-10' }, { ...gift, expires_on: '2027-06-01' }, card({}), card({ used_on: TODAY })].map(c => cardState(c, uses, TODAY)), ['soon', 'used', 'expired', 'ok', 'ok', 'used']);
  const g = cardGroups([card({ id: 'a', expires_on: '2027-03-01' }), gift, card({ id: 'b' }), card({ id: 'l', kind: 'loyalty', title: 'Zeta' }), card({ id: 'm', kind: 'loyalty', title: 'Alfa' }), card({ id: 'u', used_on: TODAY })], uses, TODAY);
  assert.deepEqual([g.loyalty, g.vouchers, g.closed].map(list => list.map(c => c.id)), [['m', 'l'], ['g', 'a', 'b'], ['u']]);
});

test('Agenda, «Oggi in casa» e avvisi: solo quello che si può ancora usare', () => {
  const cards = [gift, { ...gift, id: 'z', amount_cents: 1 }, card({ id: 'v', expires_on: '2027-01-15' }), card({ id: 'u', expires_on: '2027-01-15', used_on: TODAY })], spent = [...uses, { card_id: 'z', amount_cents: 1 }];
  assert.deepEqual(cardEvents(cards, spent, TODAY, '2027-01-31').map(e => [e.id, e.cents]), [['v', null], ['g', 2000]]);
  assert.deepEqual(agendaItems({ cards, cardUses: spent }, { from: TODAY, to: '2027-01-31', today: TODAY }).map(i => [i.kind, i.tab, i.title]), [['voucher', 'cards', 'Sconto'], ['voucher', 'cards', 'Libreria']]);
  assert.deepEqual(homeToday({ cards, cardUses: spent }, TODAY).map(i => i.title), ['Sconto'], 'entro sette giorni');
  const on = day => pendingCards(cards, spent, day).map(p => [p.card.id, p.event_date, p.days]);
  assert.deepEqual(on('2027-01-12'), [['v', '2027-01-15', 3]], 'inserito tardi: si avvisa subito'); assert.deepEqual(on('2027-01-14'), [['g', '2027-01-20', 6], ['v', '2027-01-14', 1]]);
  assert.deepEqual(on('2027-01-21'), []); assert.deepEqual(pendingCards([card({ expires_on: TODAY, remind_days: null })], [], TODAY), []);
  assert.deepEqual(voucherAlertCopy({ kind: 'gift', title: 'Libreria', expires_on: '2027-01-12', days: 1, cents: 2000 }).title, 'Scade domani: Libreria');
  assert.match(voucherAlertCopy({ kind: 'gift', title: 'Libreria', expires_on: '2027-01-12', days: 1, cents: 2000 }).body, /^Carta regalo · restano 20,00\s€$/);
  for (const lang of Object.keys(TRANSLATIONS)) for (const kind of ['loyalty', 'gift', 'voucher']) for (const days of [0, 1, 9]) { const c = voucherAlertCopy({ kind, title: 'X', expires_on: TODAY, days, cents: 100 }, lang); assert.ok(c.title.includes('X') && !/server\.|\{/.test(c.title + c.body), lang + kind); }
  assert.throws(() => voucherAlertCopy({ kind: 'boh', title: 'X', days: 1 }), TypeError);
});

test('controlli prima di salvare', () => {
  assert.equal(normalizeCard({ kind: 'loyalty', title: 'S' }).error, 'cards.error.title');
  const loyalty = normalizeCard({ kind: 'loyalty', title: 'Spesa', code: '4 006381 333931', amount: '10', remind_days: '14' }).value;
  assert.deepEqual([loyalty.code, loyalty.code_format, loyalty.amount_cents], ['4006381333931', 'ean13', null]);
  assert.equal(normalizeCard({ kind: 'loyalty', title: 'Spesa', code: '4006381333932', code_format: 'ean13' }).error, 'cards.error.code.digits');
  assert.equal(normalizeCard({ kind: 'loyalty', title: 'Spesa', code: 'perché', code_format: 'code128' }).error, 'cards.error.code.text');
  assert.deepEqual([normalizeCard({ kind: 'voucher', title: 'Sconto' }).value.code, normalizeCard({ kind: 'voucher', title: 'Sconto' }).value.code_format], ['', null]);
  assert.equal(normalizeCard({ kind: 'gift', title: 'Libri' }).error, 'cards.error.amount');
  assert.equal(normalizeCard({ kind: 'gift', title: 'Libri', amount: '50,00' }).value.amount_cents, 5000); assert.equal(normalizeCard({ kind: 'gift', title: 'Libri', amount: 19.99 }).value.amount_cents, 1999);
  assert.equal(normalizeCard({ kind: 'gift', title: 'Libri', amount: '-3' }).error, 'cards.error.amount');
  assert.equal(normalizeCard({ kind: 'voucher', title: 'Sconto', expires_on: '2027-02-30' }).error, 'cards.error.date');
  const u = (form, balance = 2000) => normalizeUse(form, { balance, today: TODAY });
  assert.equal(u({ amount: '20,01' }).error, 'cards.error.balance'); assert.equal(u({ amount: '' }).error, 'cards.error.use'); assert.equal(u({ amount: '5', on_date: '2027-01-12' }).error, 'cards.error.useDate');
  assert.deepEqual(u({ amount: '20', on_date: TODAY }).value, { amount_cents: 2000, on_date: TODAY, note: '' });
});

test('collegamenti e limiti', () => {
  const sql = read('supabase/migrate_v95_tessere_buoni.sql');
  for (const f of CODE_FORMATS) assert.ok(sql.includes(`'${f}'`), f);
  assert.ok(sql.includes(`n >= ${CARD_LIMITS.perSpace} `) && sql.includes(`n >= ${CARD_LIMITS.uses} `));
  assert.match(read('lib/daily-jobs.mjs'), /await processVoucherAlerts\(admin,today,counts,/);
  assert.match(read('app/Cards.jsx'), /background: 'white', color: 'black'/, 'leggibile alla cassa anche con il tema scuro');
});
