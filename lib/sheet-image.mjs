// Il foglio dei turni in una foto (scelta dell'utente del 28 dicembre 2026, giro 21): raddrizza il foglio e trova le righe della
// tabella, così ogni casella si legge da sola (lib/document-reader.js). Funzioni pure su immagini in grigio { data, width, height }:
// niente librerie e niente server. La lettura tutta insieme non basta: fra le righe di una tabella le lettere sole si perdono.
// 1. dark: nero su bianco secondo la luce vicina, così un'ombra non cancella mezzo foglio;
// 2. straighten: l'inclinazione delle righe in alto e in basso, a sinistra e a destra, e il foglio visto di fronte;
// 3. findTable: le righe orizzontali e verticali, le colonne tutte uguali (i giorni) e le caselle.
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

// Un pixel è scuro se è più scuro della media intorno a lui (finestra larga un sedicesimo del foglio).
export function dark({ data, width: w, height: h }, { share = 0.86, window = Math.round(w / 16) } = {}) {
  const sums = new Float64Array((w + 1) * (h + 1)), out = new Uint8Array(w * h), r = Math.max(4, window >> 1);
  for (let y = 0; y < h; y++) { let line = 0; for (let x = 0; x < w; x++) { line += data[y * w + x]; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + line; } }
  for (let y = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), mean = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0)); if (data[y * w + x] < mean * share) out[y * w + x] = 1; } }
  return { data: out, width: w, height: h };
}
// L'immagine girata di un quarto, per una foto fatta di lato.
export function quarter({ data, width: w, height: h }, right = true) { const out = new Uint8ClampedArray(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[right ? x * h + h - 1 - y : (w - 1 - x) * h + y] = data[y * w + x]; return { data: out, width: h, height: w }; }
const turned = ({ data, width: w, height: h }) => { const out = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + y] = data[y * w + x]; return { data: out, width: h, height: w }; };
// I pixel che possono essere di una riga orizzontale: scuri per un tratto lungo e sottile. [x, y, x, y…]
function strokes(bin, long, thin) {
  const { data, width: w, height: h } = bin, out = []; const deep = new Uint16Array(w * h); // spessore in verticale
  for (let x = 0; x < w; x++) for (let y = 0; y < h;) { if (!data[y * w + x]) { y++; continue; } let e = y; while (e < h && data[e * w + x]) e++; for (let k = y; k < e; k++) deep[k * w + x] = e - y; y = e; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) { if (!data[y * w + x]) { x++; continue; } let e = x; while (e < w && data[y * w + e]) e++; if (e - x >= long) for (let k = x; k < e; k++) if (deep[y * w + k] <= thin) out.push(k, y); x = e; }
  return out;
}
// L'inclinazione (dy/dx) con cui i pixel si raccolgono in meno righe.
function slopeOf(points, size, limit = 0.22) {
  if (points.length < 200) return null; const step = Math.max(1, Math.floor(points.length / 2 / 40000)) * 2, bins = new Float64Array(size * 2 + 4), score = slope => { bins.fill(0); for (let i = 0; i < points.length; i += step) { const b = Math.round(points[i + 1] - points[i] * slope + size / 2); if (b >= 0 && b < bins.length) bins[b]++; } let sum = 0; for (const n of bins) sum += n * n; return sum; };
  let best = 0, top = -1; for (let s = -limit; s <= limit; s += 0.004) { const n = score(s); if (n > top) { top = n; best = s; } } for (let d = 0.002; d >= 0.0005; d /= 2) for (const s of [best - d, best + d]) { const n = score(s); if (n > top) { top = n; best = s; } }
  return best;
}
const half = (points, axis, limit, below) => { const out = []; for (let i = 0; i < points.length; i += 2) if ((points[i + axis] < limit) === below) out.push(points[i], points[i + 1]); return out; };
const mean = (points, axis) => { let n = 0; for (let i = axis; i < points.length; i += 2) n += points[i]; return n / (points.length / 2); };

