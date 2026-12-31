// Feste nazionali italiane e Pasqua (31 dicembre 2026, giro 35; prima solo in lib/fines.mjs). San Francesco è di nuovo festa dal 2026.
import { addDaysISO } from './dates.mjs';
export const FEASTS = Object.freeze({ '01-01': 'newyear', '01-06': 'epiphany', '04-25': 'liberation', '05-01': 'labour', '06-02': 'republic', '08-15': 'assumption', '10-04': 'francis', '11-01': 'saints', '12-08': 'immaculate', '12-25': 'christmas', '12-26': 'stephen' });
export function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), month = Math.floor((h + l - 7 * m + 90) / 25), day = (h + l - 7 * m + 33 * month + 19) % 32;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export const easterMonday = year => addDaysISO(easterSunday(year), 1);
export function feastOn(iso) { const md = iso.slice(5), id = FEASTS[md]; if (id && !(id === 'francis' && iso < '2026')) return id; const year = Number(iso.slice(0, 4)); return iso === easterSunday(year) ? 'easter' : iso === easterMonday(year) ? 'eastermonday' : null; }
