// Lo schermo in cucina (scelta dell'utente del 31 dicembre 2026, giro 34): un vecchio tablet sempre acceso con la giornata, i pasti, la spesa,
// il meteo e le attese. Le scelte restano su quel dispositivo. Funzioni pure per app/KitchenScreen.jsx.
import { dateFormat } from './formats.mjs';
export const SCREEN_BLOCKS = Object.freeze(['weather', 'countdown', 'today', 'meals', 'shopping']);
export const SCREEN = Object.freeze({ key: 'cio-kitchen-screen', refreshMs: 5 * 60 * 1000, nightFrom: 22, nightTo: 6, shopping: 14, waits: 3 });
// Si ricorda che cosa è spento: un blocco nuovo, dopo un aggiornamento, si vede.
export const defaultScreen = () => ({ off: [], night: true });
export function readScreen(storage) {
  try { const saved = JSON.parse(storage?.getItem(SCREEN.key) || 'null'); return { off: Array.isArray(saved?.off) ? SCREEN_BLOCKS.filter(b => saved.off.includes(b)) : [], night: saved?.night !== false }; } catch { return defaultScreen(); }
}
export function saveScreen(storage, value) { try { storage?.setItem(SCREEN.key, JSON.stringify(value)); } catch {} }
export const showsBlock = (screen, block) => !screen.off.includes(block);
export const toggleBlock = (screen, block) => ({ ...screen, off: screen.off.includes(block) ? screen.off.filter(b => b !== block) : [...screen.off, block] });
// L'ora di Roma, come il resto dell'app: di notte lo schermo si abbassa.
export const romeHour = now => Number(dateFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(now));
export const isNight = now => { const h = romeHour(now); return h >= SCREEN.nightFrom || h < SCREEN.nightTo; };
// Quanto manca al minuto dopo: l'orologio si aggiorna allo scatto.
export const toNextMinute = now => 60000 - (now.getTime() % 60000);
// Il meteo di oggi e di domani, dai giorni di /api/weather.
export const screenWeather = (days = [], today) => { const i = days.findIndex(d => d.date === today); return i < 0 ? null : { today: days[i], tomorrow: days[i + 1] || null }; };
