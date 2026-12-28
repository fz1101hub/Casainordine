// Da vedere e da fare (scelta dell'utente del 28 dicembre 2026, giro 19; migrate_v121). Funzioni pure per app/Wishes.jsx, in
// «Eventi e bacheca»: film, libri, ristoranti e gite da provare, con il voto di ognuno prima e dopo.
// - Prima si dice «Mi va» o «Non mi va»; dopo, da una a cinque stelle e due parole.
// - «Scegli tu» pesca a caso: di più quello che va a tanti, e mai quello che a qualcuno non va, se c'è altro.
export const WISH_KINDS = Object.freeze(['film', 'series', 'book', 'restaurant', 'trip', 'show', 'game', 'other']);
export const WISH_LIMITS = Object.freeze({ perSpace: 500, title: 120, place: 120, link: 500, notes: 300, comment: 160 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const valid = iso => typeof iso === 'string' && ISO.test(iso) && iso >= '2000-01-01' && !Number.isNaN(Date.parse(`${iso}T12:00:00Z`)) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// I voti di un'idea: { all, yes, no, mine, stars } (stars: la media, a mezze stelle; null se nessuno le ha date).
export function tally(wish, votes = [], me = null) {
  const all = votes.filter(v => v.wish_id === wish.id), given = all.map(v => Number(v.stars)).filter(n => n > 0);
  return { all, yes: all.filter(v => v.wants === 1), no: all.filter(v => v.wants === -1), mine: all.find(v => v.user_id === me) || null, stars: given.length ? Math.round((given.reduce((s, n) => s + n, 0) / given.length) * 2) / 2 : null };
}
// Da provare: prima quello che va a più persone. Già fatte: dall'ultima.
export function wishLists(wishes = [], votes = [], me = null, kind = '') {
  const rows = wishes.filter(w => !kind || w.kind === kind).map(wish => ({ wish, votes: tally(wish, votes, me) }));
  return { todo: rows.filter(r => !r.wish.done_on).sort((a, b) => (b.votes.yes.length - b.votes.no.length) - (a.votes.yes.length - a.votes.no.length) || String(b.wish.created_at || '').localeCompare(String(a.wish.created_at || '')) || a.wish.title.localeCompare(b.wish.title)),
    done: rows.filter(r => r.wish.done_on).sort((a, b) => b.wish.done_on.localeCompare(a.wish.done_on) || a.wish.title.localeCompare(b.wish.title)) };
}
// random: un numero fra 0 e 1. last: l'ultima pescata, da non ripetere subito.
export function pickOne(rows = [], random = 0, last = null) {
  const others = rows.length > 1 ? rows.filter(r => r.wish.id !== last) : rows, happy = others.filter(r => !r.votes.no.length), from = happy.length ? happy : others; if (!from.length) return null;
  const weights = from.map(r => 1 + 2 * r.votes.yes.length), total = weights.reduce((s, n) => s + n, 0); let left = random * total;
  for (let i = 0; i < from.length; i++) { left -= weights[i]; if (left < 0) return from[i]; } return from.at(-1);
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeWish(form = {}) {
  const L = WISH_LIMITS, title = clean(form.title, L.title); let link = clean(form.link, L.link); if (!title) return { error: 'wishes.error.title' };
  if (link && !/^[a-z][a-z0-9+.-]*:/i.test(link)) link = `https://${link}`;
  if (link) { try { const url = new URL(link); if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return { error: 'wishes.error.link' }; } catch { return { error: 'wishes.error.link' }; } }
  return { value: { title, kind: WISH_KINDS.includes(form.kind) ? form.kind : 'other', place: clean(form.place, L.place), link, notes: clean(form.notes, L.notes) } };
}
export function normalizeDone(form = {}, { today } = {}) {
  const stars = form.stars ? Number(form.stars) : null; if (!valid(form.done_on) || form.done_on > today) return { error: 'wishes.error.date' };
  if (stars !== null && (!Number.isInteger(stars) || stars < 1 || stars > 5)) return { error: 'wishes.error.stars' };
  return { value: { done_on: form.done_on, stars, comment: clean(form.comment, WISH_LIMITS.comment) } };
}
