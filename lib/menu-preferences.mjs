// Menu su misura (scelta dell'utente del 25 dicembre 2026, giro 13; migrate_v91_menu_su_misura.sql): sezioni
// preferite in alto, nell'ordine scelto, e sezioni nascoste. Funzioni pure per app/MenuEditor.jsx e per il
// menu di app/MainApp.jsx.
// - Vale per la persona, in tutte le sue case; dati e avvisi delle sezioni nascoste restano;
// - la Home e le Impostazioni non si nascondono; una sezione nascosta ma aperta (dalla ricerca o da un
//   pulsante) si vede nel suo gruppo finché ci si resta;
// - una sezione preferita sta solo tra i preferiti: ogni voce del menu ha un posto solo.
import { MENU_TOP, MENU_GROUPS, MENU_BOTTOM } from './menu-groups.mjs';

export const MENU_LIMITS = Object.freeze({ favorites: 8 });
export const ALWAYS_SHOWN = Object.freeze(['dashboard', 'settings']);
export const MENU_IDS = Object.freeze([...MENU_TOP, ...MENU_GROUPS.flatMap(g => g.items), ...MENU_BOTTOM]);
// «Solo l'essenziale»: quello che serve in quasi tutte le case. Il resto si nasconde (tranne i preferiti).
export const ESSENTIAL = Object.freeze(['dashboard', 'agenda', 'bills', 'utilities', 'contracts', 'budget', 'tasks', 'shopping', 'household', 'health', 'iddocs', 'maintenance', 'archive', 'alerts', 'history', 'settings']);
const KNOWN = new Set(MENU_IDS), LOCKED = new Set(ALWAYS_SHOWN);
const list = value => (Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && KNOWN.has(id)))] : []);

// Nel database le sezioni nascoste sono al massimo 80 (v91): con cento voci nel menu «Solo l'essenziale» le supera. Allora si scrive il contrario:
// 'only' e quelle che restano. I preferiti e quelle sempre visibili non si ripetono (31 dicembre 2026, giro 37).
export const HIDDEN_MAX = 80, ONLY = 'only';
export function packHidden(prefs) { const { favorites, hidden } = normalizeMenu(prefs); return hidden.length <= HIDDEN_MAX ? hidden : [ONLY, ...MENU_IDS.filter(id => !hidden.includes(id) && !favorites.includes(id) && !LOCKED.has(id))]; }
const unpack = value => (Array.isArray(value) && value[0] === ONLY ? MENU_IDS.filter(id => !value.includes(id)) : value);
// Dalla riga del database, dalla copia nel browser o da niente. Le sezioni sconosciute si ignorano.
export function normalizeMenu(source) {
  const favorites = list(source?.menu_favorites ?? source?.favorites).filter(id => !LOCKED.has(id)).slice(0, MENU_LIMITS.favorites);
  return { favorites, hidden: list(unpack(source?.menu_hidden) ?? source?.hidden).filter(id => !LOCKED.has(id) && !favorites.includes(id)) };
}
export const sameMenu = (a, b) => JSON.stringify(normalizeMenu(a)) === JSON.stringify(normalizeMenu(b));

// Che cosa mostrare: Home, preferiti, resto della parte alta, gruppi non vuoti, Impostazioni.
export function menuView(prefs, current = '') {
  const { favorites, hidden } = normalizeMenu(prefs), away = new Set([...favorites, ...hidden.filter(id => id !== current)]);
  const keep = ids => ids.filter(id => !away.has(id));
  return { home: ['dashboard'], favorites, top: keep(MENU_TOP).filter(id => id !== 'dashboard'),
    groups: MENU_GROUPS.map(g => ({ id: g.id, items: keep(g.items) })).filter(g => g.items.length), bottom: [...MENU_BOTTOM], hiddenCount: hidden.length };
}

// Modifiche dell'editor: ognuna restituisce preferenze nuove e già controllate.
export function toggleFavorite(prefs, id) {
  const current = normalizeMenu(prefs);
  if (!KNOWN.has(id) || LOCKED.has(id)) return current;
  if (current.favorites.includes(id)) return { ...current, favorites: current.favorites.filter(x => x !== id) };
  if (current.favorites.length >= MENU_LIMITS.favorites) return current;
  return { favorites: [...current.favorites, id], hidden: current.hidden.filter(x => x !== id) };
}
export function setShown(prefs, id, shown) {
  const current = normalizeMenu(prefs);
  if (!KNOWN.has(id) || LOCKED.has(id)) return current;
  if (shown) return { ...current, hidden: current.hidden.filter(x => x !== id) };
  return { favorites: current.favorites.filter(x => x !== id), hidden: [...new Set([...current.hidden, id])] };
}
export function moveFavorite(prefs, id, direction) {
  const current = normalizeMenu(prefs), from = current.favorites.indexOf(id), to = from + direction;
  if (from < 0 || Math.abs(direction) !== 1 || to < 0 || to >= current.favorites.length) return current;
  const favorites = [...current.favorites];
  [favorites[from], favorites[to]] = [favorites[to], favorites[from]];
  return { ...current, favorites };
}
export const showAll = prefs => ({ ...normalizeMenu(prefs), hidden: [] });
export function onlyEssential(prefs) {
  const { favorites } = normalizeMenu(prefs);
  return { favorites, hidden: MENU_IDS.filter(id => !ESSENTIAL.includes(id) && !favorites.includes(id)) };
}

// Copia nel browser, per non far «saltare» il menu all'apertura. È di una persona sola: con un altro account si ignora.
const KEY = 'cio-menu-su-misura';
export function readMenuCopy(storage, owner) {
  try { const saved = JSON.parse(storage?.getItem(KEY) || 'null'); return saved && saved.owner === owner ? normalizeMenu(saved) : null; } catch { return null; }
}
export function saveMenuCopy(storage, owner, prefs) {
  try { storage?.setItem(KEY, JSON.stringify({ owner, ...normalizeMenu(prefs) })); } catch { /* senza memoria del browser il menu arriva dal server */ }
}

// Sezioni trovate per nome nella ricerca, anche nascoste: tutte le parole, senza maiuscole e accenti.
const flat = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function findSections(text, nameOf, limit = 5) {
  const words = flat(text).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
  if (!words.length) return [];
  return MENU_IDS.map(id => ({ id, name: nameOf(id) })).filter(s => words.every(w => flat(s.name).includes(w)))
    .sort((a, b) => flat(b.name).startsWith(words[0]) - flat(a.name).startsWith(words[0]) || a.name.localeCompare(b.name)).slice(0, limit);
}
