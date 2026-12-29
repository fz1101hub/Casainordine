// Il foglio dei turni da una foto o da un PDF (lib/sheet-image.mjs, lib/roster-sheet.mjs). La lettura vera delle lettere si prova
// nel browser (scripts/prove-turni-da-foto.mjs): qui un foglio disegnato a mano, con una barra spessa o sottile per ogni bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cellImage, evenBands, findTable, homography, quarter, straighten, warp } from '../lib/sheet-image.mjs';
import { firstDay, gridFromWords, guessRow, once, readRow, sheetMonth, slotFrom, tableFromPhoto, typeOf, usualKind } from '../lib/roster-sheet.mjs';

const CODES = ['', 'M', 'P', 'N', 'S', 'R'], NAMES = ['BIANCHI LAURA', 'ROSSI ANNA', 'VERDI LUCA'], W = 1640, H = 420, X = 150, UNIT = 44, Y = 90, ROW = 40;
// Un foglio con la riga dei giorni e tre persone: ogni casella è un numero scritto con cinque barre (spessa 1, sottile 0).
function sheet(days = 31) {
  const data = new Uint8ClampedArray(W * H).fill(240), rect = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data[j * W + i] = 25; }, right = X + days * UNIT;
  for (let r = 0; r <= 4; r++) rect(40, Y + r * ROW, right - 40 + 2, 2); rect(40, Y, 2, 4 * ROW); for (let d = 0; d <= days; d++) rect(X + d * UNIT, Y, 2, 4 * ROW);
  const write = (n, x, y) => { let at = x; for (let b = 4; b >= 0; b--) { const w = n >> b & 1 ? 5 : 2; rect(at, y, w, 18); at += 7; } };
  for (let d = 0; d < days; d++) { write(d + 1, X + d * UNIT + 6, Y + 11); for (let r = 0; r < 3; r++) write((d + r) % 5 + 1, X + d * UNIT + 6, Y + (r + 1) * ROW + 11); } for (let r = 0; r < 3; r++) rect(60, Y + (r + 1) * ROW + 14, 60, 12);
  return { data, width: W, height: H };
}
// Il lettore finto: conta le barre e la loro larghezza.
const reader = () => { let line = 0; return async (image, { chars, line: name, block }) => {
  if (block) return 'Turni giugno 2027'; if (name) return `${line + 1} ${NAMES[line++ % 3]}`;
  const { data, width, height } = image, columns = Array.from({ length: width }, (_, x) => { let n = 0; for (let y = 0; y < height; y++) if (data[y * width + x] < 128) n++; return n > height * 0.35; }), runs = []; for (let x = 0; x < width;) { if (!columns[x]) { x++; continue; } let e = x; while (e < width && columns[e]) e++; runs.push(e - x); x = e; }
  const bits = runs.map(w => (w >= 7 ? 1 : 0)), numbers = []; for (let i = 0; i + 5 <= bits.length; i += 5) numbers.push(parseInt(bits.slice(i, i + 5).join(''), 2)); return numbers.map(n => (/^\d+$/.test(chars) ? String(n) : CODES[n] || '?')).join('');
}; };
const tilt = (image, degrees) => { const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (x, y) => [c * (x - W / 2) - s * (y - H / 2) + W / 2, s * (x - W / 2) + c * (y - H / 2) + H / 2]; return warp(image, homography([[0, 0], [W, 0], [W, H], [0, H]], [at(0, 0), at(W, 0), at(W, H), at(0, H)]), W, H); };
const want = row => Object.fromEntries(Array.from({ length: 31 }, (_, d) => [d + 1, CODES[(d + row) % 5 + 1]]));

