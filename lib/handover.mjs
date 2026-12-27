// «Se non ci sono io» (scelta dell'utente del 27 dicembre 2026, giro 18; migrate_v115). Funzioni pure per app/Handover.jsx:
// le note scritte a mano e quello che la pagina mette insieme da sola (che cosa pagare, chi chiamare, contratti).
// Niente password: una nota che ne contiene una si rifiuta, chiedendo di scrivere dove è custodita.
import { addDaysISO } from './dates.mjs';
import { linkedContacts, mailLink, telLink, withTrades } from './contacts.mjs';
import { nextExpiry } from './policies.mjs';
import { spendingForecast } from './spending-forecast.mjs';

export const HANDOVER_TOPICS = Object.freeze(['documents', 'keys', 'home', 'bank', 'people', 'children', 'pets', 'other']);
export const HANDOVER_LIMITS = Object.freeze({ notes: 60, title: 80, body: 1500, days: 60, staleDays: 180 });

const line = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const lines = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const WORD = '(?:password|passcode|pin|puk|cvv|cvc|codice segreto|codice di accesso|contrase(?:ñ|n)a|c[oó]digo secreto|mot de passe|code secret|passwort|kennwort|geheimzahl|senha|palavra-passe|c[oó]digo secreto)';
const ASSIGNED = new RegExp(`(?:^|[^\\p{L}])${WORD}\\s*[:=]\\s*\\S`, 'iu'), SAID = new RegExp(`(?:^|[^\\p{L}])${WORD}\\s+(?:[èeé]|is|es|est|ist)?\\s*\\S*\\d`, 'iu');

// Sembra un segreto? «PIN: 1234», «la password è gatto7», il numero di una carta. Un IBAN o un telefono no.
export function looksSecret(text) {
  const value = String(text || ''), rest = value.replace(/\b[A-Z]{2}\d{2}(?:\s?[0-9A-Z]{1,4}){3,8}\b/gi, ' ');
  return ASSIGNED.test(value) || SAID.test(value) || /(?:\d[ .-]?){13,}/.test(rest);
}
// Le note per argomento, e gli argomenti ancora da scrivere.
export function handoverNotes(notes = []) {
  const groups = HANDOVER_TOPICS.map(topic => ({ topic, notes: notes.filter(n => n.topic === topic).sort((a, b) => a.title.localeCompare(b.title) || String(a.id).localeCompare(String(b.id))) })).filter(g => g.notes.length);
  return { groups, missing: HANDOVER_TOPICS.filter(t => t !== 'other' && !notes.some(n => n.topic === t)) };
}
// L'ultima volta che si è scritto qualcosa; stale: più di sei mesi fa.
export function lastTouched(notes = [], today) {
  const last = notes.map(n => String(n.updated_at || n.created_at || '').slice(0, 10)).filter(Boolean).sort().at(-1) || null;
  return { on: last, stale: Boolean(last) && last < addDaysISO(today, -HANDOVER_LIMITS.staleDays) };
}
// Che cosa c'è da pagare da oggi ai prossimi sessanta giorni, con le bollette scadute in cima.
export function toPay({ sources = {}, bills = [], utilities = [] } = {}, today, days = HANDOVER_LIMITS.days) {
  const to = addDaysISO(today, days), forecast = spendingForecast({ ...sources, bills, utilities, installments: sources.upcoming, months: 4, today });
  const out = forecast.months.flatMap(m => m.items).filter(i => !i.paid && i.date && i.date <= to && (i.date >= today || i.part === 'bills' || i.part === 'installments')).map(i => ({ label: i.label, ...(i.category ? { category: i.category, supplier: i.supplier } : {}), date: i.date, cents: i.cents, estimate: Boolean(i.estimate), late: i.date < today }));
  const first = `${today.slice(0, 7)}-01`;
  for (const b of bills) { const cents = Math.round(Number(b.amount) * 100); if (!b.paid_at && !b.is_estimate && b.due_date && b.due_date < first && cents > 0) out.push({ label: b.title || b.supplier || '', date: b.due_date, cents, estimate: false, late: true }); }
  out.sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents);
  return { rows: out, cents: out.reduce((s, x) => s + x.cents, 0) };
}
// Chi chiamare: i preferiti della Rubrica, poi professionisti, scuola e amministratore, assicurazioni e fornitori di pellet.
export function handoverPeople({ contacts = [], professionals = [], condos = [], students = [], policies = [], heating = [] } = {}, tr = null) {
  const favorites = contacts.filter(c => c.favorite), rest = favorites.length ? favorites : contacts;
  const list = [...[...rest].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12).map(c => ({ id: `contact-${c.id}`, name: c.name, role: c.role || '', phone: c.phone || c.phone2 || '', email: c.email || '' })), ...withTrades(linkedContacts({ professionals, condos, students }), tr),
    ...policies.filter(p => !p.ended_on && (p.claim_phone || p.claim_email)).map(p => ({ id: `policy-${p.id}`, name: p.company || p.name, role: p.name, policy: true, phone: p.claim_phone || '', email: p.claim_email || '' })), ...heating.filter(h => h.phone).map(h => ({ id: `heating-${h.id}`, name: h.supplier || h.name, role: h.name, phone: h.phone, email: '' }))];
  const seen = new Set();
  return list.filter(c => { const key = `${c.name.toLowerCase()}|${c.phone.replace(/\D/g, '')}|${c.email.toLowerCase()}`; if ((!telLink(c.phone) && !mailLink(c.email)) || seen.has(key)) return false; seen.add(key); return true; });
}
// Contratti, polizze, mutui e utenze: chi, che cosa, e quando finisce o si rinnova.
export function handoverDeals({ contracts = [], policies = [], mortgages = [], utilities = [] } = {}, today) {
  const row = (id, kind, name, detail, date = null) => ({ id: `${kind}-${id}`, kind, name, detail: detail || '', date });
  const out = [...contracts.map(c => row(c.id, 'contract', c.supplier, c.service, c.renewal_on)), ...policies.filter(p => !p.ended_on).map(p => row(p.id, 'policy', p.name, [p.company, p.number].filter(Boolean).join(' · '), nextExpiry(p, today))), ...mortgages.map(m => row(m.id, 'mortgage', m.name, m.bank))];
  // Un'utenza con lo stesso fornitore di un contratto è già lì.
  const known = new Set(contracts.map(c => c.supplier.trim().toLowerCase()));
  for (const u of utilities) if (u.active !== false && u.supplier && !known.has(u.supplier.trim().toLowerCase())) { known.add(u.supplier.trim().toLowerCase()); out.push(row(u.id, 'utility', u.supplier, u.category)); }
  const order = ['mortgage', 'policy', 'contract', 'utility'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name));
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeNote(form = {}) {
  const title = line(form.title, HANDOVER_LIMITS.title), body = lines(form.body, HANDOVER_LIMITS.body);
  if (!title) return { error: 'handover.error.title' };
  if (!body) return { error: 'handover.error.body' };
  if (looksSecret(title) || looksSecret(body)) return { error: 'handover.error.secret' };
  return { value: { topic: HANDOVER_TOPICS.includes(form.topic) ? form.topic : 'other', title, body } };
}
