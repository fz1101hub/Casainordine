// Colori dell'aspetto «Taccuino» (scelta dell'utente del 29 dicembre 2026, giro 22). I colori dell'app stanno tutti in
// app/globals.css come variabili (--t-<uso>-<colore>, più quelle principali): qui se ne ricava una versione calda, da carta,
// con la stessa luminosità, così i contrasti già controllati restano gli stessi. Scrive app/look-colors.css.
// Uso: node scripts/build-look.mjs (dopo aver aggiunto un colore a globals.css; tests/aspetto.test.mjs controlla che sia fatto).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function toOklch(hex) {
  const h = hex.length === 4 ? [...hex.slice(1)].map(x => x + x).join('') : hex.slice(1, 7), [r, g, b] = [0, 2, 4].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
export function toHex([L, C, H]) {
  const rgb = c => { const a = c * Math.cos(H * Math.PI / 180), b = c * Math.sin(H * Math.PI / 180), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
  let c = C, out = rgb(c);
  while (c > 0.001 && out.some(v => v < -0.0005 || v > 1.0005)) { c *= 0.94; out = rgb(c); }
  return '#' + out.map(v => Math.round(Math.min(1, Math.max(0, gam(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('');
}
const green = h => h > 128 && h < 206;
// Le tinte: carta (sfondi molto chiari), crema (grigi), foglia e verde; Natura le sposta verso il verde.
const TINTS = { taccuino: { paper: 84, cream: 80, warm: 75, leaf: 128, green: 147, night: 55, moss: 140 }, natura: { paper: 108, cream: 108, warm: 108, leaf: 124, green: 136, night: 118, moss: 128 } };
export function light(use, hex, T = TINTS.taccuino) {
  const [L, C, H] = toOklch(hex);
  if (L > 0.995) return use === 'fg' ? '#ffffff' : '#fffdf7';
  if (L < 0.02) return hex;
  if (use === 'bg') {
    if (L > 0.955 && (C < 0.03 || green(H))) return toHex([Math.min(L, 0.972), 0.014, T.paper]);
    if (L > 0.86 && green(H)) return toHex([L, Math.max(C * 0.9, 0.03), T.leaf]);
    if (L > 0.86 && C < 0.014) return toHex([L, 0.016, T.cream]);
  }
  if (use === 'bd' && L > 0.8 && (C < 0.03 || green(H))) return toHex([L - 0.012, 0.024, T.cream]);
  if (use === 'fg' && C < 0.045 && (C < 0.02 || green(H) || H > 206 && H < 285)) return toHex([L, 0.022, L < 0.36 ? 140 : T.warm]);
  if (green(H)) return toHex([L, C * 0.82, T.green]);
  if (C < 0.02) return toHex([L, 0.018, T.warm]);
  return hex.length === 4 ? toHex([L, C, H]) : hex;
}
export function dark(use, hex, T = TINTS.taccuino) {
  const [L, C, H] = toOklch(hex);
  if (L > 0.995 || L < 0.02) return hex;
  if (use !== 'fg' && L < 0.46 && (C < 0.03 || green(H) && C < 0.045)) return toHex([L + 0.012, 0.016, T.night]);
  if (use !== 'fg' && L < 0.46 && green(H)) return toHex([L, C * 0.8, T.moss]);
  if (C < 0.045 && (C < 0.02 || green(H) || H > 206 && H < 285)) return toHex([L, 0.02, T.warm]);
  if (green(H)) return toHex([L, C * 0.8, T.moss]);
  return hex.length === 4 ? toHex([L, C, H]) : hex;
}
// Le principali sono scelte a mano (contrasti in tests/aspetto.test.mjs).
export const MAIN = {
  light: { bg: '#f0e3d2', surface: '#fffdf7', ink: '#243128', text: '#2f3a31', muted: '#645b4e', line: '#e6dccb', green: '#4c6e4f', 'green-dark': '#3e5e42', 'green-tint': '#e6ecd9', soft: '#f5eee1', shadow: '0 1px 2px rgba(104,72,48,.18),0 8px 18px rgba(104,72,48,.12)', border: '#e6dccb', card: '#fffdf7', 'text-secondary': '#645b4e', 'field-border': '#8c8068' },
  dark: { bg: '#211c19', surface: '#352e29', ink: '#f7eddd', text: '#e8dccb', muted: '#c4b6a3', line: '#4a4039', green: '#a9c49b', 'green-dark': '#bcd3af', 'green-tint': '#3d4a37', soft: '#2c2622', shadow: '0 1px 2px rgba(0,0,0,.4),0 8px 20px rgba(0,0,0,.3)', border: '#4a4039', card: '#352e29', 'text-secondary': '#c4b6a3', 'field-border': '#8f8272' },
};
// Domestica e Natura (giro 23): solo le principali che cambiano; il resto viene dal Taccuino.
const sh = (day, dark) => (dark ? '0 1px 2px rgba(0,0,0,.4),0 8px 20px rgba(0,0,0,.3)' : `0 1px 2px rgba(${day},.18),0 8px 18px rgba(${day},.12)`);
export const STYLES = {
  domestica: {
    light: { bg: '#f6e6d8', surface: '#fffcf7', ink: '#33261f', text: '#3e3029', muted: '#6d5a4d', line: '#ecdccd', green: '#ad4e2a', 'green-dark': '#97421f', 'green-tint': '#fae3d6', soft: '#fbf1e7', shadow: sh('120,72,48'), border: '#ecdccd', card: '#fffcf7', 'text-secondary': '#6d5a4d', 'field-border': '#99806c' },
    dark: { bg: '#251a16', surface: '#3a2c26', ink: '#fbeee2', text: '#efdfd1', muted: '#cfb8a6', line: '#523f36', green: '#eab08e', 'green-dark': '#f2c4a8', 'green-tint': '#553a2c', soft: '#30241f', shadow: sh('', true), border: '#523f36', card: '#3a2c26', 'text-secondary': '#cfb8a6', 'field-border': '#9c8371' },
  },
  natura: {
    light: { bg: '#e6e8d3', surface: '#fffef6', ink: '#24331f', text: '#303c2a', muted: '#565d45', line: '#dbdfc6', green: '#4f7234', 'green-dark': '#43632b', 'green-tint': '#e3ecce', soft: '#f3f4e4', shadow: sh('70,78,44'), border: '#dbdfc6', card: '#fffef6', 'text-secondary': '#565d45', 'field-border': '#7f8867' },
    dark: { bg: '#191e15', surface: '#2a3124', ink: '#f2f5e4', text: '#dfe5d0', muted: '#b7c0a4', line: '#3f4835', green: '#b2cd8d', 'green-dark': '#c5dca6', 'green-tint': '#39462b', soft: '#22281c', shadow: sh('', true), border: '#3f4835', card: '#2a3124', 'text-secondary': '#b7c0a4', 'field-border': '#818b6d' },
  },
};
export function buildLook(css) {
  const read = block => Object.fromEntries([...block.matchAll(/(--t-([a-z]+)-[\w-]+):(#[0-9a-fA-F]{3,8})(?=[;}]|$)/g)].map(m => [m[1], [m[2], m[3]]]));
  const L = read(css.match(/:root\{(--border:[^}]*)\}/)[1]), D = read(css.match(/@media screen\{:root\[data-theme=dark\]\{([^}]*)\}\}/)[1]);
  const block = (vars, change, main) => [...Object.entries(main).map(([k, v]) => `--${k}:${v}`), ...Object.entries(vars).filter(([, [, hex]]) => hex.length !== 9 && hex.length !== 5).map(([name, [use, hex]]) => [name, change(use, hex), hex]).filter(([, a, b]) => a !== b).map(([name, value]) => `${name}:${value}`)].join(';');
  // Di uno stile si scrivono solo i colori diversi da quelli del Taccuino.
  const extra = (vars, change, main, T) => [...Object.entries(main).map(([k, v]) => `--${k}:${v}`), ...(T ? Object.entries(vars).filter(([, [, hex]]) => hex.length !== 9 && hex.length !== 5).map(([name, [use, hex]]) => [name, change(use, hex, T), change(use, hex)]).filter(([, a, b]) => a !== b).map(([name, value]) => `${name}:${value}`) : [])].join(';');
  const style = name => `:root[data-style=${name}]{${extra(L, light, STYLES[name].light, TINTS[name])}}\n@media screen{:root[data-style=${name}][data-theme=dark]{${extra(D, dark, STYLES[name].dark, TINTS[name])}}}\n`;
  return `/* Colori degli aspetti «Taccuino», «Domestica» e «Natura»: file scritto da scripts/build-look.mjs, non modificare a mano. */\n:root[data-look=taccuino]{${block(L, light, MAIN.light)}}\n@media screen{:root[data-look=taccuino][data-theme=dark]{${block(D, dark, MAIN.dark)}}}\n${Object.keys(STYLES).map(style).join('')}`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = buildLook(readFileSync(new URL('app/globals.css', root), 'utf8')); writeFileSync(new URL('app/look-colors.css', root), out); console.log(`app/look-colors.css: ${out.length} caratteri`);
}
