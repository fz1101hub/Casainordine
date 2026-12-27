// Taglie e misure (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v114). Funzioni pure per app/Sizes.jsx e per
// i regali (app/Occasions.jsx): le taglie di ognuno, le misure di casa e «ci sta?».
export const SIZE_KINDS = Object.freeze(['top', 'bottom', 'dress', 'jacket', 'shoes', 'socks', 'underwear', 'hat', 'gloves', 'belt', 'ring', 'height', 'other']);
export const SPACE_KINDS = Object.freeze(['gap', 'room', 'window', 'door', 'paint', 'other']);
// Un litro di pittura copre circa dieci metri quadri a mano, e le mani sono due: una stima, sulla latta c'è il dato vero.
export const SIZE_LIMITS = Object.freeze({ sizes: 300, spaces: 300, who: 40, size: 30, note: 80, place: 60, name: 80, paint: 80, notes: 300, maxCm: 100000, checkDays: 120, clearance: 1, litreCovers: 10, coats: 2 });

const ISO = /^\d{4}-\d{2}-\d{2}$/, HEX = /^#[0-9a-f]{6}$/i;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const cm = value => { const text = String(value ?? '').trim().replace(',', '.'); return !text ? null : Number.isFinite(Number(text)) ? Math.round(Number(text) * 10) / 10 : NaN; };
const num = value => (value === null || value === undefined || value === '' ? null : Number(value));
const words = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const days = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);

// Le taglie persona per persona. old: di un bambino che cresce, segnata da più di quattro mesi.
export function peopleSizes(rows = [], today) {
  const people = new Map();
  for (const r of rows) { const key = r.who.trim().toLowerCase(); if (!people.has(key)) people.set(key, { who: r.who.trim(), rows: [] }); people.get(key).rows.push({ ...r, old: Boolean(r.growing) && days(r.measured_on, today) > SIZE_LIMITS.checkDays }); }
  return [...people.values()].map(p => ({ ...p, rows: p.rows.sort((a, b) => SIZE_KINDS.indexOf(a.kind) - SIZE_KINDS.indexOf(b.kind) || a.size.localeCompare(b.size)), check: p.rows.some(r => r.old) })).sort((a, b) => a.who.localeCompare(b.who));
}
// Le taglie della persona di cui parla un titolo («Compleanno di Luca», «Luca»): il nome tutto intero.
export function sizesFor(rows = [], title) {
  const inside = words(title);
  return rows.filter(r => { const name = words(r.who); return name.length > 0 && name.every(w => inside.includes(w)); }).sort((a, b) => SIZE_KINDS.indexOf(a.kind) - SIZE_KINDS.indexOf(b.kind));
}
// Stanze per nome, con prima gli spazi e in fondo i colori.
export function placeSpaces(rows = []) {
  const places = new Map();
  for (const r of rows) { const key = r.place.trim().toLowerCase(); if (!places.has(key)) places.set(key, { place: r.place.trim(), rows: [] }); places.get(key).rows.push(r); }
  return [...places.values()].map(p => ({ ...p, rows: p.rows.sort((a, b) => SPACE_KINDS.indexOf(a.kind) - SPACE_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name)) })).sort((a, b) => a.place.localeCompare(b.place));
}
// Una stanza: metri quadri del pavimento e delle pareti, giro del battiscopa, litri di pittura per due mani.
export function roomNumbers(space) {
  const w = num(space.width_cm), d = num(space.depth_cm), h = num(space.height_cm); if (space.kind !== 'room' || !w || !d) return null;
  const walls = h ? 2 * (w + d) * h / 1e4 : null;
  return { floor: w * d / 1e4, around: 2 * (w + d) / 100, walls, litres: walls ? Math.ceil(walls * SIZE_LIMITS.coats / SIZE_LIMITS.litreCovers * 2) / 2 : null };
}

// «Ci sta?»: la cosa da comprare in ogni spazio e per ogni porta. In uno spazio può girare di un quarto, con un centimetro
// d'aria; una porta si passa di taglio, se le due misure più piccole ci entrano. fits: true, false, oppure
// null se manca una misura per dirlo.
export function whereItFits(spaces = [], item = {}) {
  const w = num(item.width), d = num(item.depth), h = num(item.height), gap = SIZE_LIMITS.clearance; if (!(w > 0) || !(h > 0)) return [];
  const into = (space, a, b) => { const checks = [[a, num(space.width_cm)], [b, num(space.depth_cm)], [h, num(space.height_cm)]]; if (checks.some(([need, room]) => need && room && need + gap > room)) return false; return checks.some(([need, room]) => need && !room) || !d ? null : true; };
  return spaces.filter(s => ['gap', 'door', 'room'].includes(s.kind)).map(space => {
    if (space.kind === 'door') {
      const [small, middle] = [w, d, h].filter(Boolean).sort((a, b) => a - b), width = num(space.width_cm), height = num(space.height_cm);
      return { space, turned: false, fits: !d || !width || !height ? null : small + gap <= Math.min(width, height) && middle + gap <= Math.max(width, height) };
    }
    const straight = into(space, w, d); if (straight !== false) return { space, turned: false, fits: straight };
    const turned = d ? into(space, d, w) : false; return { space, turned: turned !== false, fits: turned };
  }).sort((a, b) => ['true', 'null', 'false'].indexOf(String(a.fits)) - ['true', 'null', 'false'].indexOf(String(b.fits)) || a.space.place.localeCompare(b.space.place));
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeSize(form = {}, { today } = {}) {
  const L = SIZE_LIMITS, who = clean(form.who, L.who), size = clean(form.size, L.size), measured_on = form.measured_on || today;
  if (!who) return { error: 'sizes.error.who' };
  if (!size) return { error: 'sizes.error.size' };
  if (!valid(measured_on) || measured_on > today) return { error: 'sizes.error.date' };
  return { value: { who, kind: SIZE_KINDS.includes(form.kind) ? form.kind : 'other', size, note: clean(form.note, L.note), growing: form.growing === true, measured_on } };
}
export function normalizeSpace(form = {}) {
  const L = SIZE_LIMITS, place = clean(form.place, L.place), kind = SPACE_KINDS.includes(form.kind) ? form.kind : 'other', paint = kind === 'paint', name = clean(form.name, L.name), notes = clean(form.notes, L.notes);
  if (!place) return { error: 'sizes.error.place' };
  const [width_cm, depth_cm, height_cm] = paint ? [null, null, null] : [form.width, form.depth, form.height].map(cm);
  if ([width_cm, depth_cm, height_cm].some(v => v !== null && !(v > 0 && v <= L.maxCm))) return { error: 'sizes.error.measure' };
  const paint_code = paint ? clean(form.paint_code, L.paint) : '', paint_hex = paint && HEX.test(form.paint_hex || '') ? form.paint_hex.toLowerCase() : null;
  if (paint ? !paint_code && !paint_hex : width_cm === null && depth_cm === null && height_cm === null) return { error: paint ? 'sizes.error.paint' : 'sizes.error.measure' };
  return { value: { place, kind, name, width_cm, depth_cm, height_cm, paint_code, paint_hex, notes } };
}
