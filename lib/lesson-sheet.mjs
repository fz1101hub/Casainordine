// L'orario delle lezioni da una foto, da un PDF o da un testo copiato (scelta dell'utente del 29 dicembre 2026, giro 23). Funzioni
// pure per app/LessonSheet.jsx; il file si legge sul dispositivo e non si conserva (lib/document-reader.js). Niente si salva da qui.
// - Una tabella con i giorni in alto (o a sinistra) e le ore dall'altra parte: ogni casella diventa materia, insegnante e aula. Una
//   casella alta due ore vale due ore; due caselle uguali di fila sono una lezione sola.
// - Senza righe disegnate: le parole con la loro posizione. Un elenco («lunedì 9:00-11:00 Analisi I, aula 3») va bene lo stesso.
// - Le ore senza orario («1ª ora») prendono l'ora di inizio e la durata scritte nel modulo.
import { isPause } from './lessons.mjs';

const clean = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f|_~=«»"*•·]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:.\-–—/\\]+|[\s,;:\-–—/\\]+$/g, '').trim().slice(0, max).trim();
const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)), clock = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
// Quante lettere cambiano fra due parole (fino a tre).
export function distance(a, b, most = 3) { if (Math.abs(a.length - b.length) > most) return most + 1; let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; }

// ----- Giorni e ore -----
const DAYS = [['lunedi', 'monday', 'lunes', 'lundi', 'montag', 'segunda', 'lun', 'mon', 'seg', '2a'], ['martedi', 'tuesday', 'martes', 'mardi', 'dienstag', 'terca', 'mar', 'tue', 'ter', '3a'], ['mercoledi', 'wednesday', 'miercoles', 'mercredi', 'mittwoch', 'quarta', 'mer', 'wed', 'mie', 'qua', '4a'], ['giovedi', 'thursday', 'jueves', 'jeudi', 'donnerstag', 'quinta', 'gio', 'thu', 'jue', 'jeu', 'qui', '5a'], ['venerdi', 'friday', 'viernes', 'vendredi', 'freitag', 'sexta', 'ven', 'fri', 'vie', 'sex', '6a'], ['sabato', 'saturday', 'sabado', 'samedi', 'samstag', 'sab', 'sat', 'sam'], ['domenica', 'sunday', 'domingo', 'dimanche', 'sonntag', 'dom', 'sun', 'dim']];
const SHORT_DE = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
// 1 lunedì … 7 domenica, 0 se la parola non è un giorno. Una lettera letta male passa, nelle parole lunghe.
export function weekdayWord(text, { short = false } = {}) {
  const word = fold(text).replace(/[ªº]/g, 'a').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').replace(/[- ]?feira$/, ''); if (word.length < 2) return 0;
  for (const [i, names] of DAYS.entries()) if (names.includes(word)) return i + 1; if (short) { const n = SHORT_DE.indexOf(word); if (n >= 0) return n + 1; }
  if (word.length >= 5) for (const [i, names] of DAYS.entries()) if (names.some(name => name.length >= 5 && distance(word, name, 1) <= 1)) return i + 1; return 0;
}
const dayIn = text => { for (const word of String(text ?? '').split(/\s+/)) { const n = weekdayWord(word, { short: true }); if (n) return n; } return 0; };
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
// «8:10-9:10», «8.10», «8h10 / 9h10», «ore 8-9» → { starts, ends }; «1ª ora», «III» → { order }. null: niente.
export function periodOf(text) {
  const t = String(text ?? '').replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0'), all = [...t.matchAll(/(?<!\d)([01]?\d|2[0-3])\s?[:.,h]\s?([0-5]\d)(?!\d)/gi)].map(m => clock(Number(m[1]) * 60 + Number(m[2])));
  if (all.length) return { starts: all[0], ends: all[1] && all[1] > all[0] ? all[1] : '' };
  const hours = /(?<!\d)(\d{1,2})\s*(?:[-–/]|alle|to|bis|a|à)\s*(\d{1,2})(?!\d)/i.exec(t); if (hours && Number(hours[1]) >= 6 && Number(hours[2]) > Number(hours[1]) && Number(hours[2]) <= 23) return { starts: clock(hours[1] * 60), ends: clock(hours[2] * 60) };
  const n = /(?<!\d)(\d{1,2})\s*(?:[ªº°^a.]|$|\s)/i.exec(fold(t)), roman = ROMAN.indexOf(fold(t).split(/[^a-z]+/).filter(Boolean)[0]); return n && Number(n[1]) >= 1 && Number(n[1]) <= 14 ? { order: Number(n[1]) } : roman >= 0 ? { order: roman + 1 } : null;
}

