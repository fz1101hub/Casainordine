// Caccia al tesoro in casa (scelta dell'utente del 29 dicembre 2026, giro 27; migrate_v134). Una tappa è un foglietto nascosto in un
// posto; il suo indizio dice dove cercarlo. Trovato un foglietto si legge l'indizio del successivo, l'ultimo porta al premio. Il
// foglietto ha un QR con la caccia e un codice: aprirlo in casa manda avanti la caccia. Funzioni pure.
export const HUNT_LIMITS = Object.freeze({ rows: 100, title: 80, prize: 120, stops: 25, clue: 240, place: 80 });
export const HUNT_IDEAS = Object.freeze(['fridge', 'washer', 'bed', 'oven', 'mirror', 'shoes', 'books', 'sofa', 'coat', 'plant', 'bath', 'bread', 'umbrella', 'window']);
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789', clean = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max).trim();
export function newCode(random = n => crypto.getRandomValues(new Uint8Array(n))) { return [...random(10)].map(b => LETTERS[b % LETTERS.length]).join(''); }
export const newStop = (more = {}) => ({ id: newCode(), clue: '', place: '', note: '', code: newCode(), ...more });
export function normalizeHunt(form = {}) {
  const title = clean(form.title, HUNT_LIMITS.title); if (!title) return { error: 'hunt.error.title' }; const stops = (form.stops || []).map(s => ({ id: s.id || newCode(), clue: clean(s.clue, HUNT_LIMITS.clue), place: clean(s.place, HUNT_LIMITS.place).replace(/\s+/g, ' '), note: '', code: s.code || newCode() })).filter(s => s.clue || s.place).slice(0, HUNT_LIMITS.stops);
  if (!stops.length) return { error: 'hunt.error.stops' }; if (stops.some(s => !s.clue)) return { error: 'hunt.error.clue' }; return { value: { title, prize: clean(form.prize, HUNT_LIMITS.prize), stops } };
}
export const moveStop = (stops, i, by) => { const j = i + by; if (j < 0 || j >= stops.length) return stops; const next = [...stops]; [next[i], next[j]] = [next[j], next[i]]; return next; };
// A che punto è: { state: ready | playing | finished, found, clue } — clue è l'indizio da leggere adesso.
export function huntNow(hunt, found = hunt.found || 0) { const n = Math.min(found, hunt.stops.length); if (hunt.stops.length && n >= hunt.stops.length) return { state: 'finished', found: n, clue: '' }; return { state: hunt.started_at || n ? 'playing' : 'ready', found: n, clue: hunt.stops[n]?.clue || '' }; }
// Un foglietto letto: giusto (si va avanti), già letto, troppo avanti (ne manca uno prima), sconosciuto.
export function readNote(hunt, code, found = hunt.found || 0) { const at = hunt.stops.findIndex(s => s.code === code); if (at < 0) return { result: 'unknown', found }; if (at < found) return { result: 'again', found, at }; if (at > found) return { result: 'early', found, at }; return { result: at + 1 === hunt.stops.length ? 'last' : 'next', found: at + 1, at }; }
// Che cosa c'è scritto sul foglietto numero i, se si gioca senza telefono: l'indizio del prossimo, o il premio sull'ultimo.
export const noteText = (hunt, i) => (i + 1 < hunt.stops.length ? { clue: hunt.stops[i + 1].clue } : { prize: hunt.prize });
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i, CODE = /^[a-z0-9]{6,20}$/;
export const huntUrl = (origin, id, code) => (/^(?:https:\/\/[^/?#]+|http:\/\/localhost(?::\d+)?)$/i.test(origin || '') && UUID.test(id || '') && CODE.test(code || '') ? `${origin}/?caccia=${id}&t=${code}` : '');
export function huntFromUrl(search) { const q = new URLSearchParams(search || ''), id = q.get('caccia') || '', code = q.get('t') || ''; return UUID.test(id) && CODE.test(code) ? { id: id.toLowerCase(), code } : null; }
