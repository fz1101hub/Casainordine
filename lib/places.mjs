// «Dove l'ho messo» (scelta dell'utente del 29 dicembre 2026, giro 24; migrate_v133_compiti_posti_gruppi.sql): stanze, mobili e
// scatole, uno dentro l'altro, e che cosa c'è in ognuno. Funzioni pure per app/Places.jsx. Un'etichetta porta solo l'indirizzo
// dell'app con l'identificativo del posto (?posto=…): chi la legge senza essere della casa non vede niente.
export const PLACE_KINDS = Object.freeze(['room', 'furniture', 'box', 'other']);
export const PLACE_LIMITS = Object.freeze({ places: 400, things: 4000, name: 80, code: 12, notes: 500, thing: 120, thingNotes: 300, depth: 8, atOnce: 60, results: 30 });
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const plain = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('’', "'").trim();
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
// Dal posto più grande a quello scelto. Un giro (non dovrebbe esserci: lo impedisce il database) si ferma da solo.
export function pathOf(id, places = []) {
  const by = new Map(places.map(p => [p.id, p])), out = [], seen = new Set(); let now = by.get(id);
  while (now && !seen.has(now.id)) { seen.add(now.id); out.unshift(now); now = by.get(now.parent_id); } return out;
}
export const label = place => [place.name, place.code].filter(Boolean).join(' · ');
export const pathText = (id, places) => pathOf(id, places).map(label).join(' › ');
// L'albero: { place, children }, prima le stanze.
export function placeTree(places = []) {
  const ids = new Set(places.map(p => p.id)), rank = p => PLACE_KINDS.indexOf(p.kind), sort = list => list.sort((a, b) => rank(a) - rank(b) || byName(a, b)), branch = (parent, seen) => sort(places.filter(p => (parent ? p.parent_id === parent : !p.parent_id || !ids.has(p.parent_id)))).filter(p => !seen.has(p.id)).map(place => ({ place, children: branch(place.id, new Set([...seen, place.id])) }));
  return branch(null, new Set());
}
// Il posto e tutti quelli dentro: non si può spostare un posto lì.
export function insideOf(id, places = []) { const out = new Set([id]); for (let more = true; more; ) { more = false; for (const p of places) if (p.parent_id && out.has(p.parent_id) && !out.has(p.id)) { out.add(p.id); more = true; } } return out; }
// L'elenco per scegliere un posto: ogni posto con dove sta, in ordine.
export const placeOptions = (places = [], not = new Set()) => { const out = [], walk = list => list.forEach(({ place, children }) => { if (!not.has(place.id)) out.push({ id: place.id, text: pathText(place.id, places) }); walk(children); }); walk(placeTree(places)); return out; };
export const thingsIn = (id, things = []) => things.filter(t => (t.place_id || null) === id).sort(byName);
export const thingsUnder = (id, places, things) => { const ids = insideOf(id, places); return things.filter(t => ids.has(t.place_id)).length; };
// Il numero della prossima scatola: quello dopo il più alto.
export const nextCode = (places = []) => String(Math.max(0, ...places.map(p => (/^\d{1,5}$/.test(p.code) ? Number(p.code) : 0))) + 1);
// «passaporti, guanti e sciarpe»: una cosa per virgola o per riga. «e» resta: «sale e pepe» è una cosa sola.
export function splitThings(text) { const seen = new Set(), out = []; for (const part of String(text ?? '').split(/[\n,;]+/)) { const name = clean(part.replace(/^\s*[-–•*]\s*/, ''), PLACE_LIMITS.thing); if (!name || seen.has(plain(name))) continue; seen.add(plain(name)); out.push(name); } return out.slice(0, PLACE_LIMITS.atOnce); }
export function normalizePlace(form = {}, places = []) {
  const name = clean(form.name, PLACE_LIMITS.name), parent = form.parent_id || null; if (!name) return { error: 'places.error.name' };
  if (parent && form.id && insideOf(form.id, places).has(parent)) return { error: 'places.error.inside' }; if (parent && pathOf(parent, places).length >= PLACE_LIMITS.depth - 1) return { error: 'places.error.deep' };
  return { value: { name, parent_id: parent, kind: PLACE_KINDS.includes(form.kind) ? form.kind : 'other', code: clean(form.code, PLACE_LIMITS.code), notes: clean(form.notes, PLACE_LIMITS.notes) } };
}
export function normalizeThing(form = {}) { const name = clean(form.name, PLACE_LIMITS.thing); return name ? { value: { name, place_id: form.place_id || null, notes: clean(form.notes, PLACE_LIMITS.thingNotes) } } : { error: 'places.error.thing' }; }
// Tutte le parole cercate devono esserci, nel nome, nelle note o nel posto; prima chi comincia così. Un plurale si trova dal singolare.
export function findThings(query, { things = [], places = [], elsewhere = [] } = {}) {
  const words = plain(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => (w.length > 4 ? w.slice(0, -1) : w)); if (!words.length) return [];
  const rows = [...things.map(t => ({ id: t.id, type: 'thing', name: t.name, notes: t.notes, where: pathText(t.place_id, places), row: t })), ...places.map(p => ({ id: p.id, type: 'place', name: label(p), notes: p.notes, where: pathOf(p.id, places).slice(0, -1).map(label).join(' › '), row: p })), ...elsewhere];
  return rows.map(r => { const name = plain(r.name), all = plain([r.name, r.notes, r.where].join(' ')); if (!words.every(w => all.includes(w))) return null; const inName = words.every(w => name.includes(w)); return { ...r, rank: (inName ? 0 : 4) + (inName && name.startsWith(words[0]) ? 0 : 1) + (r.type === 'thing' ? 0 : 1) }; }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).slice(0, PLACE_LIMITS.results);
}
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const placeFromUrl = search => { const id = new URLSearchParams(search || '').get('posto'); return id && UUID.test(id) ? id.toLowerCase() : ''; };
// Solo da un indirizzo sicuro (o dal proprio computer, nelle prove).
export const placeUrl = (origin, id) => (/^(?:https:\/\/[^/?#]+|http:\/\/localhost(?::\d+)?)$/i.test(origin || '') && UUID.test(id || '') ? `${origin}/?posto=${id}` : '');
