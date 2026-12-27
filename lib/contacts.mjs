// Rubrica di famiglia (migrate_v101_rubrica.sql). Funzioni pure per app/Contacts.jsx: gruppi, ricerca, collegamenti per
// chiamare, scrivere e trovare la strada, e la scheda da salvare nei contatti del telefono.
import { TRADES } from './professionals.mjs';

export const CONTACT_CATEGORIES = Object.freeze(['health', 'school', 'family', 'neighbors', 'services', 'other']);
export const CONTACT_LIMITS = Object.freeze({ perSpace: 500, name: 80, role: 60, phone: 40, email: 160, address: 200, hours: 160, notes: 500 });
// Numero unico europeo: da ogni telefono, anche senza credito.
export const EMERGENCY_NUMBER = '112';

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digits = text => String(text ?? '').replace(/\D/g, '');

// «tel:» solo con cifre, +, * e #; meno di tre cifre non è un numero.
export function telLink(phone) {
  const value = String(phone ?? '').replace(/[^\d+*#]/g, '').replace(/(?!^)\+/g, '');
  return digits(value).length >= 3 ? `tel:${value}` : null;
}
export const mailLink = email => (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(String(email ?? '').trim()) ? `mailto:${encodeURIComponent(String(email).trim()).replace(/%40/g, '@')}` : null);
export const mapLink = address => (clean(address, 200) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean(address, 200))}` : null);

export function searchContacts(contacts = [], text = '') {
  const words = fold(text).split(/\s+/).filter(Boolean), number = digits(text);
  return !words.length ? contacts : contacts.filter(c => { const all = fold([c.name, c.role, c.email, c.address, c.notes].join(' ')); return words.every(w => all.includes(w)) || (number.length >= 3 && [c.phone, c.phone2].some(p => digits(p).includes(number))); });
}
// Preferiti in cima, poi una parte per categoria, in ordine alfabetico.
export function groupContacts(contacts = []) {
  const byName = (a, b) => a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id));
  return [{ id: 'favorite', contacts: contacts.filter(c => c.favorite).sort(byName) }, ...CONTACT_CATEGORIES.map(id => ({ id, contacts: contacts.filter(c => !c.favorite && (CONTACT_CATEGORIES.includes(c.category) ? c.category : 'other') === id).sort(byName) }))].filter(g => g.contacts.length);
}
// Nella scheda di scuola il contatto è una riga libera («segreteria 02 1234567, segreteria@scuola.it»): si prendono il
// primo numero e il primo indirizzo. Due fratelli nella stessa scuola fanno una voce sola.
export function schoolContacts(students = []) {
  const out = new Map();
  for (const s of students) {
    const text = String(s.contact ?? ''), email = text.match(/[^\s@<>"',;:()]+@[^\s@<>"',;:()]+\.[a-z]{2,}/i)?.[0] || '', phone = (text.replace(email, ' ').match(/\+?\d[\d\s./-]{4,}\d/)?.[0] || '').trim();
    const name = s.school || s.name, key = [name, phone, email].join('|').toLowerCase(), who = [s.name, s.class_name].filter(Boolean).join(' '), old = out.get(key);
    out.set(key, old ? { ...old, role: `${old.role}, ${who}` } : { id: `school-${s.id}`, tab: 'school', name, role: who, phone, email });
  }
  return [...out.values()];
}
// Il mestiere di un professionista si salva come chiave («plumber»): si legge nella lingua di chi guarda, con i testi della
// sezione «professional». tr nullo finché i testi non ci sono: meglio niente che la chiave.
export const withTrades = (contacts, tr) => contacts.map(c => (c.tab === 'professionals' && TRADES.includes(c.role) ? { ...c, role: tr ? tr('professional.trade.' + c.role) : '' } : c));
// Quelli che stanno già in altre sezioni: professionisti di fiducia, amministratori di condominio e scuole.
export function linkedContacts({ professionals = [], condos = [], students = [] } = {}) {
  return [...schoolContacts(students), ...professionals.map(p => ({ id: `professional-${p.id}`, tab: 'professionals', name: p.name, role: p.trade || '', phone: p.phone || '', email: p.email || '' })),
    ...condos.filter(c => c.admin_name || c.admin_phone || c.admin_email).map(c => ({ id: `condo-${c.id}`, tab: 'condo', name: c.admin_name || c.name, role: c.name, phone: c.admin_phone || '', email: c.admin_email || '', hours: c.admin_hours || '' }))]
    .filter(c => telLink(c.phone) || mailLink(c.email)).sort((a, b) => a.name.localeCompare(b.name));
}

// Scheda vCard 3.0 per i contatti del telefono.
export function vcard(c) {
  const esc = text => String(text ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:;${esc(c.name)};;;`, `FN:${esc(c.name)}`, c.role ? `TITLE:${esc(c.role)}` : '', c.phone ? `TEL;TYPE=VOICE,PREF:${esc(c.phone)}` : '', c.phone2 ? `TEL;TYPE=VOICE:${esc(c.phone2)}` : '',
    c.email ? `EMAIL:${esc(c.email)}` : '', c.address ? `ADR:;;${esc(c.address)};;;;` : '', [c.hours, c.notes].filter(Boolean).length ? `NOTE:${esc([c.hours, c.notes].filter(Boolean).join('\n'))}` : '', 'END:VCARD', ''].filter((line, i, all) => line || i === all.length - 1).join('\r\n');
}

// Controlli prima di salvare: { value } oppure { error } (chiave del testo).
export function normalizeContact(form = {}) {
  const value = { name: clean(form.name, CONTACT_LIMITS.name), role: clean(form.role, CONTACT_LIMITS.role), category: CONTACT_CATEGORIES.includes(form.category) ? form.category : 'other', phone: clean(form.phone, CONTACT_LIMITS.phone), phone2: clean(form.phone2, CONTACT_LIMITS.phone),
    email: clean(form.email, CONTACT_LIMITS.email), address: clean(form.address, CONTACT_LIMITS.address), hours: clean(form.hours, CONTACT_LIMITS.hours), notes: clean(form.notes, CONTACT_LIMITS.notes), favorite: form.favorite === true };
  if (!value.name) return { error: 'contacts.error.name' };
  if ([value.phone, value.phone2].some(p => p && !telLink(p))) return { error: 'contacts.error.phone' };
  if (value.email && !mailLink(value.email)) return { error: 'contacts.error.email' };
  if (!value.phone && !value.phone2 && !value.email && !value.address) return { error: 'contacts.error.empty' };
  return { value };
}
