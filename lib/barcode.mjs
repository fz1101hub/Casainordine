// Codici a barre delle tessere (app/Cards.jsx), disegnati nel telefono senza librerie: EAN-13, EAN-8, UPC-A,
// Code 128 e Code 39. Il risultato è una stringa di moduli («1» barra, «0» spazio) più largo quanto dice lo
// standard; il margine bianco lo mette chi disegna. Il QR lo fa la libreria qrcode, già nell'app.
export const CODE_FORMATS = Object.freeze(['ean13', 'ean8', 'upca', 'code128', 'code39', 'qr']);

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map(p => p.replace(/./g, b => (b === '1' ? '0' : '1'))), G = R.map(p => [...p].reverse().join(''));
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// La cifra di controllo di EAN e UPC, dalle cifre prima di lei.
export function checkDigit(digits) {
  const sum = [...digits].reverse().reduce((total, d, n) => total + Number(d) * (n % 2 ? 1 : 3), 0);
  return String((10 - sum % 10) % 10);
}
const checked = (code, length) => new RegExp(`^\\d{${length}}$`).test(code) && checkDigit(code.slice(0, -1)) === code.at(-1);

function ean13(code) {
  const left = [...code.slice(1, 7)].map((d, n) => (FIRST[code[0]][n] === 'L' ? L : G)[d]).join('');
  return `101${left}01010${[...code.slice(7)].map(d => R[d]).join('')}101`;
}
const ean8 = code => `101${[...code.slice(0, 4)].map(d => L[d]).join('')}01010${[...code.slice(4)].map(d => R[d]).join('')}101`;

// Code 128: larghezze di barre e spazi dei 107 simboli.
const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
const widths = pattern => [...pattern].map((w, n) => (n % 2 ? '0' : '1').repeat(Number(w))).join('');
function code128(text) {
  // Solo cifre: insieme C, due alla volta (una cifra dispari resta davanti, in B). Il resto in B.
  const digits = /^\d{4,}$/.test(text), odd = digits && text.length % 2, values = [];
  if (digits && !odd) values.push(105); else values.push(104, ...[...(odd ? text[0] : digits ? '' : text)].map(c => c.charCodeAt(0) - 32));
  if (digits) { if (odd) values.push(99); for (let i = odd ? 1 : 0; i < text.length; i += 2) values.push(Number(text.slice(i, i + 2))); }
  const sum = values.reduce((total, v, n) => total + v * (n || 1), 0) % 103;
  return [...values, sum, 106].map(v => widths(C128[v])).join('');
}
// Code 39 (tessera sanitaria e molte biblioteche): n stretto, w largo tre volte.
const C39 = { 0: 'nnnwwnwnn', 1: 'wnnwnnnnw', 2: 'nnwwnnnnw', 3: 'wnwwnnnnn', 4: 'nnnwwnnnw', 5: 'wnnwwnnnn', 6: 'nnwwwnnnn', 7: 'nnnwnnwnw', 8: 'wnnwnnwnn', 9: 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn' };
const code39 = text => [...`*${text}*`].map(c => [...C39[c]].map((w, n) => (n % 2 ? '0' : '1').repeat(w === 'w' ? 3 : 1)).join('')).join('0');

// Il numero com'è scritto sulla tessera, senza gli spazi e i trattini usati per leggerlo meglio.
export function normalizeCode(value, format) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (['ean13', 'ean8', 'upca'].includes(format)) return text.replace(/[\s.-]/g, '');
  // «1234 5678 9012» è scritto così per leggerlo meglio: nel codice a barre gli spazi darebbero un altro numero.
  if (format === 'code128' || format === 'code39') return /^[\d\s]+$/.test(text) ? text.replace(/\s/g, '') : format === 'code39' ? text.toUpperCase() : text;
  return text;
}
export function validCode(code, format) {
  if (!code) return false;
  if (format === 'ean13') return checked(code, 13);
  if (format === 'ean8') return checked(code, 8);
  if (format === 'upca') return checked(code, 12);
  if (format === 'code128') return code.length <= 48 && /^[\x20-\x7e]+$/.test(code);
  // $ / + % ci sono nello standard, ma molti lettori li prendono per lettere minuscole: meglio Code 128.
  if (format === 'code39') return code.length <= 30 && /^[0-9A-Z\-. ]+$/.test(code);
  return format === 'qr' && code.length <= 300;
}
// Il tipo più probabile di un numero scritto a mano.
export function guessFormat(value) {
  const digits = normalizeCode(value, 'ean13');
  if (validCode(digits, 'ean13')) return 'ean13';
  if (validCode(digits, 'upca')) return 'upca';
  if (validCode(digits, 'ean8')) return 'ean8';
  return validCode(normalizeCode(value, 'code128'), 'code128') ? 'code128' : 'qr';
}
// I moduli da disegnare; vuoto per il QR e per un codice che non va bene per quel tipo.
export function barcodeModules(code, format) {
  if (format === 'qr' || !validCode(code, format)) return '';
  return format === 'ean13' ? ean13(code) : format === 'ean8' ? ean8(code) : format === 'upca' ? ean13('0' + code) : format === 'code128' ? code128(code) : code39(code);
}
// Barre come [inizio, larghezza], per disegnarle con pochi rettangoli.
export function barcodeBars(modules) {
  const bars = [];
  for (const { index, 0: run } of modules.matchAll(/1+/g)) bars.push([index, run.length]);
  return bars;
}