// Da rettangolo a quadrilatero: gli otto numeri della prospettiva.
export function homography(from, to) {
  const m = []; for (let i = 0; i < 4; i++) { const [x, y] = from[i], [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r; if (Math.abs(m[p][c]) < 1e-9) return null; [m[c], m[p]] = [m[p], m[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; } }
  return m.map((row, i) => row[8] / row[i]);
}
const at = (k, x, y) => { const d = k[6] * x + k[7] * y + 1; return [(k[0] * x + k[1] * y + k[2]) / d, (k[3] * x + k[4] * y + k[5]) / d]; };
export function warp({ data, width: w, height: h }, k, width, height) {
  const out = new Uint8ClampedArray(width * height).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [u, v] = at(k, x, y), a = Math.floor(u), b = Math.floor(v); if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) continue; const p = u - a, q = v - b, i = b * w + a; out[y * width + x] = (data[i] * (1 - p) + data[i + 1] * p) * (1 - q) + (data[i + w] * (1 - p) + data[i + w + 1] * p) * q; }
  return { data: out, width, height };
}
// Il foglio visto di fronte: il primo giro toglie quasi tutto, il secondo e il terzo quello che resta della prospettiva.
export function straighten(gray) { let now = gray; for (let i = 0; i < 3; i++) { const next = level(now); if (!next || next === now) break; now = next; } return now; }
// null se di righe non ce ne sono abbastanza; la stessa immagine se è già dritta.
function level(gray) {
  const { width: w, height: h } = gray, bin = dark(gray), thin = Math.max(3, Math.round(w / 260)), long = Math.max(10, Math.round(w / 110)), flat = strokes(bin, long, thin), tall = strokes(turned(bin), long, thin); for (let i = 0; i < tall.length; i += 2) [tall[i], tall[i + 1]] = [tall[i + 1], tall[i]];
  // tall: per le verticali x e y scambiati, così la stessa funzione vale per tutte e due.
  const swapped = points => { const out = new Array(points.length); for (let i = 0; i < points.length; i += 2) { out[i] = points[i + 1]; out[i + 1] = points[i]; } return out; };
  const across = slopeOf(flat, h + w), down = slopeOf(swapped(tall), h + w); if (across === null || down === null) return null;
  const my = mean(flat, 1), mx = mean(tall, 0), parts = [half(flat, 1, my, true), half(flat, 1, my, false), half(tall, 0, mx, true), half(tall, 0, mx, false)], near = (value, base) => (value === null || Math.abs(value - base) > 0.15 ? base : value);
  const slopes = [near(slopeOf(parts[0], h + w), across), near(slopeOf(parts[1], h + w), across), near(slopeOf(swapped(parts[2]), h + w), down), near(slopeOf(swapped(parts[3]), h + w), down)], y1 = mean(parts[0], 1), y2 = mean(parts[1], 1), x1 = mean(parts[2], 0), x2 = mean(parts[3], 0), xf = mean(flat, 0), yt = mean(tall, 1); if (!(y2 - y1 > 20 && x2 - x1 > 20)) return null;
  if (slopes.every(n => Math.abs(n) < 0.0015)) return gray;
  // Le quattro righe medie (alto, basso, sinistra, destra) e dove si incrociano.
  const cross = (y, s, x, v) => { const Y = (y + s * (x - v * yt - xf)) / (1 - s * v); return [x + v * (Y - yt), Y]; }, corners = [cross(y1, slopes[0], x1, slopes[2]), cross(y1, slopes[0], x2, slopes[3]), cross(y2, slopes[1], x2, slopes[3]), cross(y2, slopes[1], x1, slopes[2])], width = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]), height = Math.hypot(corners[3][0] - corners[0][0], corners[3][1] - corners[0][1]);
  const back = homography(corners, [[0, 0], [width, 0], [width, height], [0, height]]); if (!back) return null; const box = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => at(back, x, y)), left = clamp(Math.min(...box.map(p => p[0])), -w, 0), top = clamp(Math.min(...box.map(p => p[1])), -h, 0), right = clamp(Math.max(...box.map(p => p[0])), width, 2 * w), bottom = clamp(Math.max(...box.map(p => p[1])), height, 2 * h);
  const k = homography([[-left, -top], [width - left, -top], [width - left, height - top], [-left, height - top]], corners); return k ? warp(gray, k, Math.round(right - left), Math.round(bottom - top)) : null;
}

