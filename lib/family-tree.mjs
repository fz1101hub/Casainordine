// Albero di famiglia (scelta dell'utente del 29 dicembre 2026, giro 26; migrate_v134): ogni persona ha al massimo due genitori e un
// compagno. Da questi legami si ricavano le generazioni e chi è chi («è la zia di Luca»). Le parole non dicono maschio o femmina,
// perché non lo si chiede. Funzioni pure.
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const TREE_LIMITS = Object.freeze({ people: 400, name: 80, place: 80, notes: 500 });
const parents = p => [p?.parent1_id, p?.parent2_id].filter(Boolean), index = people => new Map(people.map(p => [p.id, p]));
// La data scritta in tanti modi: «1942», «8/3/1942», «1942-03-08». '' se vuota, null se non si capisce.
export function readBorn(text) { const t = String(text ?? '').trim(); if (!t) return ''; if (/^\d{4}$/.test(t)) return t; const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t) || (/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)?.slice(0) || null); if (!m) return null; const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]], iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; return !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null; }
export const partnerOf = (person, people) => people.find(p => p.id === person.partner_id) || people.find(p => p.partner_id === person.id) || null;
export const childrenOfPerson = (id, people) => people.filter(p => parents(p).includes(id)).sort((a, b) => (a.born || '9').localeCompare(b.born || '9') || a.name.localeCompare(b.name));
// Quanti passi in su per arrivare a ogni antenato.
function ups(id, by) { const out = new Map([[id, 0]]), queue = [id]; while (queue.length) { const now = queue.shift(); for (const p of parents(by.get(now))) if (by.has(p) && !out.has(p)) { out.set(p, out.get(now) + 1); queue.push(p); } } return out; }
const BLOOD = { '1,0': 'parent', '2,0': 'grandparent', '0,1': 'child', '0,2': 'grandchild', '1,1': 'sibling', '2,1': 'uncle', '1,2': 'nephew', '2,2': 'cousin', '3,1': 'greatUncle' };
function blood(a, b, by) { const x = ups(a, by), y = ups(b, by); let best = null; for (const [id, up] of x) if (y.has(id)) { const down = y.get(id); if (!best || up + down < best[0] + best[1]) best = [up, down]; } if (!best) return ''; const key = best.join(); return BLOOD[key] || (best[1] === 0 ? 'greatGrandparent' : best[0] === 0 ? 'greatGrandchild' : 'relative'); }
// Chi è B per A: una chiave di traduzione, '' se non c'è un legame.
export function relation(a, b, people) {
  if (a === b) return 'self'; const by = index(people), direct = blood(a, b, by); if (direct) return direct; const A = by.get(a), B = by.get(b); if (!A || !B) return ''; const mine = partnerOf(A, people), theirs = partnerOf(B, people); if (mine?.id === b) return 'partner';
  const through = theirs && blood(a, theirs.id, by); if (through) return { parent: 'parentPartner', grandparent: 'grandparent', child: 'childInlaw', sibling: 'siblingInlaw', uncle: 'uncle', nephew: 'nephew', cousin: 'cousin' }[through] || 'relative';
  const side = mine && blood(mine.id, b, by); return side ? { parent: 'parentInlaw', child: 'partnerChild', sibling: 'siblingInlaw', grandparent: 'grandparent', grandchild: 'grandchild', nephew: 'nephew' }[side] || 'partnerSide' : '';
}
// La generazione di ognuno: 0 la più vecchia di ogni ramo; i compagni stanno insieme, i figli sotto. Si aggiusta finché non cambia.
export function generations(people = []) {
  const by = index(people), gen = new Map(people.map(p => [p.id, 0])); for (let n = 0, more = true; more && n < people.length + 2; n++) { more = false; for (const p of people) { const up = parents(p).filter(id => by.has(id)).map(id => gen.get(id) + 1), mate = partnerOf(p, people), want = Math.max(gen.get(p.id), ...up, mate ? gen.get(mate.id) : 0); if (want !== gen.get(p.id)) { gen.set(p.id, want); more = true; } } }
  // Un ramo entrato con un matrimonio parte da 0: si abbassa vicino ai suoi figli.
  for (let n = 0; n < people.length; n++) { let more = false; for (const p of people) { const mate = partnerOf(p, people), under = [...childrenOfPerson(p.id, people), ...(mate ? childrenOfPerson(mate.id, people) : [])].map(c => gen.get(c.id)); if (!under.length || parents(p).length || (mate && parents(mate).length)) continue; const want = Math.min(...under) - 1; if (want > gen.get(p.id)) { gen.set(p.id, want); if (mate) gen.set(mate.id, want); more = true; } } if (!more) break; }
  return gen;
}
// Le righe da disegnare: per generazione, coppie vicine, chi ha gli stessi genitori insieme. [{ level, groups: [[persona, compagno?]] }].
export function treeRows(people = [], focus = '') {
  const gen = generations(people), zero = focus && gen.has(focus) ? gen.get(focus) : Math.max(0, ...gen.values()), levels = [...new Set(gen.values())].sort((a, b) => a - b), born = p => p.born || '9999';
  return levels.map(level => { const row = people.filter(p => gen.get(p.id) === level), seen = new Set(), groups = []; for (const p of row.sort((a, b) => parents(a).join().localeCompare(parents(b).join()) || born(a).localeCompare(born(b)) || a.name.localeCompare(b.name))) { if (seen.has(p.id)) continue; seen.add(p.id); const mate = partnerOf(p, people); if (mate && !seen.has(mate.id) && gen.get(mate.id) === level) { seen.add(mate.id); groups.push([p, mate]); } else groups.push([p]); } return { level: level - zero, groups }; });
}
export function yearsOf(person, today) { const b = person.born, d = person.died; if (!b) return null; const end = d || today, full = b.length > 4 && end.length > 4, years = Number(end.slice(0, 4)) - Number(b.slice(0, 4)) - (full && end.slice(5) < b.slice(5) ? 1 : 0); return years >= 0 && years < 130 ? { years, about: !full } : null; }
export function normalizeRelative(form = {}, people = [], today = '') {
  const name = clean(form.name, TREE_LIMITS.name), born = readBorn(form.born), died = readBorn(form.died), ids = [form.partner_id, form.parent1_id, form.parent2_id].map(id => id || null), [partner_id, parent1_id, parent2_id] = ids; if (!name) return { error: 'tree.error.name' }; if (born === null || died === null || (born && today && born > today) || (born && died && died.slice(0, 4) < born.slice(0, 4))) return { error: 'tree.error.date' };
  if ((parent1_id && parent1_id === parent2_id) || (partner_id && [parent1_id, parent2_id].includes(partner_id))) return { error: 'tree.error.links' }; if (form.id) { const by = index(people); if (ids.includes(form.id) || [parent1_id, parent2_id].some(p => p && ups(p, by).has(form.id))) return { error: 'tree.error.links' }; }
  return { value: { name, born, died, place: clean(form.place, TREE_LIMITS.place), notes: clean(form.notes, TREE_LIMITS.notes), partner_id, parent1_id, parent2_id } };
}
// Dai compleanni e dalla rubrica: i nomi che non ci sono ancora.
export function treeSuggestions({ occasions = [], contacts = [] } = {}, people = []) { const plain = t => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim(), have = new Set(people.map(p => plain(p.name))), out = []; const add = (name, born) => { if (name && !have.has(plain(name))) { have.add(plain(name)); out.push({ name, born }); } }; for (const o of occasions) if (o.kind === 'birthday') add(o.name, o.since_year ? `${o.since_year}-${String(o.month).padStart(2, '0')}-${String(o.day).padStart(2, '0')}` : ''); for (const c of contacts) if (/nonn|zi[oa]\b|cugin|fratell|sorell|mamma|papa|suocer|cognat|grand|aunt|uncle|cousin|brother|sister|mum|dad|abuel|ti[oa]\b|prim[oa]|herman|tante|oncle|cousine|frere|soeur|oma\b|opa\b|onkel|cousin|bruder|schwester|avo\b|irma/.test(plain(`${c.role} ${c.name}`))) add(c.name, ''); return out.slice(0, 40); }