test('la tabella di un foglio dritto: righe, giorni, nomi', () => {
  const table = findTable(sheet()); assert.equal(table.days.length, 31); assert.equal(table.rows.length, 4); assert.ok(Math.abs(table.left - 40) < 4); assert.equal(findTable({ data: new Uint8ClampedArray(W * H).fill(240), width: W, height: H }), null, 'un foglio bianco');
  assert.equal(cellImage(sheet(), [X, X + UNIT], [20, 60]), null, 'una casella vuota'); assert.equal(evenBands([0, 10, 20, 30]).length, 0, 'troppo poche'); assert.equal(evenBands([0, ...Array.from({ length: 24 }, (_, i) => 100 + i * 20).filter(x => x !== 200), 700]).length, 23, 'una riga persa si rimette');
});
test('storto, girato di lato, in prospettiva: le stesse sigle', async () => {
  const skew = image => warp(image, homography([[0, 0], [W, 0], [W, H], [0, H]], [[-30, -12], [W + 40, 14], [W - 30, H + 6], [26, H + 20]]), W, H);
  for (const [name, image] of [['dritto', sheet()], ['storto', tilt(sheet(), 2.2)], ['dall\'altra parte', tilt(sheet(), -1.4)], ['di lato', quarter(sheet())], ['in prospettiva', skew(sheet())]]) { const table = await tableFromPhoto(image, reader()); assert.ok(table, name); assert.deepEqual(table.rows.map(r => r.name), NAMES, name); assert.deepEqual(await table.cells(1), want(1), name); assert.equal(sheetMonth(table.title, '2026-01'), '2027-06'); const picture = table.picture(1); assert.ok(picture.width > 900 && picture.height > 60, `${name}: la riga da guardare`); }
  assert.equal(await tableFromPhoto({ data: new Uint8ClampedArray(W * H).fill(240), width: W, height: H }, reader()), null); assert.equal(straighten(sheet()).width, W, 'già dritto: resta com\'è');
});
test('il mese scritto sul foglio, nelle lingue dell\'app', () => {
  assert.equal(sheetMonth('U.O. MEDICINA - TURNI GIUGNO 2027', '2026-12'), '2027-06'); assert.equal(sheetMonth('Dienstplan März 2027', '2026-12'), '2027-03'); assert.equal(sheetMonth('planning août', '2027-07'), '2027-08'); assert.equal(sheetMonth('periodo 06/2027', '2026-12'), '2027-06'); assert.equal(sheetMonth('Marzorati Paolo', '2026-12'), '', 'un cognome non è un mese'); assert.equal(sheetMonth('', '2026-12'), '');
});
test('da che giorno comincia, la lettura doppia, la riga di chi carica', () => {
  assert.equal(firstDay(['1', '2', '8', '4', '5', '6', '1', '8']), 1, 'due letture sbagliate non contano'); assert.equal(firstDay(['', '1L', '2M', '3M', '4G', '5V']), 0, 'una colonna prima'); assert.equal(firstDay(['M', 'P', 'N', '3', '9']), null); assert.equal(once('MM'), 'M'); assert.equal(once('SNSN'), 'SN'); assert.equal(once('MP'), null); assert.equal(once(''), null);
  const rows = [{ name: 'BIANCHI LAURA' }, { name: 'R0SSI ANNA' }, { name: 'FERRARI ANNA' }]; assert.equal(guessRow(rows, 'Laura'), 0); assert.equal(guessRow(rows, 'Anna'), -1, 'due Anna: sceglie la persona'); assert.equal(guessRow(rows, 'Anna Ferrari'), 2); assert.equal(guessRow([{ name: 'FERRARl ANNA' }, { name: 'ROSSI ANNA' }], 'anna ferrari'), 0, 'una lettera letta male'); assert.equal(guessRow(rows, 'Pia'), -1); assert.equal(guessRow([{ name: '' }], 'Pia'), 0);
});
const line = (y, words) => words.map(([text, x]) => ({ text, x0: x - 4, x1: x + 4, y, h: 9 }));
test('un PDF: la riga dei giorni dice dove sta ogni colonna', () => {
  const x = d => 150 + d * 20, days = Array.from({ length: 30 }, (_, i) => [String(i + 1), x(i + 1)]), week = Array.from({ length: 30 }, (_, i) => ['MMGVSDL'[i % 7], x(i + 1)]), shifts = k => Array.from({ length: 30 }, (_, i) => ['MPNSR'[(i + k) % 5], x(i + 1)]).filter(([, at]) => k || at !== x(3));
  const grid = gridFromWords([...line(10, [['Turni', 40], ['2027', 80]]), ...line(40, [['Nome', 40], ...days]), ...line(50, week), ...line(64, [['BIANCHI', 40], ['LAURA', 90], ...shifts(0), ['152', x(31) + 20]]), ...line(80, [['ROSSI', 40], ['ANNA', 90], ...shifts(1)])]);
  assert.deepEqual(grid.rows.map(r => r.name), ['BIANCHI LAURA', 'ROSSI ANNA']); assert.equal(grid.rows[0].cells[1], 'M'); assert.equal(grid.rows[0].cells[3], undefined, 'una casella vuota resta vuota'); assert.equal(grid.rows[0].cells[31], undefined, 'il totale delle ore non è un giorno'); assert.equal(grid.rows[1].cells[30], 'M'); assert.equal(gridFromWords([]), null); assert.equal(gridFromWords(line(10, [['Bolletta', 20], ['luce', 60]])), null);
});
test('un foglio personale: un giorno per riga', () => {
  const words = Array.from({ length: 12 }, (_, i) => line(20 + i * 14, [[`${i + 1}`, 20], [['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'][i % 7], 50], ...(i === 5 ? [] : [[i % 2 ? 'M' : '14-22', 90]])])).flat(), grid = gridFromWords(words); assert.equal(grid.rows.length, 1); assert.equal(grid.rows[0].cells[1], '14-22'); assert.equal(grid.rows[0].cells[2], 'M'); assert.equal(grid.rows[0].cells[6], undefined);
});
test('dalle caselle alle sigle di chi carica', () => {
  const types = [{ code: 'M', kind: 'work', slot: '07:00-14:00' }, { code: 'P', kind: 'work', slot: '14:00-21:00' }, { code: 'M1', kind: 'work', slot: '08:00-12:00' }, { code: 'R', kind: 'rest', slot: '' }];
  assert.equal(typeOf('m', types), 'M'); assert.equal(typeOf('MI', types), 'M1', 'la I è un 1'); assert.equal(typeOf('7-14', types), 'M'); assert.equal(typeOf('14.00/21:00', types), 'P'); assert.equal(typeOf('SN', types), ''); assert.equal(slotFrom('21-7'), '21:00-07:00'); assert.equal(slotFrom('99-3'), ''); assert.equal(usualKind('SN'), 'rest'); assert.equal(usualKind('Fe'), 'leave'); assert.equal(usualKind('Q'), '');
  const cells = { 1: 'M', 2: 'SN', 3: 'sn', 4: 'X9', 5: '7-14' }, first = readRow(cells, types); assert.deepEqual(first.codes, { 1: 'M', 5: 'M' }); assert.deepEqual(first.unknown, [{ text: 'SN', days: [2, 3], kind: 'rest' }, { text: 'X9', days: [4], kind: '' }]); assert.deepEqual(readRow(cells, types, { SN: 'R', X9: '-' }).codes, { 1: 'M', 2: 'R', 3: 'R', 5: 'M' });
});
