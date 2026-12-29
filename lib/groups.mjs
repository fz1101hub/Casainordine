// Spese di gruppo (scelta dell'utente del 29 dicembre 2026, giro 24; migrate_v133): una vacanza o una cena con persone che non hanno
// l'app. Il gruppo ha un elenco di persone ([{id, name, ours}]: ours sono quelli di casa, che contano come uno solo); ogni riga dice
// chi ha pagato e per chi (shares: persona → peso). kind «transfer»: soldi già restituiti. Tutto in centesimi. Funzioni pure.
import { parseMoney } from './dates.mjs';

export const GROUP_LIMITS = Object.freeze({ groups: 60, costs: 1000, people: 30, title: 80, name: 40, notes: 500, cost: 120, maxCents: 100000000, weight: 1000 });
export const US = 'noi'; // nei conti finali: tutti quelli di casa insieme
const ISO = /^\d{4}-\d{2}-\d{2}$/, L = GROUP_LIMITS;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const fold = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const toCents = value => { const n = typeof value === 'number' ? value : parseMoney(value); return Number.isFinite(n) ? Math.round(n * 100) : null; };

// «Anna, Marco e Giulia»: un nome per persona, senza doppioni.
export function splitNames(text) {
  const names = []; for (const part of String(text || '').split(/[,;\n]+|\s+(?:e|ed|and|y|et|und)\s+/iu)) { const name = clean(part.replace(/^[-•*\s]+/, ''), L.name); if (name && !names.some(n => fold(n) === fold(name))) names.push(name); } return names;
}
// Codice libero per una persona nuova: non si riusa mai quello di chi è già in una spesa.
export function newPersonId(people, costs = []) {
  const used = new Set([...people.map(p => p.id), ...usedPeople(costs)]); let n = 1; while (used.has(`p${n}`)) n += 1; return `p${n}`;
}
export function addPeople(people, names, costs = []) {
  const list = [...people]; for (const name of names) if (!list.some(p => fold(p.name) === fold(name))) list.push({ id: newPersonId(list, costs), name, ours: false }); return list;
}
export const usedPeople = costs => new Set((costs || []).flatMap(c => [c.paid_by, ...Object.keys(c.shares || {})]));

export function normalizeGroup(form) {
  const people = (form.people || []).map(p => ({ id: p.id, name: clean(p.name, L.name), ours: Boolean(p.ours) })), title = clean(form.title, L.title);
  if (!title) return { error: 'groups.error.title' };
  if (people.some(p => !p.name)) return { error: 'groups.error.name' };
  if (people.length < 2) return { error: 'groups.error.people' };
  if (people.length > L.people) return { error: 'groups.error.many' };
  if (new Set(people.map(p => fold(p.name))).size < people.length) return { error: 'groups.error.twin' };
  if (!people.some(p => p.ours)) return { error: 'groups.error.ours' };
  return { value: { title, people, notes: clean(form.notes, L.notes) } };
}

// Il modulo di una spesa: `who` è l'elenco di per chi è, `weights` i pesi quando le parti non sono uguali («2» per una coppia).
export function normalizeCost(form, group) {
  const known = new Set((group?.people || []).map(p => p.id)), kind = form.kind === 'transfer' ? 'transfer' : 'cost', amount_cents = toCents(form.amount), title = clean(form.title, L.cost), who = [...new Set(form.who || [])].filter(id => known.has(id));
  if (kind === 'cost' && !title) return { error: 'groups.error.cost' };
  if (!amount_cents || amount_cents < 1 || amount_cents > L.maxCents) return { error: 'groups.error.amount' };
  if (!ISO.test(form.on_date || '')) return { error: 'groups.error.date' };
  if (!known.has(form.paid_by)) return { error: 'groups.error.payer' };
  if (!who.length || (kind === 'transfer' && (who.length !== 1 || who[0] === form.paid_by))) return { error: kind === 'transfer' ? 'groups.error.to' : 'groups.error.who' };
  const shares = {};
  for (const id of who) { const weight = kind === 'transfer' || !form.uneven ? 1 : Number(String(form.weights?.[id] ?? 1).replace(',', '.')); if (!Number.isFinite(weight) || weight <= 0 || weight > L.weight) return { error: 'groups.error.weight' }; shares[id] = Math.round(weight * 100) / 100 || 0.01; }
  return { value: { kind, title: kind === 'transfer' ? '' : title, on_date: form.on_date, amount_cents, paid_by: form.paid_by, shares } };
}
export const isUneven = shares => new Set(Object.values(shares || {})).size > 1;