// Dove passano le righe: le posizioni in cui si sommano i pixel dei tratti lunghi.
function peaks(profile, least, apart) {
  const soft = profile.map((_, i) => (profile[i - 1] || 0) + profile[i] + (profile[i + 1] || 0)), out = [];
  for (let i = 0; i < soft.length; i++) { if (soft[i] < least) continue; let e = i, top = i; while (e < soft.length && soft[e] >= least) { if (soft[e] > soft[top]) top = e; e++; } if (out.length && top - out.at(-1).at < apart) { if (soft[top] > out.at(-1).n) out[out.length - 1] = { at: top, n: soft[top] }; } else out.push({ at: top, n: soft[top] }); i = e; }
  return out.map(p => p.at);
}
function profileOf(points, axis, size, from = -Infinity, to = Infinity) { const out = new Array(size).fill(0); for (let i = 0; i < points.length; i += 2) { const other = points[i + 1 - axis]; if (other >= from && other <= to) out[points[i + axis]]++; } return out; }
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
// Le strisce uguali di fila più lunghe: [[da, a]…]. Una riga persa (una striscia doppia) si rimette in mezzo.
export function evenBands(lines, { least = 20, most = 45 } = {}) {
  let best = []; for (let i = 0; i < lines.length - 1; i++) {
    const unit = lines[i + 1] - lines[i]; if (unit < 8) continue; const bands = [[lines[i], lines[i + 1]]]; let size = unit;
    for (let k = i + 1; k < lines.length - 1 && bands.length < most; k++) { const gap = lines[k + 1] - lines[k], n = Math.round(gap / size); if (n < 1 || n > 3 || Math.abs(gap / n - size) > size * 0.28) break; for (let j = 0; j < n; j++) bands.push([lines[k] + gap * j / n, lines[k] + gap * (j + 1) / n]); size = size * 0.7 + gap / n * 0.3; }
    if (bands.length > best.length) best = bands;
  }
  return best.length >= least ? best : [];
}
// La tabella di un foglio dritto: { rows: [[y0, y1]…], days: [[x0, x1]…], columns, height, left } oppure null.
export function findTable(gray) {
  const { width: w, height: h } = gray, bin = dark(gray), thin = Math.max(4, Math.round(w / 220)), flat = strokes(bin, Math.round(w / 40), thin), ys = profileOf(flat, 1, h), lines = peaks(ys, Math.max(...ys) * 0.75, Math.max(8, Math.round(h / 150))); if (lines.length < 3) return null;
  const rowHeight = median(lines.slice(1).map((y, i) => y - lines[i])), side = strokes(turned(bin), Math.round(rowHeight * 0.85), thin), tall = new Array(side.length); for (let i = 0; i < side.length; i += 2) { tall[i] = side[i + 1]; tall[i + 1] = side[i]; }
  const xs = profileOf(tall, 0, w, lines[0], lines.at(-1)), top = [...xs].sort((a, b) => b - a)[Math.min(12, xs.length - 1)], columns = peaks(xs, Math.max(top * 0.5, rowHeight * 0.9), Math.max(8, Math.round(w / 200))), days = evenBands(columns); if (!days.length) return null;
  const rows = lines.slice(1).flatMap((y, i) => { const gap = y - lines[i], n = Math.max(1, Math.round(gap / rowHeight)); return gap < rowHeight * 0.45 ? [] : n > 1 && n < 4 && Math.abs(gap / n - rowHeight) < rowHeight * 0.2 ? Array.from({ length: n }, (_, k) => [lines[i] + gap * k / n, lines[i] + gap * (k + 1) / n]) : [[lines[i], y]]; });
  return { rows, days, columns, height: rowHeight, left: columns[0] < days[0][0] - 20 ? columns[0] : Math.max(0, days[0][0] - Math.round(w * 0.25)) };
}
// Una casella senza le sue righe, ingrandita, nero su bianco: { data, width, height, wide }, oppure null se è vuota. copies: la
// lettera ripetuta; da sola il lettore spesso non la vede, due uguali sì. wipe: righe verticali da cancellare dentro la casella.
export function cellImage(gray, [x0, x1], [y0, y1], { tall = 56, inset = 0.09, copies = 1, wipe = [] } = {}) {
  const px = Math.max(2, Math.round((y1 - y0) * inset)), a = Math.round(x0) + px, b = Math.round(x1) - px, c = Math.round(y0) + px, d = Math.round(y1) - px, w = b - a, h = d - c; if (w < 4 || h < 6) return null;
  let low = 255, high = 0; const hist = new Uint32Array(256); for (let y = c; y < d; y++) for (let x = a; x < b; x++) { const v = gray.data[clamp(y, 0, gray.height - 1) * gray.width + clamp(x, 0, gray.width - 1)]; hist[v]++; } let n = w * h * 0.5; for (high = 255; high > 0 && n > 0; high--) n -= hist[high]; for (low = 0; low < 255 && !hist[low]; low++); if (high - low < 45) return null;
  const limit = low + (high - low) * 0.62, wiped = x => wipe.some(v => Math.abs(x - v) <= 3), value = (x, y) => (wiped(x) ? 255 : gray.data[clamp(y, 0, gray.height - 1) * gray.width + clamp(x, 0, gray.width - 1)]), ink = (x, y) => value(x, y) < limit; let l = b, r = a, t = d, u = c, count = 0;
  for (let y = c; y < d; y++) for (let x = a; x < b; x++) if (ink(x, y)) { count++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > u) u = y; } if (count < Math.max(6, w * h * 0.006) || u - t < h * 0.2) return null;
  const scale = (tall * 0.62) / Math.max(6, u - t + 1), pad = Math.round(tall * 0.35), one = Math.round((r - l + 1) * scale) + pad * 2, W = one * copies, H = Math.round((u - t + 1) * scale) + pad * 2, out = new Uint8ClampedArray(W * H).fill(255), span = Math.max(1, high - low);
  for (let y = pad; y < H - pad; y++) for (let x = pad; x < one - pad; x++) {
    const u0 = l + (x - pad) / scale, v0 = t + (y - pad) / scale, i = Math.floor(u0), j = Math.floor(v0), p = u0 - i, q = v0 - j, soft = ((value(i, j) * (1 - p) + value(i + 1, j) * p) * (1 - q) + (value(i, j + 1) * (1 - p) + value(i + 1, j + 1) * p) * q - low) / span * 255;
    for (let k = 0; k < copies; k++) out[y * W + k * one + x] = clamp((soft - 128) * 3 + 128, 0, 255);
  }
  return { data: out, width: W, height: H, wide: (r - l + 1) / (u - t + 1) };
}
// Un pezzo dell'immagine com'è, per il titolo sopra la tabella.
export function cut(gray, [x0, x1], [y0, y1]) { const a = clamp(Math.round(x0), 0, gray.width - 1), b = clamp(Math.round(x1), a + 1, gray.width), c = clamp(Math.round(y0), 0, gray.height - 1), d = clamp(Math.round(y1), c + 1, gray.height), out = new Uint8ClampedArray((b - a) * (d - c)); for (let y = c; y < d; y++) out.set(gray.data.subarray(y * gray.width + a, y * gray.width + b), (y - c) * (b - a)); return { data: out, width: b - a, height: d - c }; }

