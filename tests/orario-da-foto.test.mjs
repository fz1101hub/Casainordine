// L'orario delle lezioni da una foto, da un PDF o da un testo (lib/lesson-sheet.mjs, lib/sheet-image.mjs; giro 23). La lettura vera
// delle lettere si prova nel browser (scripts/prove-orario-da-foto.mjs): qui tabelle disegnate a mano e parole con la posizione.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boxImage, findGrid } from '../lib/sheet-image.mjs';
import { cellLesson, distance, fillCells, fixItems, guessPage, lessonsFromCells, lessonsFromText, lessonsFromWords, needsTimes, periodOf, sheetSubjects, subjectName, timedLessons, weekdayWord } from '../lib/lesson-sheet.mjs';

test('i giorni in sei lingue, anche con una lettera sbagliata', () => {
  for (const [text, n] of [['Lunedì', 1], ['LUN', 1], ['mar.', 2], ['Mercoledì', 3], ['Giovedi', 4], ['Venerdî', 5], ['SABATO', 6], ['Monday', 1], ['jueves', 4], ['Vendredi', 5], ['Donnerstag', 4], ['terça-feira', 2], ['2ª', 1], ['Lunedl', 1], ['Matematica', 0], ['storia', 0], ['di', 0]]) assert.equal(weekdayWord(text), n, text);
  assert.equal(weekdayWord('Di', { short: true }), 2); assert.equal(distance('gatto', 'gatti'), 1); assert.ok(distance('a', 'abcdefg') > 3);
});
test('le ore: intervalli, inizio solo, numero dell\'ora', () => {
  for (const [text, want] of [['8:10-9:10', { starts: '08:10', ends: '09:10' }], ['8.10 / 9.10', { starts: '08:10', ends: '09:10' }], ['8h10 9h10', { starts: '08:10', ends: '09:10' }], ['1ª ora 08:00 - 09:00', { starts: '08:00', ends: '09:00' }], ['ore 8 - 9', { starts: '08:00', ends: '09:00' }], ['O8:00', { starts: '08:00', ends: '' }], ['1ª ora', { order: 1 }], ['III', { order: 3 }], ['2', { order: 2 }], ['', null], ['Classe', null]]) assert.deepEqual(periodOf(text), want, text);
});
test('materie, insegnanti e aule di una casella', () => {
  const cell = (...lines) => cellLesson(lines);
  assert.deepEqual(cell('MATEMATICA'), { subject: 'Matematica', teacher: '', room: '' }); assert.deepEqual(cell('Italiano', 'Prof.ssa Bianchi', 'Aula 4'), { subject: 'Italiano', teacher: 'Bianchi', room: 'Aula 4' }); assert.deepEqual(cell('ING', 'ROSSI M.', '12'), { subject: 'Inglese', teacher: 'Rossi M.', room: '12' });
  assert.deepEqual(cell('Scienze', 'motorie', 'Palestra'), { subject: 'Scienze motorie', teacher: '', room: 'Palestra' }); assert.deepEqual(cell('Mate-', 'matica'), { subject: 'Matematica', teacher: '', room: '' }); assert.deepEqual(cell('Arte e', 'immagine', 'Verdi'), { subject: 'Arte e immagine', teacher: 'Verdi', room: '' });
  assert.deepEqual(cell('INGLESE', 'smith'), { subject: 'Inglese', teacher: 'Smith', room: '' }); assert.deepEqual(cell('Laboratorio', 'di chimica'), { subject: 'Laboratorio di chimica', teacher: '', room: '' }); assert.deepEqual(cell('Storia (Verdi)'), { subject: 'Storia', teacher: 'Verdi', room: '' }); assert.deepEqual(cell('Analisi matematica II - Aula Magna'), { subject: 'Analisi matematica II', teacher: '', room: 'Aula Magna' }); assert.deepEqual(cell('CHIMICA ORGANICA Aula B2'), { subject: 'Chimica organica', teacher: '', room: 'Aula B2' });
  for (const text of ['', '-', '//', 'INTERVALLO', 'Mensa', '·']) assert.equal(cell(text), null, text);
  assert.equal(subjectName('Matematlca'), 'Matematica'); assert.equal(subjectName('ED. FISICA'), 'Educazione fisica'); assert.equal(subjectName('GEOGRAF1A'), 'Geografia'); assert.equal(subjectName('ANALISI II'), 'Analisi II'); assert.equal(subjectName('Bìochimica', ['Biochimica']), 'Biochimica'); assert.equal(subjectName('CLIL'), 'CLIL'); assert.equal(subjectName('Arte'), 'Arte'); assert.equal(subjectName('Greco'), 'Greco');
});

