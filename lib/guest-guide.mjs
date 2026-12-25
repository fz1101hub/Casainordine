// Guida per gli ospiti (migrate_v93_guida_ospiti.sql): Wi-Fi con il codice da inquadrare, istruzioni della
// casa, numeri utili e link a scadenza. Funzioni pure: le usano la sezione (app/GuestGuide.jsx) e la pagina
// aperta dal link (app/ospiti/[token]/page.jsx).
export const WIFI_SECURITY = Object.freeze(['WPA', 'WEP', 'nopass']);
export const LINK_DAYS = Object.freeze([1, 3, 7, 14, 30, 90]);
export const GUIDE_LIMITS = Object.freeze({ guides: 10, items: 80, links: 20, name: 80, welcome: 1000, address: 200, wifiBytes: 32, wifiPassword: 63, title: 80, body: 2000, phone: 40, label: 60 });
// Argomenti suggeriti (testi guide.topic.*): un tocco e il titolo è scritto.
export const TOPICS = Object.freeze(['arrival', 'heating', 'water', 'appliances', 'waste', 'rules', 'parking', 'pets', 'plants', 'leaving']);
export const GUEST_TOKEN = /^[0-9a-f]{64}$/;

// Una riga, senza caratteri di controllo o che cambiano verso al testo.
const line = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Più righe: gli a capo restano, al massimo due di fila.
const lines = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const bytes = text => new TextEncoder().encode(text).length;
export const dialable = phone => String(phone || '').replace(/[^\d+*#]/g, '');

// Il testo del codice QR che i telefoni riconoscono («Connetti alla rete…»). Vuoto senza nome della rete.
const escape = text => String(text).replace(/([\\;,:"])/g, '\\$1');
export function wifiCode(guide) {
  if (!guide?.wifi_name) return '';
  const open = guide.wifi_security === 'nopass' || !guide.wifi_password;
  return `WIFI:T:${open ? 'nopass' : guide.wifi_security === 'WEP' ? 'WEP' : 'WPA'};S:${escape(guide.wifi_name)};${open ? '' : `P:${escape(guide.wifi_password)};`}${guide.wifi_hidden ? 'H:true;' : ''};`;
}

const order = (a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id || '').localeCompare(String(b.id || ''));
export function guideParts(items = [], { sitter = true } = {}) {
  const shown = [...items].filter(i => sitter || !i.sitter_only).sort(order);
  return { infos: shown.filter(i => i.kind === 'info'), phones: shown.filter(i => i.kind === 'phone') };
}
export const nextPosition = items => Math.min(1000, items.reduce((max, i) => Math.max(max, Number(i.position) || 0), 0) + 1);
// Sposta una voce tra quelle dello stesso tipo: le righe da salvare, con le posizioni nuove di tutte.
export function moveItem(items, id, direction) {
  const item = items.find(i => i.id === id);
  if (!item) return [];
  const list = items.filter(i => i.kind === item.kind).sort(order), from = list.findIndex(i => i.id === id), to = from + direction;
  if (to < 0 || to >= list.length) return [];
  [list[from], list[to]] = [list[to], list[from]];
  return list.map((i, n) => ({ ...i, position: n + 1 })).filter(i => i.position !== items.find(x => x.id === i.id).position);
}

export function linkState(link, now = Date.now()) {
  return link.revoked_at ? 'revoked' : Date.parse(link.expires_at) <= now ? 'expired' : 'active';
}
export const guestUrl = (origin, token) => (GUEST_TOKEN.test(token || '') ? `${origin}/ospiti/${token}` : '');

// ===== Controlli prima di salvare: { value } oppure { error } (chiave del testo) =====
export function normalizeGuide(form = {}) {
  const name = line(form.name, GUIDE_LIMITS.name);
  if (!name) return { error: 'guide.error.name' };
  return { value: { name, welcome: lines(form.welcome, GUIDE_LIMITS.welcome), address: line(form.address, GUIDE_LIMITS.address) } };
}
export function normalizeWifi(form = {}) {
  const wifi_security = WIFI_SECURITY.includes(form.wifi_security) ? form.wifi_security : 'WPA', wifi_name = String(form.wifi_name ?? '').trim();
  // La password così com'è: gli spazi dentro contano.
  const wifi_password = wifi_security === 'nopass' ? '' : String(form.wifi_password ?? '').trim();
  if (/[\u0000-\u001f\u007f]/.test(wifi_name + wifi_password)) return { error: 'guide.error.wifiName' };
  if (bytes(wifi_name) > GUIDE_LIMITS.wifiBytes || (!wifi_name && wifi_password)) return { error: 'guide.error.wifiName' };
  if (wifi_password.length > GUIDE_LIMITS.wifiPassword || (wifi_security === 'WPA' && wifi_password && wifi_password.length < 8)) return { error: 'guide.error.wifiPassword' };
  return { value: { wifi_name, wifi_password, wifi_security, wifi_hidden: Boolean(form.wifi_hidden) } };
}
export function normalizeGuideItem(form = {}) {
  const phoneItem = form.kind === 'phone', title = line(form.title, GUIDE_LIMITS.title), body = lines(form.body, GUIDE_LIMITS.body), phone = phoneItem ? line(form.phone, GUIDE_LIMITS.phone) : '';
  if (title.length < 2) return { error: phoneItem ? 'guide.error.who' : 'guide.error.title' };
  if (phoneItem ? dialable(phone).length < 2 : !body) return { error: phoneItem ? 'guide.error.phone' : 'guide.error.body' };
  return { value: { title, body, phone, sitter_only: Boolean(form.sitter_only) } };
}