// ===== Una tabella qualunque (orario delle lezioni, giro 23): righe e colonne di misure diverse, caselle unite =====
// { xs, ys, cells: [{ r0, r1, c0, c1, x: [da, a], y: [da, a] }] } oppure null. Due caselle senza una riga in mezzo sono una sola.
export function findGrid(gray, { share = 0.86 } = {}) {
  const { width: w, height: h } = gray, bin = dark(gray, { share }), thin = Math.max(4, Math.round(w / 220)), flat = strokes(bin, Math.round(w / 34), thin), side = strokes(turned(bin), Math.round(Math.min(w, h) / 34), thin), tall = new Array(side.length); for (let i = 0; i < side.length; i += 2) { tall[i] = side[i + 1]; tall[i + 1] = side[i]; }
  if (flat.length < 200 || tall.length < 200) return null;
  const xp = profileOf(tall, 0, w), xs = peaks(xp, Math.max(...xp) * 0.3, Math.max(10, Math.round(w / 90))); if (xs.length < 3) return null;
  const narrow = Math.max(w / 40, median(xs.slice(1).map((x, i) => x - xs[i]))), yp = profileOf(flat, 1, h, xs[0] - thin, xs.at(-1) + thin), ys = peaks(yp, narrow * 0.6, Math.max(10, Math.round(h / 110))); if (ys.length < 3 || ys.length > 60 || xs.length > 40) return null;
  const near = (points, axis, lines, size) => { const tol = Math.max(4, Math.round(thin * 0.8)), index = new Int16Array(axis ? h : w).fill(-1), maps = lines.map(() => new Uint8Array(size)); lines.forEach((at, i) => { for (let k = Math.max(0, at - tol); k <= Math.min(index.length - 1, at + tol); k++) index[k] = i; }); for (let i = 0; i < points.length; i += 2) { const line = index[points[i + axis]]; if (line >= 0) maps[line][points[i + 1 - axis]] = 1; } return maps; };
  const rowInk = near(flat, 1, ys, w), colInk = near(tall, 0, xs, h), drawn = (map, a, b) => { const pad = Math.max(3, Math.round((b - a) * 0.12)); let n = 0, all = 0; for (let i = a + pad; i < b - pad; i++) { all++; n += map[i]; } return !all || n / all >= 0.5; };
  const rows = ys.length - 1, columns = xs.length - 1, taken = new Uint8Array(rows * columns), cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    if (taken[r * columns + c]) continue; let c1 = c, r1 = r; while (c1 + 1 < columns && !taken[r * columns + c1 + 1] && !drawn(colInk[c1 + 1], ys[r], ys[r + 1])) c1++;
    while (r1 + 1 < rows && Array.from({ length: c1 - c + 1 }, (_, k) => c + k).every(k => !taken[(r1 + 1) * columns + k] && !drawn(rowInk[r1 + 1], xs[k], xs[k + 1]))) r1++;
    for (let i = r; i <= r1; i++) for (let k = c; k <= c1; k++) taken[i * columns + k] = 1; cells.push({ r0: r, r1, c0: c, c1, x: [xs[c], xs[c1 + 1]], y: [ys[r], ys[r1 + 1]] });
  }
  return { xs, ys, cells };
}
// Una casella con più righe di testo, nero su bianco e alla misura che il lettore preferisce; null se è vuota. Il chiaro sullo
// scuro si rovescia.
export function boxImage(gray, [x0, x1], [y0, y1], { letter = 30 } = {}) {
  const pad = Math.max(4, Math.round(Math.min(x1 - x0, y1 - y0) * 0.05)), a = clamp(Math.round(x0) + pad, 0, gray.width - 1), b = clamp(Math.round(x1) - pad, 0, gray.width), c = clamp(Math.round(y0) + pad, 0, gray.height - 1), d = clamp(Math.round(y1) - pad, 0, gray.height), w = b - a, h = d - c; if (w < 12 || h < 8) return null;
  const hist = new Uint32Array(256), part = cut(gray, [a, b], [c, d]).data; for (const v of part) hist[v]++; const level = share => { let n = part.length * share, i = 0; for (; i < 255; i++) { n -= hist[i]; if (n < 0) break; } return i; };
  let low = level(0.004), high = level(0.5); const top = level(0.996), light = top - high > high - low; if (light) low = top; if (Math.abs(high - low) < 45) return null;
  const ink = i => (part[i] - high) / (low - high) > 0.45, rows = new Uint32Array(h); let count = 0; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (ink(i)) { rows[y]++; count++; } if (count < 12) return null;
  const runs = []; for (let y = 0; y < h;) { if (!rows[y]) { y++; continue; } let e = y; while (e < h && rows[e]) e++; if (e - y >= 5) runs.push(e - y); y = e; } if (!runs.length) return null;
  const scale = clamp(letter / median(runs), 0.5, 3), W = Math.round(w * scale) + 24, H = Math.round(h * scale) + 24, out = new Uint8ClampedArray(W * H).fill(255), value = (x, y) => part[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  for (let y = 12; y < H - 12; y++) for (let x = 12; x < W - 12; x++) { const u = (x - 12) / scale, v = (y - 12) / scale, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, soft = (value(i, j) * (1 - p) + value(i + 1, j) * p) * (1 - q) + (value(i, j + 1) * (1 - p) + value(i + 1, j + 1) * p) * q, n = (soft - high) / (low - high); out[y * W + x] = clamp(255 - (n - 0.12) * 1.45 * 255, 0, 255); }
  return { data: out, width: W, height: H };
}