// Una tabella: prima riga i giorni, prima colonna le ore.
const table = rows => rows.flatMap((row, r) => row.map((text, c) => ({ r0: r, r1: r, c0: c, c1: c, lines: text ? text.split('\n') : [] })));
const short = list => list.map(l => `${l.weekday} ${l.starts_at}-${l.ends_at} ${l.subject}${l.room ? ` @${l.room}` : ''}`);
test('la tabella con i giorni in alto; ore unite e ore uguali di fila', () => {
  const cells = table([['', 'Lunedì', 'Martedì', 'Mercoledì'], ['8:00-9:00', 'ITA', 'MAT\nAula 3', 'STO'], ['9:00-10:00', 'ITA', 'ING', ''], ['10:00-10:15', 'Intervallo', 'Intervallo', 'Intervallo'], ['10:15-11:15', 'ARTE', 'Musica', 'REL']]);
  assert.deepEqual(short(timedLessons(lessonsFromCells(cells))), ['1 08:00-10:00 Italiano', '1 10:15-11:15 Arte', '2 08:00-09:00 Matematica @Aula 3', '2 09:00-10:00 Inglese', '2 10:15-11:15 Musica', '3 08:00-09:00 Storia', '3 10:15-11:15 Religione']);
  const merged = [...table([['', 'LUN', 'MAR', 'MER'], ['1', '', 'MAT', 'STO'], ['2', '', 'ING', 'GEO']]).filter(c => !(c.c0 === 1 && c.r0 > 0)), { r0: 1, r1: 2, c0: 1, c1: 1, lines: ['Laboratorio di chimica'] }], sheet = lessonsFromCells(merged); assert.equal(needsTimes(sheet), true); assert.deepEqual(short(timedLessons(sheet, { starts: '08:10', length: 55 })).slice(0, 2), ['1 08:10-10:00 Laboratorio di chimica', '2 08:10-09:05 Matematica']);
  assert.equal(lessonsFromCells(table([['', 'A', 'B'], ['1', 'x', 'y']])), null, 'senza giorni non è un orario');
});
test('la tabella girata: i giorni a sinistra; due colonne per giorno', () => {
  const turned = table([['', '8:00', '9:00', '10:00'], ['Lunedì', 'Italiano', 'Storia', 'Arte'], ['Martedì', 'Inglese', '', 'Musica'], ['Mercoledì', 'Fisica', 'Fisica', '']]); assert.deepEqual(short(timedLessons(lessonsFromCells(turned))), ['1 08:00-09:00 Italiano', '1 09:00-10:00 Storia', '1 10:00-11:00 Arte', '2 08:00-09:00 Inglese', '2 10:00-11:00 Musica', '3 08:00-10:00 Fisica']);
  const wide = [...table([['', '', '', '', '', '', ''], ['8:00', 'MAT', 'Rossi', 'ITA', 'Bianchi', 'STO', 'Verdi'], ['9:00', 'ING', 'Neri', '', '', 'GEO', 'Verdi']]).filter(c => c.r0), ...[['Lunedì', 1], ['Martedì', 3], ['Mercoledì', 5]].map(([text, c]) => ({ r0: 0, r1: 0, c0: c, c1: c + 1, lines: [text] }))], out = timedLessons(lessonsFromCells(wide)); assert.deepEqual(out.map(l => `${l.weekday} ${l.subject} ${l.teacher}`), ['1 Matematica Rossi', '1 Inglese Neri', '2 Italiano Bianchi', '3 Storia Verdi', '3 Geografia Verdi']);
});

