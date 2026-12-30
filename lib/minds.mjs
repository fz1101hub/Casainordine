// «Chi pensa a tutto» (scelta dell'utente del 29 dicembre 2026, giro 26; migrate_v134): non chi fa le cose, ma chi se le ricorda, le
// organizza e le prenota. Ogni voce ha chi ci pensa, chi la fa e quanto pesa. Serve per ridividersele: si passa una cosa intera,
// pensiero compreso. Niente voti e niente classifiche. Funzioni pure.
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const MIND_AREAS = Object.freeze(['school', 'health', 'food', 'home', 'money', 'papers', 'social', 'clothes', 'holidays', 'animals', 'care', 'other']);
export const MIND_LIMITS = Object.freeze({ items: 300, title: 120, name: 60, notes: 300 });
// Le voci da cui partire: quelle che di solito nessuno vede. Il numero è quanto pesano.
export const MIND_IDEAS = Object.freeze([['school', 'forms', 2], ['school', 'chats', 2], ['school', 'talks', 1], ['health', 'visits', 3], ['health', 'medicines', 1], ['food', 'menu', 3], ['food', 'runsout', 2], ['home', 'repairs', 2], ['home', 'cleaning', 2], ['money', 'bills', 2], ['papers', 'renewals', 2], ['papers', 'bookings', 1], ['social', 'gifts', 2], ['social', 'relatives', 1], ['clothes', 'season', 2], ['holidays', 'trips', 3], ['holidays', 'camps', 3], ['animals', 'vet', 1]].map(Object.freeze));
const same = (a, b) => plain(a) === plain(b), plain = t => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export function normalizeMind(form = {}) { const title = clean(form.title, MIND_LIMITS.title), weight = Number(form.weight); if (!title) return { error: 'minds.error.title' }; return { value: { title, area: MIND_AREAS.includes(form.area) ? form.area : 'other', thinks: clean(form.thinks, MIND_LIMITS.name), does: clean(form.does, MIND_LIMITS.name), weight: [1, 2, 3].includes(weight) ? weight : 2, notes: clean(form.notes, MIND_LIMITS.notes) } }; }
export function mindPeople(rows = [], members = []) { const out = []; for (const name of [...members, ...rows.flatMap(r => [r.thinks, r.does])]) if (name && !out.some(x => same(x, name))) out.push(name); return out; }
// Per persona: quante cose ha in testa e quanto pesano, e quante ne fa. share: la parte dei pensieri, da 0 a 1.
export function mindShares(rows = [], people = []) { const total = rows.filter(r => r.thinks).reduce((s, r) => s + r.weight, 0); return people.map(name => { const thinks = rows.filter(r => same(r.thinks, name)), does = rows.filter(r => same(r.does, name)), load = thinks.reduce((s, r) => s + r.weight, 0); return { name, thinks: thinks.length, load, does: does.length, share: total ? load / total : 0 }; }).sort((a, b) => b.load - a.load || a.name.localeCompare(b.name)); }
// Se una persona ha in testa più di metà di tutto (e abbastanza di più dell'altra), quali cose potrebbe passare: quelle a cui pensa lei
// ma che già fa un altro, poi le altre. Si propone a chi ne fa già qualcuna, altrimenti a chi ne ha meno. Si passa finché i due sono
// vicini.
export function mindIdeas(rows = [], people = [], limit = 4) {
  const shares = mindShares(rows, people); if (shares.length < 2) return null; const most = shares[0], hers = rows.filter(r => same(r.thinks, most.name)), already = s => hers.filter(r => same(r.does, s.name)).length, least = shares.slice(1).filter(s => most.load - s.load >= 4).sort((a, b) => already(b) - already(a) || a.load - b.load || a.name.localeCompare(b.name))[0]; if (!least) return null; if (most.load < 6 || most.share < 0.6) return null;
  let gap = most.load - least.load; const out = []; for (const r of hers.sort((a, b) => Number(same(b.does, least.name)) - Number(same(a.does, least.name)) || a.weight - b.weight || a.title.localeCompare(b.title))) { if (out.length >= limit || gap < 3) break; if (Math.abs(gap - 2 * r.weight) >= gap) continue; out.push(r); gap = Math.abs(gap - 2 * r.weight); } return out.length ? { from: most.name, to: least.name, items: out } : null;
}
export const byArea = rows => MIND_AREAS.map(area => ({ area, items: rows.filter(r => r.area === area).sort((a, b) => a.title.localeCompare(b.title)) })).filter(a => a.items.length);
// Chi ha scritto le cose nell'app negli ultimi giorni: { user_id: numero }.
export function writtenBy(lists = [], from) { const out = new Map(); for (const r of lists.flat()) if (r.user_id && String(r.created_at || '').slice(0, 10) >= from) out.set(r.user_id, (out.get(r.user_id) || 0) + 1); return [...out].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count); }
