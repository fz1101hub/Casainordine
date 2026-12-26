// Vista semplice (scelta dell'utente del 26 dicembre 2026, giro 17): scritte grandi e pochi pulsanti, per i nonni o per
// chi vuole solo l'essenziale. Funzioni pure per app/SimpleHome.jsx e app/MainApp.jsx.
// La scelta resta sul dispositivo (localStorage): il tablet dei nonni è diverso dal telefono di chi lo prepara, anche
// con lo stesso account.
import { MENU_IDS, normalizeMenu } from './menu-preferences.mjs';

export const SIMPLE_KEY = 'casa-vista-semplice';
// Pulsanti di partenza; chi ha scelto i preferiti del menu trova quelli.
export const SIMPLE_TILES = Object.freeze(['shopping', 'contacts', 'health', 'agenda', 'bills', 'tasks']);
export const SIMPLE_LIMITS = Object.freeze({ tiles: 8, phones: 6 });

export function readSimple(storage) { try { return storage?.getItem(SIMPLE_KEY) === '1'; } catch { return false; } }
export function saveSimple(storage, on) { try { if (on) storage?.setItem(SIMPLE_KEY, '1'); else storage?.removeItem(SIMPLE_KEY); return true; } catch { return false; } }
export function simpleTiles(prefs) {
  const { favorites } = normalizeMenu(prefs), list = favorites.length ? favorites : SIMPLE_TILES;
  return list.filter(id => MENU_IDS.includes(id)).slice(0, SIMPLE_LIMITS.tiles);
}
// Chi chiamare con un tocco: i preferiti della Rubrica che hanno un numero.
export const simplePhones = (contacts = [], link) => contacts.filter(c => c.favorite).map(c => ({ id: c.id, name: c.name, role: c.role || '', phone: [c.phone, c.phone2].find(p => link(p)) || '' })).filter(c => c.phone).sort((a, b) => a.name.localeCompare(b.name)).slice(0, SIMPLE_LIMITS.phones);
