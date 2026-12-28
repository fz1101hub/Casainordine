// Il foglio dei turni da una foto o da un PDF (scelta dell'utente del 28 dicembre 2026, giro 21): che mese è, quale riga è di chi
// lo carica e che sigla c'è in ogni giorno. Funzioni pure per app/RosterSheet.jsx; il file si legge sul dispositivo e non si
// conserva (lib/document-reader.js). Niente si salva da qui: le sigle finiscono nel calendario, da controllare e salvare.
// - PDF con il testo: le parole con la loro posizione. La riga con i giorni 1, 2, 3… dice dove sta ogni colonna.
// - Foto e scansioni: lib/sheet-image.mjs raddrizza e trova le caselle; read legge un'immagine piccola alla volta.
// - Un foglio personale, con un giorno per riga («1 M», «2 lun 06:00-14:00»), va bene lo stesso.
import { cellImage, cut, findTable, quarter, straighten } from './sheet-image.mjs';

export const SHEET_LIMITS = Object.freeze({ rows: 60, text: 12, name: 40 });
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', DIGITS = '0123456789';
const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = text => fold(text).split(/[^\p{L}]+/u).filter(w => w.length > 1);
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;

// Il mese scritto sul foglio («GIUGNO 2027», «06/2027»), nelle lingue dell'app: 'YYYY-MM' oppure ''.
const MONTHS = ['gennaio january enero janvier januar janeiro', 'febbraio february febrero fevrier februar fevereiro', 'marzo march mars marz marco', 'aprile april abril avril', 'maggio may mayo mai maio', 'giugno june junio juin juni junho', 'luglio july julio juillet juli julho', 'agosto august aout', 'settembre september septiembre septembre setembro', 'ottobre october octubre octobre oktober outubro', 'novembre november noviembre novembro', 'dicembre december diciembre decembre dezember dezembro'].map(list => list.split(' '));
export function sheetMonth(text, near) {
  const plain = fold(text), year = /\b(20[2-4]\d)\b/.exec(plain)?.[1]; for (const [i, names] of MONTHS.entries()) for (const name of names) if (new RegExp(`(^|[^a-z])${name}([^a-z]|$)`).test(plain)) return `${year || String(near).slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
  const short = /(?:^|\D)(0?[1-9]|1[0-2])\s*[/.-]\s*(20[2-4]\d)(?:\D|$)/.exec(plain); return short ? `${short[2]}-${short[1].padStart(2, '0')}` : '';
}
// La prima colonna che giorno è: ogni casella letta vota, e vince lo spostamento con più voti. null: non sono giorni.
export function firstDay(texts) {
  const votes = new Map(); let seen = 0; texts.forEach((text, i) => { const n = Number(/^\D{0,3}(\d{1,2})\D{0,3}$/.exec(String(text ?? '').trim())?.[1]); if (!(n >= 1 && n <= 31)) return; seen++; votes.set(n - i, (votes.get(n - i) || 0) + 1); });
  const [best] = [...votes].sort((a, b) => b[1] - a[1]); return best && best[1] >= Math.max(5, seen * 0.4) ? best[0] : null;
}
// «MM» letto da una casella ripetuta due volte → «M».
export const once = text => { const t = String(text ?? '').replace(/\s/g, ''), n = t.length / 2; return Number.isInteger(n) && n && t.slice(0, n) === t.slice(n) ? t.slice(0, n) : null; };
// La riga di chi carica il foglio: quella con più parole del suo nome; -1 se nessuna o se due sono uguali.
export function guessRow(rows, who) {
  const mine = wordsOf(who), score = rows.map(r => { const have = wordsOf(r.name); return mine.reduce((n, w) => n + (have.includes(w) ? 2 : have.some(h => w.length > 3 && h.length > 3 && (h.startsWith(w) || w.startsWith(h) || near(h, w))) ? 1 : 0), 0); }), top = Math.max(0, ...score);
  if (rows.length === 1) return 0; return top && score.filter(n => n === top).length === 1 ? score.indexOf(top) : -1;
}
// Due parole uguali tranne una lettera: la lettura di una foto sbaglia qualche lettera.
function near(a, b) { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, off = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++off > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return off + (a.length - i) + (b.length - j) <= 1; }

// ===== PDF: le parole con la loro posizione =====
// words: [{ text, x0, x1, y }] di una pagina, y dall'alto. Restituisce { rows: [{ name, cells: { giorno: testo } }] } o null.
export function gridFromWords(words) {
  const list = words.filter(w => String(w.text).trim()); if (!list.length) return null; const tall = median(list.map(w => w.h || 8)) || 8, lines = [];
  for (const w of [...list].sort((a, b) => a.y - b.y || a.x0 - b.x0)) { const line = lines.at(-1); if (line && Math.abs(w.y - line.y) <= tall * 0.55) { line.words.push(w); } else lines.push({ y: w.y, words: [w] }); }
  for (const line of lines) line.words.sort((a, b) => a.x0 - b.x0);
  // La riga dei giorni: la serie più lunga di numeri che crescono di uno.
  let head = null; for (const [i, line] of lines.entries()) { const days = line.words.flatMap(w => { const n = Number(/^\D{0,3}(\d{1,2})\D{0,3}$/.exec(w.text.trim())?.[1]); return n >= 1 && n <= 31 ? [{ n, x: (w.x0 + w.x1) / 2 }] : []; }); let run = [], best = []; for (const d of days) { if (run.length && d.n === run.at(-1).n + 1) run.push(d); else run = [d]; if (run.length > best.length) best = [...run]; } if (best.length >= 7 && best.length > (head?.days.length || 0)) head = { i, days: best }; }
  if (!head) return listFromLines(lines); const { days } = head, unit = (days.at(-1).x - days[0].x) / (days.length - 1), centers = new Map(days.map(d => [d.n, d.x]));
  // Un numero che manca (la riga dei giorni può essere spezzata) si rimette alla sua distanza.
  for (let n = days[0].n - 1; n >= 1 && days[0].x - (days[0].n - n) * unit > 0; n--) if (lines[head.i].words.some(w => w.text.trim() === String(n))) centers.set(n, days[0].x - (days[0].n - n) * unit);
  const start = Math.min(...centers.values()) - unit * 0.55, end = Math.max(...centers.values()) + unit * 0.55, rows = [];
  for (const line of lines.slice(head.i + 1)) {
    const name = line.words.filter(w => (w.x0 + w.x1) / 2 < start).map(w => w.text.trim()).join(' ').slice(0, SHEET_LIMITS.name), cells = {}; for (const w of line.words) { const x = (w.x0 + w.x1) / 2; if (x < start || x > end) continue; let day = 0, off = Infinity; for (const [n, c] of centers) if (Math.abs(c - x) < off) { off = Math.abs(c - x); day = n; } if (off <= unit * 0.6) cells[day] = [cells[day], w.text.trim()].filter(Boolean).join(' ').slice(0, SHEET_LIMITS.text); }
    const count = Object.keys(cells).length; if (count < 3) { if (name && rows.length && !count && line.y - rows.at(-1).y < tall * 1.8) rows.at(-1).name = `${rows.at(-1).name} ${name}`.slice(0, SHEET_LIMITS.name); continue; }
    // La riga con le iniziali dei giorni della settimana non è di nessuno.
    if (!name && !rows.length && /^[a-z]{1,3}$/i.test(Object.values(cells)[0]) && isWeek(Object.values(cells))) continue; rows.push({ y: line.y, name, cells });
  }
  return rows.length ? { rows: rows.slice(0, SHEET_LIMITS.rows).map(({ name, cells }) => ({ name, cells })) } : null;
}
// Si ripete uguale ogni sette e cambia ogni giorno: sono i giorni della settimana.
const isWeek = list => list.length >= 14 && list.every((v, i) => i < 7 || v === list[i - 7]) && new Set(list.slice(0, 7)).size >= 4;
// Un giorno per riga: «1 lun M», «02/06 P 14:00-22:00». La sigla è la prima parola che non è un giorno della settimana.
const WEEKDAYS = /^(lun|mar|mer|gio|ven|sab|dom|mon|tue|wed|thu|fri|sat|sun|jue|vie|die|mit|don|fre|sam|son|seg|ter|qua|qui|sex|dim|jeu|ven|mo|di|mi|do|fr|sa|so|l|m|g|v|s|d)[a-z]*\.?$/i;
function listFromLines(lines) {
  const cells = {}; let last = 0; for (const line of lines) { const parts = line.words.flatMap(w => w.text.trim().split(/\s+/)); const found = /^(\d{1,2})(?:[/.-]\d{1,2}(?:[/.-]\d{2,4})?)?\.?$/.exec(parts[0] || ''), day = Number(found?.[1]); if (!(day >= 1 && day <= 31) || day <= last) continue; const rest = parts.slice(1); if (rest.length > 1 && WEEKDAYS.test(rest[0])) rest.shift(); else if (rest.length === 1 && /^(lun|mar|mer|gio|ven|sab|dom)/i.test(rest[0]) && rest[0].length > 2) rest.shift(); if (!rest.length) { last = day; continue; } cells[day] = rest[0].slice(0, SHEET_LIMITS.text); last = day; }
  return Object.keys(cells).length >= 7 ? { rows: [{ name: '', cells }] } : null;
}

// ===== Foto: una casella alla volta =====
// read(immagine, { chars, line, block }): il testo di un'immagine piccola. onStep(fatto, totale). null: niente tabella.
// Restituisce { title, rows: [{ name }], cells(i) → { giorno: testo }, picture(i) → la riga sotto quella dei giorni }.
export async function tableFromPhoto(gray, read, options) {
  // Una foto fatta di lato si gira: vale solo se poi si leggono i numeri dei giorni.
  for (const turn of [null, true, false]) { const found = await tableIn(turn === null ? gray : quarter(gray, turn), read, { ...options, sure: turn !== null }); if (found) return found; } return null;
}
async function tableIn(gray, read, { onStep = () => {}, sure = false } = {}) {
  const flat = straighten(gray), table = findTable(flat); if (!table) return null; const { days, height } = table, first = table.rows[0][0];
  const cell = async (row, band, chars) => { const image = cellImage(flat, band, row, { copies: 2 }); if (!image) return ''; const twice = image.wide < 2.4 ? once(await read(image, { chars })) : null; if (twice) return twice; const single = cellImage(flat, band, row, { tall: 64 }); return String(await read(single, { chars: image.wide > 1.6 && chars === LETTERS ? `${LETTERS}-/:.` : chars, line: image.wide > 2.4 })).replace(/\s/g, ''); };
  // I numeri dei giorni: nella prima riga che li ha, anche sotto o sopra l'iniziale del giorno. Bastano dieci colonne.
  const heads = [[first - height, first], ...table.rows].slice(0, 7), probe = Array.from({ length: 10 }, (_, i) => Math.round(i * (days.length - 1) / 9)); let start = null, head = -1;
  search: for (const [i, [a, b]] of heads.entries()) { if (a < 0) continue; for (const row of [[a, b], [(a + b) / 2, b], [a, (a + b) / 2]]) { const texts = new Array(days.length).fill(''); for (const k of probe) texts[k] = await cell(row, days[k], DIGITS); start = firstDay(texts); if (start !== null) { head = i - 1; break search; } } }
  // Senza i numeri dei giorni: un mese intero di colonne comincia dall'1.
  if (start === null) { if (sure || days.length < 28 || days.length > 31) return null; start = 1; }
  const below = table.rows.slice(head + 1), filled = below.filter(row => days.filter(band => cellImage(flat, band, row)).length >= 3).slice(0, SHEET_LIMITS.rows), rows = [];
  for (const [i, row] of filled.entries()) { onStep(i, filled.length); const name = days[0][0] - table.left > height ? cellImage(flat, [table.left, days[0][0]], row, { tall: 64, wipe: table.columns }) : null; rows.push({ row, name: name ? String(await read(name, { line: true })).replace(/[^\p{L}\p{N}'. -]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(\d{1,3}|\p{L})[. ]+(?=\p{L}{2})/u, '').slice(0, SHEET_LIMITS.name) : '' }); }
  // Le iniziali dei giorni della settimana, sotto i numeri: più basse e senza nome.
  if (rows.length > 1 && !wordsOf(rows[0].name).length) { const texts = []; for (const band of days) texts.push(await cell(rows[0].row, band, LETTERS)); if (isWeek(texts)) rows.shift(); }
  const cells = async i => { const out = {}; for (const [k, band] of days.entries()) { const day = start + k; if (day < 1 || day > 31) continue; const text = await cell(rows[i].row, band, LETTERS); if (text) out[day] = text.slice(0, SHEET_LIMITS.text); } return out; };
  const title = first > height ? String(await read(cut(flat, [0, flat.width], [first - height * 7, first]), { block: true })) : '';
  const picture = i => strip(flat, [table.left, days.at(-1)[1]], [...(head >= -1 && heads[head + 1] ? [heads[head + 1]] : []), rows[i].row]); return rows.length ? { title, rows: rows.map(r => ({ name: r.name })), cells, picture } : null;
}
// Le righe scelte del foglio, una sotto l'altra, per confrontarle con quello che si è letto.
function strip(gray, [x0, x1], bands) { const w = Math.round(x1 - x0), list = bands.map(([a, b]) => [Math.max(0, Math.round(a)), Math.round(b)]), h = list.reduce((n, [a, b]) => n + b - a, 0), out = new Uint8ClampedArray(w * h).fill(255); let y = 0; for (const [a, b] of list) for (let v = a; v < b; v++, y++) if (v < gray.height) out.set(gray.data.subarray(v * gray.width + Math.round(x0), v * gray.width + Math.round(x0) + w), y * w); return { data: out, width: w, height: h }; }

// ===== Dal testo alle sigle =====
const LOOK = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B', L: 'I', '|': 'I' }, alike = text => [...text.toUpperCase()].map(c => LOOK[c] || c).join('');
const clock = (h, m = '00') => (Number(h) < 24 || (Number(h) === 24 && m === '00') ? `${String(Number(h) % 24).padStart(2, '0')}:${m}` : '');
export function slotFrom(text) { const m = /^(\d{1,2})(?:[:.]?([0-5]\d))?\s*[-–/]\s*(\d{1,2})(?:[:.]?([0-5]\d))?$/.exec(String(text).trim()); if (!m) return ''; const a = clock(m[1], m[2]), b = clock(m[3], m[4]); return a && b && a !== b ? `${a}-${b}` : ''; }
// La sigla di chi carica il foglio che corrisponde a una casella, oppure ''.
export function typeOf(text, types = []) {
  const t = String(text).trim(); if (!t) return ''; const exact = types.find(x => x.code === t) || types.find(x => x.code.toLowerCase() === t.toLowerCase()); if (exact) return exact.code;
  const slot = slotFrom(t), timed = slot && types.find(x => x.slot === slot); if (timed) return timed.code; const like = types.filter(x => alike(x.code) === alike(t)); return like.length === 1 ? like[0].code : '';
}
// Che cosa vuol dire di solito una sigla che la persona non ha: il tipo di giorno da proporre, oppure ''.
const USUAL = Object.freeze({ rest: ['R', 'RP', 'RS', 'RC', 'RF', 'RIP', 'RIPOSO', 'OFF', 'S', 'SM', 'SN', 'SMONTO', 'SMN', 'L', 'LIB', 'LIBERO', 'X'], leave: ['F', 'FE', 'FER', 'FERIE', 'CO', 'FO', 'V', 'VAC', 'U'], sick: ['ML', 'MAL', 'MALATTIA', 'MA', 'K'] });
export function usualKind(text) { const t = String(text).toUpperCase().replace(/[^A-Z0-9]/g, ''); return Object.keys(USUAL).find(k => USUAL[k].includes(t)) || ''; }
// Le caselle di una riga: { codes: { giorno: sigla }, unknown: [{ text, days, kind }] }. chosen: { testo: sigla | '-' } già scelti.
export function readRow(cells, types = [], chosen = {}) {
  const codes = {}, unknown = new Map(); for (const [day, text] of Object.entries(cells)) { const key = String(text).toUpperCase(), code = chosen[key] ?? typeOf(text, types); if (code && code !== '-') codes[day] = code; if (!typeOf(text, types)) { const row = unknown.get(key) || { text: key, days: [], kind: usualKind(text) }; row.days.push(Number(day)); unknown.set(key, row); } }
  return { codes, unknown: [...unknown.values()].sort((a, b) => b.days.length - a.days.length || a.text.localeCompare(b.text)) };
}