// La spesa divisa al centesimo: la somma è sempre esatta. I centesimi che avanzano vanno alle parti più vicine al centesimo dopo.
export function splitCents(amount, shares) {
  const parts = Object.entries(shares || {}).map(([id, weight]) => [id, Number(weight)]).filter(([, w]) => w > 0), total = parts.reduce((s, [, w]) => s + w, 0), out = {};
  if (!total) return out;
  const exact = parts.map(([id, w]) => ({ id, value: amount * w / total })); let left = amount;
  for (const e of exact) { out[e.id] = Math.floor(e.value + 1e-9); left -= out[e.id]; }
  for (const e of [...exact].sort((a, b) => (b.value - out[b.id]) - (a.value - out[a.id]) || a.id.localeCompare(b.id, 'en', { numeric: true }))) { if (left <= 0) break; out[e.id] += 1; left -= 1; }
  return out;
}

// Per ogni persona: quanto ha pagato (spese), la sua parte, e il saldo con i soldi già restituiti. Sopra zero: deve avere.
export function balances(group, costs) {
  const rows = new Map((group?.people || []).map(p => [p.id, { ...p, paid: 0, part: 0, net: 0 }]));
  for (const c of costs || []) { const payer = rows.get(c.paid_by); if (payer) { payer.net += c.amount_cents; if (c.kind !== 'transfer') payer.paid += c.amount_cents; } for (const [id, cents] of Object.entries(splitCents(c.amount_cents, c.shares))) { const p = rows.get(id); if (p) { p.net -= cents; if (c.kind !== 'transfer') p.part += cents; } } }
  return [...rows.values()];
}
// Chi deve dare quanto a chi, con pochi passaggi. Quelli di casa contano come uno: from/to vale «noi».
export function settle(rows) {
  const parties = [], ours = rows.filter(r => r.ours); if (ours.length) parties.push({ id: US, net: ours.reduce((s, r) => s + r.net, 0) }); for (const r of rows) if (!r.ours) parties.push({ id: r.id, net: r.net });
  const moves = [], give = (from, to) => { const cents = Math.min(-from.net, to.net); from.net += cents; to.net -= cents; moves.push({ from: from.id, to: to.id, cents }); };
  // Prima chi si pareggia da solo con un altro, poi il debito più grande con il credito più grande.
  for (const from of parties) if (from.net < 0) { const to = parties.find(p => p.net === -from.net); if (to) give(from, to); }
  for (;;) { const from = parties.reduce((a, b) => (b.net < a.net ? b : a), { net: 0 }), to = parties.reduce((a, b) => (b.net > a.net ? b : a), { net: 0 }); if (!from.net || !to.net) break; give(from, to); }
  return moves;
}
// «Fatto»: la riga dei soldi restituiti. Per «noi» dà chi di casa ha il conto più indietro, e riceve chi è più avanti.
export function transferFor(move, rows, today) {
  const ours = rows.filter(r => r.ours), pick = (id, best) => (id === US ? [...ours].sort((a, b) => best * (a.net - b.net))[0]?.id : id), paid_by = pick(move.from, 1), to = pick(move.to, -1);
  return paid_by && to && paid_by !== to ? { kind: 'transfer', title: '', on_date: today, amount_cents: move.cents, paid_by, shares: { [to]: 1 } } : null;
}
export function groupTotals(group, costs) {
  const rows = balances(group, costs), ours = rows.filter(r => r.ours), sum = (list, key) => list.reduce((s, r) => s + r[key], 0);
  return { rows, moves: settle(rows), total: (costs || []).reduce((s, c) => s + (c.kind === 'transfer' ? 0 : c.amount_cents), 0), part: sum(ours, 'part'), paid: sum(ours, 'paid'), net: sum(ours, 'net') };
}
export const personName = (group, id) => (group?.people || []).find(p => p.id === id)?.name || '';
// Le più recenti in cima; nello stesso giorno l'ultima scritta.
export const newestFirst = costs => [...(costs || [])].sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id)));
export const groupOrder = groups => [...(groups || [])].sort((a, b) => Number(Boolean(a.closed_on)) - Number(Boolean(b.closed_on)) || String(b.closed_on || b.created_at || '').localeCompare(String(a.closed_on || a.created_at || '')));

// Il testo da mandare agli altri: solo nomi, spese e conti di questo gruppo.
export function groupText(group, costs, { tr, money, day, us }) {
  const { total, moves, rows } = groupTotals(group, costs), who = id => (id === US ? us : personName(group, id)), spent = [...(costs || [])].filter(c => c.kind !== 'transfer').sort((a, b) => a.on_date.localeCompare(b.on_date));
  return [group.title, tr('groups.text.total', { amount: money(total / 100) }), '', ...spent.map(c => `• ${day(c.on_date)}: ${c.title}, ${money(c.amount_cents / 100)} (${personName(group, c.paid_by)})`), ...(spent.length ? [''] : []), ...rows.map(r => tr('groups.text.person', { name: r.name, paid: money(r.paid / 100), part: money(r.part / 100) })), '', ...(moves.length ? moves.map(m => tr('groups.move', { from: who(m.from), to: who(m.to), amount: money(m.cents / 100) })) : [tr('groups.even')])].join('\n');
}
