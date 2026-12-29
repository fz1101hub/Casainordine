// La mappa della casa (scelta dell'utente del 29 dicembre 2026, giro 26; home_places.plan, migrate_v134): le stanze di «Dove l'ho
// messo» disegnate su una griglia, piano per piano. Si toccano per vedere che cosa c'è: cose, colori, garanzie, ricambi. Funzioni pure.
import { insideOf, plain, thingsUnder } from './places.mjs';

export const MAP = Object.freeze({ cols: 20, rows: 40, min: 2, start: Object.freeze([6, 5]), floors: Object.freeze([-3, 20]) });
const clamp = (n, a, b) => Math.min(b, Math.max(a, Math.round(n)));
export function tidyPlan(plan) { if (!plan) return null; const w = clamp(plan.w, MAP.min, MAP.cols), h = clamp(plan.h, MAP.min, MAP.rows); return { x: clamp(plan.x, 0, MAP.cols - w), y: clamp(plan.y, 0, MAP.rows - h), w, h, floor: clamp(plan.floor || 0, ...MAP.floors) }; }
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const roomsOf = (places = []) => places.filter(p => p.kind === 'room');
export const roomsOn = (places, floor) => roomsOf(places).filter(p => p.plan && p.plan.floor === floor).sort((a, b) => a.plan.y - b.plan.y || a.plan.x - b.plan.x);
export const unplaced = places => roomsOf(places).filter(p => !p.plan).sort((a, b) => a.name.localeCompare(b.name));
export const floorsOf = places => [...new Set(roomsOf(places).filter(p => p.plan).map(p => p.plan.floor))].sort((a, b) => b - a);
// Il primo posto libero per una stanza nuova; se la griglia è piena finisce sotto.
export function freeSpot(places, floor, [w, h] = MAP.start) { const taken = roomsOn(places, floor).map(p => p.plan); for (let y = 0; y <= MAP.rows - h; y++) for (let x = 0; x <= MAP.cols - w; x++) { const spot = { x, y, w, h, floor }; if (!taken.some(t => hits(t, spot))) return spot; } return { x: 0, y: MAP.rows - h, w, h, floor }; }
// Una mossa: left, right, up, down (sposta), wider, narrower, taller, shorter (misura).
export function nudge(plan, step) { const d = { left: { x: -1 }, right: { x: 1 }, up: { y: -1 }, down: { y: 1 }, wider: { w: 1 }, narrower: { w: -1 }, taller: { h: 1 }, shorter: { h: -1 } }[step] || {}; const next = { ...plan }; for (const [k, n] of Object.entries(d)) next[k] += n; if (next.x + next.w > MAP.cols) next.x = MAP.cols - next.w; return tidyPlan(next); }
export const samePlan = (a, b) => Boolean(a && b) && ['x', 'y', 'w', 'h', 'floor'].every(k => a[k] === b[k]);
export const mapRows = rooms => Math.min(MAP.rows, Math.max(12, ...rooms.map(r => r.plan.y + r.plan.h + 1)));
// La stessa stanza scritta altrove («camera Luca», «Camera di Luca»): tutte le parole di una stanno nell'altra.
const words = text => plain(text).split(/[^\p{L}\p{N}]+/u).filter(w => w && !['di', 'del', 'della', 'dei', 'da', 'the', 'of', 'de', 'la', 'le', 'du', 'der', 'die', 'das', 'do', 'el', 'il', 'lo'].includes(w));
export function sameRoom(a, b) { const x = words(a), y = words(b); if (!x.length || !y.length) return false; const [few, many] = x.length <= y.length ? [x, y] : [y, x]; return few.every(w => many.includes(w)); }
// Che cosa c'è in una stanza: { things, furniture, count, others: [{ type, id, title, detail, tab }] }.
export function roomContent(room, { places = [], things = [], spaces = [], materials = [], inventory = [], assets = [] } = {}, today = '') {
  const ids = insideOf(room.id, places), own = things.filter(t => ids.has(t.place_id)).sort((a, b) => a.name.localeCompare(b.name)), here = list => list.filter(r => sameRoom(r.place ?? r.room, room.name));
  return { things: own, furniture: places.filter(p => p.parent_id === room.id), count: thingsUnder(room.id, places, things), others: [
    ...here(spaces).map(s => ({ type: s.kind === 'paint' ? 'paint' : 'measure', id: s.id, title: s.name, detail: [s.paint_code, ...[s.width_cm, s.depth_cm, s.height_cm].filter(Boolean).map(Number)].filter(Boolean).join(s.kind === 'paint' ? ' · ' : ' × '), hex: /^#[0-9a-f]{6}$/i.test(s.paint_hex || '') ? s.paint_hex : '', tab: 'sizes' })),
    ...here(materials).map(m => ({ type: 'material', id: m.id, title: m.name, detail: [m.brand, m.code, m.spec].filter(Boolean).join(' · '), hex: '', tab: 'sizes' })),
    ...here(assets).map(a => ({ type: a.warranty_until && a.warranty_until >= today ? 'warranty' : 'asset', id: a.id, title: a.name, detail: a.warranty_until && a.warranty_until >= today ? a.warranty_until : '', hex: '', tab: 'maintenance' })),
    ...here(inventory).map(i => ({ type: 'inventory', id: i.id, title: i.name, detail: '', hex: '', tab: 'inventory' }))] };
}