const words = rows => rows.flatMap(([y, ...list]) => list.flatMap(([x, text]) => { let at = x; return text.split(' ').map(w => { const one = { text: w, x0: at, x1: at + w.length * 6, y, h: 10 }; at = one.x1 + 5; return one; }); }));
test('senza righe disegnate: le parole con la loro posizione', () => {
  const page = words([[20, [40, 'Orario classe 3B']], [60, [110, 'Lunedì'], [210, 'Martedì'], [310, 'Mercoledì'], [420, 'Giovedì']], [100, [30, '8:10-9:10'], [110, 'Italiano'], [205, 'Matematica'], [315, 'Storia'], [420, 'Inglese']], [112, [115, 'Bianchi'], [210, 'Aula 5']], [140, [30, '9:10-10:10'], [110, 'Storia'], [210, 'Scienze'], [315, 'Arte']], [152, [210, 'motorie']], [180, [30, '10:10-11:10'], [415, 'Laboratorio di musica']]]);
  assert.deepEqual(short(timedLessons(lessonsFromWords(page))), ['1 08:10-09:10 Italiano', '1 09:10-10:10 Storia', '2 08:10-09:10 Matematica @Aula 5', '2 09:10-10:10 Scienze motorie', '3 08:10-09:10 Storia', '3 09:10-10:10 Arte', '4 08:10-09:10 Inglese', '4 10:10-11:10 Laboratorio di musica']); assert.equal(lessonsFromWords(words([[10, [10, 'Lista della spesa']]])), null);
});
test('un elenco copiato dal sito dell\'università', () => {
  const text = 'I semestre\nLunedì 9:00-11:00 Analisi matematica I, Aula 3\nLunedì 14:00 - 16:00 Fisica I (Rossi) Aula Magna\nMartedì\n09:00 - 11:00 Geometria\nAula B2\n11:00-13:00 Informatica - Lab. 2\nMercoledì: riposo';
  assert.deepEqual(short(timedLessons(lessonsFromText(text))), ['1 09:00-11:00 Analisi matematica I @Aula 3', '1 14:00-16:00 Fisica I @Aula Magna', '2 09:00-11:00 Geometria @Aula B2', '2 11:00-13:00 Informatica @Lab. 2']); assert.equal(lessonsFromText('pane, latte, 9:00'), null);
});
test('correzioni una volta per tutte, e la pagina della classe', () => {
  const items = [{ weekday: 1, r0: 1, r1: 2, subject: 'Storla', teacher: '', room: '' }, { weekday: 2, r0: 1, r1: 1, subject: 'storla', teacher: 'Verdi', room: '' }, { weekday: 2, r0: 2, r1: 2, subject: 'Arte', teacher: '', room: '' }]; assert.deepEqual(sheetSubjects(items), [{ key: 'storla', subject: 'Storla', teacher: 'Verdi', count: 3 }, { key: 'arte', subject: 'Arte', teacher: '', count: 1 }]);
  assert.deepEqual(fixItems(items, { storla: { subject: ' Storia ', teacher: 'Verdi' }, arte: { subject: 'Arte', skip: true } }).map(i => [i.subject, i.teacher]), [['Storia', 'Verdi'], ['Storia', 'Verdi']]);
  assert.equal(guessPage(['Orario classe 1A', 'Orario classe 3 B', 'Orario 3ªC'], '3B'), 1); assert.equal(guessPage(['Orario 1A', 'Orario 3ªC'], '3^C'), 1); assert.equal(guessPage(['uno', 'due'], ''), -1); assert.equal(guessPage(['uno'], ''), 0);
});

// Un foglio disegnato: quattro colonne e quattro righe, con una casella alta due ore e una larga due giorni.
test('la griglia: misure diverse e caselle unite', () => {
  const W = 1000, H = 700, data = new Uint8ClampedArray(W * H).fill(245), rect = (x, y, w, h, v = 30) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data[j * W + i] = v; }, xs = [50, 170, 400, 620, 930], ys = [60, 130, 270, 420, 640];
  for (const y of ys) rect(50, y, 883, 3); for (const x of xs) rect(x, 60, 3, 583); rect(173, 270, 226, 3, 245); rect(620, 423, 3, 216, 245); for (let k = 0; k < 6; k++) rect(200 + k * 14, 180, 6, 26);
  const gray = { data, width: W, height: H }, grid = findGrid(gray); assert.ok(grid); assert.equal(grid.xs.length, 5); assert.equal(grid.ys.length, 5); assert.equal(grid.cells.length, 14); const tall = grid.cells.find(c => c.r0 === 1 && c.c0 === 1), wide = grid.cells.find(c => c.r0 === 3 && c.c0 === 2); assert.deepEqual([tall.r1, tall.c1], [2, 1]); assert.deepEqual([wide.r1, wide.c1], [3, 3]);
  assert.equal(boxImage(gray, grid.cells[0].x, grid.cells[0].y), null, 'una casella vuota'); const image = boxImage(gray, tall.x, tall.y); assert.ok(image && image.width > 100 && Math.min(...image.data) < 60 && image.data[0] === 255); assert.equal(findGrid({ data: new Uint8ClampedArray(W * H).fill(245), width: W, height: H }), null);
  const filled = fillCells(grid.cells, [{ text: 'Storia', x0: 200, x1: 260, y: 200, h: 12 }, { text: 'Rossi', x0: 200, x1: 250, y: 230, h: 12 }]); assert.deepEqual(filled.find(c => c.r0 === 1 && c.c0 === 1).lines, ['Storia', 'Rossi']);
});