// ----- Materie, insegnanti e aule -----
const SUBJECTS = 'Italiano,Matematica,Storia,Geografia,Geostoria,Inglese,Francese,Spagnolo,Tedesco,Latino,Greco,Scienze,Scienze motorie,Scienze naturali,Educazione fisica,Educazione civica,Motoria,Arte,Arte e immagine,Storia dell\'arte,Disegno,Musica,Strumento,Tecnologia,Informatica,Religione,Alternativa,Filosofia,Fisica,Chimica,Biologia,Diritto,Economia,Economia aziendale,Scienze umane,Statistica,Sistemi e reti,Laboratorio,Mathematics,English,History,Geography,Science,Physics,Chemistry,Biology,Spanish,French,German,Computing,Music,Drama,Religion,Lengua,Matemáticas,Historia,Geografía,Inglés,Francés,Ciencias,Física,Química,Biología,Educación física,Plástica,Música,Tecnología,Religión,Filosofía,Français,Mathématiques,Histoire-géographie,Histoire,Géographie,SVT,EPS,Anglais,Espagnol,Allemand,Sciences,Physique-chimie,Technologie,Arts plastiques,Musique,Deutsch,Mathematik,Geschichte,Erdkunde,Englisch,Französisch,Spanisch,Latein,Physik,Chemie,Biologie,Informatik,Kunst,Musik,Sport,Ethik,Português,Matemática,História,Inglês,Francês,Ciências,Educação física,Educação visual,Educação musical,Religião'.split(',');
// Uguali tranne un accento («Matematica», «Matemática»): vale quella scritta così, altrimenti la prima.
const NAMED = new Map([...SUBJECTS].reverse().map(name => [fold(name), name])), EXACT = new Map(SUBJECTS.map(name => [name.toLowerCase(), name]));
// Le sigle delle scuole italiane.
const BRIEF = { ita: 'Italiano', mathe: 'Mathematik', mat: 'Matematica', mate: 'Matematica', sto: 'Storia', stor: 'Storia', geo: 'Geografia', geog: 'Geografia', ing: 'Inglese', ingl: 'Inglese', fra: 'Francese', fran: 'Francese', spa: 'Spagnolo', spag: 'Spagnolo', ted: 'Tedesco', lat: 'Latino', gre: 'Greco', sci: 'Scienze', scie: 'Scienze', mot: 'Motoria', 'ed fis': 'Educazione fisica', 'ed fisica': 'Educazione fisica', edf: 'Educazione fisica', 'ed civica': 'Educazione civica', 'ed civ': 'Educazione civica', 'sc motorie': 'Scienze motorie', 'sc mot': 'Scienze motorie', 'sc naturali': 'Scienze naturali', 'sc umane': 'Scienze umane', art: 'Arte', 'arte e imm': 'Arte e immagine', mus: 'Musica', tec: 'Tecnologia', tecn: 'Tecnologia', inf: 'Informatica', info: 'Informatica', rel: 'Religione', irc: 'Religione', alt: 'Alternativa', fil: 'Filosofia', filo: 'Filosofia', fis: 'Fisica', chi: 'Chimica', chim: 'Chimica', bio: 'Biologia', dir: 'Diritto', eco: 'Economia', maths: 'Maths', math: 'Math', pe: 'PE' };
const KEEP = /^(?:[ivx]{1,4}|clil|pcto|tic|irc|dnl)$/i;
// Il nome di una materia: la sigla per intero, una lettera letta male corretta, niente tutto maiuscolo. known: le materie già scritte.
export function subjectName(text, known = []) {
  const raw = clean(text, 80), key = fold(raw).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim(); if (!key) return '';
  const mine = known.find(k => fold(k) === key); if (mine) return mine; if (BRIEF[key]) return BRIEF[key]; if (NAMED.has(key)) return EXACT.get(raw.toLowerCase()) || NAMED.get(key);
  if (key.length >= 5) { let best = '', off = key.length >= 8 ? 3 : 2; for (const name of [...known, ...SUBJECTS]) { const other = fold(name), n = other.length >= 5 && other.split(' ').length === key.split(' ').length ? distance(key, other, 2) : 9; if (n < off) { off = n; best = name; } } if (best) return best; }
  return raw === raw.toUpperCase() ? raw.split(' ').map((w, i) => (KEEP.test(w) || (w.length <= 3 && /[A-Z]{2,3}/.test(w) && i === 0 && !raw.includes(' ')) ? w : i ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).join(' ') : raw;
}
// Solo se è davvero una materia, altrimenti ''. brief: valgono anche le sigle («mate», «ita»).
export function knownSubject(text, known = [], { brief = false } = {}) {
  const raw = clean(text, 80), key = fold(raw).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim(); if (!key) return '';
  return known.find(k => fold(k) === key) || (NAMED.has(key) ? EXACT.get(raw.toLowerCase()) || NAMED.get(key) : brief && BRIEF[key]) || '';
}
const ROOM = /^(?:.*\s)?\(?(?:aula|aule|lab|laboratorio|palestra|room|hall|gym|salle|gymnase|raum|saal|turnhalle|sala|gimnasio|ginasio|pavilhao|edificio|building|plesso|sede|online|teams|zoom|amphi)\b/, NUMBER = /^[a-z]{0,2}[ .-]?\d{1,3}[a-z]?$/i, TEACHER = /^(?:prof|dott|dr|doc|mrs?|ms|sig|frau|herr|mme|mlle|ins|maestr)[a-z.]*\s+/i;
const isRoom = part => ROOM.test(fold(part)) || NUMBER.test(part), person = part => clean(part.replace(/^(?:prof|dott|ins)(?:\.?(?:ssa|re|essa))?\.?\s+/i, ''), 80).replace(/\p{Lu}{3,}/gu, w => w[0] + w.slice(1).toLowerCase()).replace(/^\p{Ll}/u, c => c.toUpperCase());
// Le righe di una casella → { subject, teacher, room }; null se è vuota o è l'intervallo.
export function cellLesson(lines, known = []) {
  let parts = []; for (const line of lines) { const text = clean(line), ends = /\p{L}-$/u.test(String(line).trim()); if (!/[\p{L}\p{N}]/u.test(text)) continue; parts.push({ text, ends }); }
  // Una materia spezzata su due righe si rimette insieme.
  const joined = []; for (const p of parts) { const last = joined.at(-1), whole = last && `${last.text} ${p.text}`, solid = last && `${last.text}${p.text}`; if (last?.ends) { last.text = solid; last.ends = p.ends; } else if (last && joined.length === 1 && !isRoom(p.text) && (NAMED.has(fold(whole)) || BRIEF[fold(whole).replace(/\./g, '')] || NAMED.has(fold(solid)) || /\s(e|ed|di|dell?['a-z]*|and|of|y|de|et|und|des?)$|\.$/i.test(last.text) || /^(?:e|ed|di|dell?['a-z]*|and|of|y|de|et|und|des?)\s/i.test(p.text) || (/^\p{Ll}/u.test(p.text) && !NAMED.has(fold(last.text)) && !BRIEF[fold(last.text)]))) { last.text = NAMED.has(fold(solid)) ? solid : whole; last.ends = p.ends; } else joined.push({ ...p }); }
  parts = joined.flatMap(p => { const out = []; const rest = p.text.replace(/\(([^)]+)\)/g, (_, inside) => { out.push(clean(inside)); return ' '; }); return [...clean(rest).split(/\s+[-–—/]\s+|;\s*|,\s+/).map(x => clean(x)), ...out].filter(Boolean); });
  if (!parts.length) return null; let subject = '', teacher = '', room = '';
  for (const [i, part] of parts.entries()) {
    if (i && isRoom(part)) { room ||= part; continue; } if (i && TEACHER.test(part)) { teacher ||= person(part); continue; }
    if (!subject) { const tail = /^(.*?\S)\s+((?:aula|lab(?:oratorio)?|room|salle|raum|sala)\b\.?\s*\S.*)$/i.exec(part); if (tail && !NAMED.has(fold(part))) { subject = tail[1]; room = clean(tail[2]); } else subject = part; continue; } teacher ||= person(part);
  }
  if (!subject || !/\p{L}{2}/u.test(subject) || isPause(subject)) return null; return { subject: subjectName(subject, known), teacher: teacher.slice(0, 80), room: room.slice(0, 120) };
}

// ----- Dalla tabella -----
// cells: [{ r0, r1, c0, c1, lines }]. { items: [{ weekday, r0, r1, subject, teacher, room }], times: { riga: { starts, ends } | { order } } } o null.
export function lessonsFromCells(cells, known = []) {
  const count = (from, to) => { const map = new Map(); for (const c of cells) { const day = dayIn(c.lines.join(' ')); if (!day || c.lines.join(' ').length > 26) continue; const at = map.get(c[from]) || new Map(); for (let k = c[to]; k <= c[`${to[0]}1`]; k++) at.set(k, day); map.set(c[from], at); } let best = null; for (const [line, days] of map) if (new Set(days.values()).size >= 3 && (!best || new Set(days.values()).size > new Set(best.days.values()).size)) best = { line, days }; return best; };
  const top = count('r0', 'c0'), side = count('c0', 'r0'), size = b => (b ? new Set(b.days.values()).size : 0); if (!top && !side) return null;
  const turned = size(side) > size(top), { line, days } = turned ? side : top, list = turned ? cells.map(c => ({ r0: c.c0, r1: c.c1, c0: c.r0, c1: c.r1, lines: c.lines })) : cells, first = Math.min(...days.keys()), times = {}, found = new Map();
  for (const c of list) {
    if (c.r0 <= line) continue; if (c.c1 < first) { for (let r = c.r0; r <= c.r1; r++) { const was = times[r], now = periodOf(c.lines.join(' ')); if (now && (!was || (!was.starts && now.starts))) times[r] = now; else if (was?.starts && !was.ends && now?.starts > was.starts) was.ends = now.starts; } continue; }
    const day = days.get(c.c0); if (!day || !c.lines.length) continue; const span = [...new Set(Array.from({ length: c.c1 - c.c0 + 1 }, (_, k) => days.get(c.c0 + k)).filter(Boolean))];
    for (const weekday of span) { const key = `${weekday}-${c.r0}-${c.r1}`, was = found.get(key); if (was) was.lines.push(...c.lines); else found.set(key, { weekday, r0: c.r0, r1: c.r1, lines: [...c.lines] }); }
  }
  const items = [...found.values()].flatMap(({ lines, ...at }) => { const lesson = cellLesson(lines, known); return lesson ? [{ ...at, ...lesson }] : []; }); return items.length ? { items, times } : null;
}
// Le parole di una pagina ({ text, x0, x1, y, h }) messe nelle caselle trovate; ogni casella con le sue righe.
export function fillCells(cells, words) { return cells.map(({ x, y, ...c }) => ({ ...c, lines: linesOf(words.filter(w => { const cx = (w.x0 + w.x1) / 2, cy = w.y - (w.h || 0) * 0.3; return cx >= x[0] && cx <= x[1] && cy >= y[0] && cy <= y[1]; })).map(l => l.text) })); }
function linesOf(words) { const lines = [], tall = median(words.map(w => w.h || 8)) || 8; for (const w of [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0)) { const line = lines.at(-1); if (line && Math.abs(w.y - line.y) <= tall * 0.6) line.words.push(w); else lines.push({ y: w.y, words: [w] }); } return lines.map(l => { l.words.sort((a, b) => a.x0 - b.x0); return { y: l.y, x0: l.words[0].x0, words: l.words, text: l.words.map(w => w.text).join(' ') }; }); }
// Le parole vicine sulla stessa riga sono un pezzo solo: un nome lungo resta tutto nella sua colonna.
function phrases(words) { return linesOf(words).flatMap(line => { const out = []; for (const w of line.words) { const last = out.at(-1); if (last && w.x0 - last.x1 < (w.h || 10) * 0.7) { last.text += ` ${w.text}`; last.x1 = w.x1; } else out.push({ ...w }); } return out; }); }
// Senza righe disegnate: i giorni in alto dicono le colonne, gli orari a sinistra dicono le righe.
export function lessonsFromWords(words, known = []) {
  const lines = linesOf(words); let head = null; for (const line of lines) { const days = line.words.map(w => ({ day: weekdayWord(w.text, { short: line.words.length <= 8 }), x: (w.x0 + w.x1) / 2 })).filter(d => d.day).filter((d, i, all) => !i || d.day > all[i - 1].day); if (days.length >= 3 && days.length > (head?.days.length || 0)) head = { y: line.y, days }; } if (!head) return null;
  const { days } = head, gap = median(days.slice(1).map((d, i) => d.x - days[i].x)), left = days[0].x - gap / 2, below = phrases(words.filter(w => w.y > head.y + 1)), marks = []; for (const line of linesOf(below.filter(w => (w.x0 + w.x1) / 2 < left))) { const p = periodOf(line.text), last = marks.at(-1); if (!p) continue; if (last?.period.starts && !last.period.ends && p.starts > last.period.starts && !p.ends && line.y - last.y < (last.h || 12) * 1.9) { last.period.ends = p.starts; last.y = (last.y + line.y) / 2; } else marks.push({ y: line.y, h: line.words[0].h, period: { ...p } }); } if (marks.length < 2) return null;
  const step = median(marks.slice(1).map((m, i) => m.y - marks[i].y)), first = linesOf(below.filter(w => (w.x0 + w.x1) / 2 >= left)).map(l => l.y), high = first.length && Math.abs(first[0] - marks[0].y) < step * 0.25 ? 0.18 : 0.5, bands = marks.map((m, i) => [i ? m.y - (m.y - marks[i - 1].y) * high : -Infinity, i < marks.length - 1 ? marks[i + 1].y - (marks[i + 1].y - m.y) * high : m.y + step * (1 - high) + 1]);
  const cells = days.map((d, i) => ({ r0: 0, r1: 0, c0: i + 1, c1: i + 1, lines: [['', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'][d.day]] })), times = {}; marks.forEach((m, r) => { times[r + 1] = m.period; });
  for (const [r, [a, b]] of bands.entries()) for (const [i, d] of days.entries()) { const from = i ? (days[i - 1].x + d.x) / 2 : left, to = i < days.length - 1 ? (d.x + days[i + 1].x) / 2 : d.x + gap / 2, inside = below.filter(w => { const x = (w.x0 + w.x1) / 2; return x >= from && x < to && w.y >= a && w.y < b; }); if (inside.length) cells.push({ r0: r + 1, r1: r + 1, c0: i + 1, c1: i + 1, lines: linesOf(inside).map(l => l.text) }); }
  const out = lessonsFromCells(cells, known); return out ? { items: out.items, times } : null;
}
// Un elenco: il giorno davanti o da solo sopra, poi l'orario e la materia. Serve anche al testo copiato da un sito.
export function lessonsFromText(text, known = []) {
  const items = [], times = {}; let day = 0, r = 0, last = null;
  for (const raw of String(text ?? '').split(/\n+/)) {
    let line = raw.replace(/\s+/g, ' ').trim(); if (!line) continue; const head = line.split(' ').slice(0, 2).map(w => weekdayWord(w)).find(Boolean); if (head) { day = head; line = line.split(' ').slice(weekdayWord(line.split(' ')[0]) ? 1 : 2).join(' '); last = null; }
    const span = /(?:dalle|ore|from|von|de|das)?\s*(?<!\d)([01]?\d|2[0-3])[:.h]([0-5]\d)\s*(?:[-–—]|alle|to|bis|a|à|às)\s*([01]?\d|2[0-3])[:.h]([0-5]\d)(?!\d)/i.exec(line); if (!span) { if (last && day && line && items.length && !weekdayWord(line)) { const more = cellLesson(['Materia', line], []); if (more?.room && !last.room) last.room = more.room; else if (more?.teacher && !last.teacher) last.teacher = more.teacher; } continue; }
    const starts = clock(span[1] * 60 + Number(span[2])), ends = clock(span[3] * 60 + Number(span[4])); if (!day || ends <= starts) continue; const rest = `${line.slice(0, span.index)} ${line.slice(span.index + span[0].length)}`.trim(), lesson = cellLesson([rest], known); r++; times[r] = { starts, ends }; if (lesson) { last = { weekday: day, r0: r, r1: r, ...lesson }; items.push(last); } else last = null;
  }
  return items.length ? { items, times } : null;
}

// ----- Orari -----
// Mancano gli orari? Allora il modulo chiede l'inizio e la durata.
export const needsTimes = sheet => !Object.values(sheet.times).some(t => t.starts);
// Le lezioni pronte da salvare. Un orario che manca si ricava da quello prima o dopo; due uguali di fila diventano una.
export function timedLessons(sheet, { starts = '08:00', length = 60 } = {}) {
  const rows = [...new Set(sheet.items.flatMap(i => Array.from({ length: i.r1 - i.r0 + 1 }, (_, k) => i.r0 + k)).concat(Object.keys(sheet.times).map(Number)))].sort((a, b) => a - b), at = {};
  if (needsTimes(sheet)) { const begin = minutes(starts); let next = 0; for (const r of rows) { const order = sheet.times[r]?.order; next = order && order > next ? order : next + 1; at[r] = [begin + (next - 1) * length, begin + next * length]; } }
  else {
    const known = rows.filter(r => sheet.times[r]?.starts), whole = known.filter(r => sheet.times[r].ends).map(r => minutes(sheet.times[r].ends) - minutes(sheet.times[r].starts)), gaps = known.slice(1).map((r, i) => minutes(sheet.times[r].starts) - minutes(sheet.times[known[i]].starts)).filter(n => n > 0), usual = median(whole) || median(gaps) || length;
    for (const [i, r] of rows.entries()) { const t = sheet.times[r]; if (t?.starts) { const from = minutes(t.starts), after = rows.slice(i + 1).map(n => sheet.times[n]?.starts).find(Boolean); at[r] = [from, t.ends ? minutes(t.ends) : after && minutes(after) > from && minutes(after) - from <= usual * 1.6 ? minutes(after) : from + usual]; } else if (at[rows[i - 1]]) at[r] = [at[rows[i - 1]][1], at[rows[i - 1]][1] + usual]; }
  }
  const out = []; for (const item of [...sheet.items].sort((a, b) => a.weekday - b.weekday || a.r0 - b.r0)) {
    const a = at[item.r0], b = at[item.r1]; if (!a || !b || b[1] <= a[0] || b[1] > 1439) continue; const { weekday, subject, teacher, room } = item, last = out.at(-1), starts_at = clock(a[0]), ends_at = clock(b[1]);
    if (last && last.weekday === weekday && fold(last.subject) === fold(subject) && last.ends_at === starts_at && (!room || !last.room || last.room === room) && (!teacher || !last.teacher || last.teacher === teacher)) { last.ends_at = ends_at; last.room ||= room; last.teacher ||= teacher; } else out.push({ weekday, starts_at, ends_at, subject, teacher, room });
  }
  return out;
}
// Ogni materia letta una volta sola, per correggerla dappertutto: [{ key, subject, teacher, count }].
export function sheetSubjects(items) { const map = new Map(); for (const i of items) { const key = fold(i.subject), one = map.get(key) || { key, subject: i.subject, teacher: '', count: 0 }; one.count += i.r1 - i.r0 + 1; one.teacher ||= i.teacher; map.set(key, one); } return [...map.values()].sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject)); }
// Le correzioni del modulo: { chiave: { subject, teacher, skip } }.
export function fixItems(items, fixes = {}) { return items.flatMap(i => { const f = fixes[fold(i.subject)]; if (!f) return [i]; if (f.skip || !clean(f.subject)) return []; return [{ ...i, subject: clean(f.subject, 80), teacher: f.teacher === undefined ? i.teacher : clean(f.teacher, 80) }]; }); }
// Un PDF con una pagina per classe: quella di questo figlio, dal nome della classe; -1 se non si capisce.
export function guessPage(titles, className) { const want = fold(className).replace(/[^a-z0-9]/g, ''); if (titles.length === 1) return 0; if (!/\d/.test(want)) return -1; const hits = titles.map((t, i) => [i, fold(t).replace(/[ªº°^]/g, '').split(/[^a-z0-9]+/)]).filter(([, w]) => w.some((x, i) => x === want || `${x}${w[i + 1] || ''}` === want)); return hits.length === 1 ? hits[0][0] : -1; }
