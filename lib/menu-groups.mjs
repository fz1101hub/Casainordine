// Menu laterale in gruppi (scelta dell'utente, 23 novembre 2026: «Raggruppa voci»).
// In alto le tre viste generali, in fondo le Impostazioni; il resto in quattro gruppi che si
// aprono e chiudono. Il gruppo della pagina aperta si apre da solo; gli altri restano come li ha
// lasciati la persona su questo dispositivo.
// L'Agenda (1° dicembre 2026) è tra le viste generali: raccoglie le scadenze di tutte le sezioni.
// Il Resoconto dell'anno (1° dicembre 2026, sera) anche: riassume le uscite di tutte le sezioni.
export const MENU_TOP = Object.freeze(['dashboard', 'agenda', 'overview', 'year', 'control']);
export const MENU_BOTTOM = Object.freeze(['settings']);
export const MENU_GROUPS = Object.freeze([
  { id: 'money', items: ['bills', 'utilities', 'installments', 'payments', 'contracts', 'pagopa', 'budget', 'savings', 'staff', 'radar', 'fraud', 'taxes'] },
  { id: 'home', items: ['properties', 'maintenance', 'seasonal', 'professionals', 'projects', 'replacement', 'archive', 'inventory', 'waste', 'passport', 'rental', 'condo'] },
  { id: 'family', items: ['tasks', 'household', 'health', 'iddocs', 'shopping', 'stock', 'garden', 'pets', 'vehicles', 'occasions', 'vacation', 'sos'] },
  // «La casa in 5 minuti» è con gli avvisi dal 26 novembre 2026, per fare posto ai Documenti di famiglia.
  // Il «Simulatore spese» è tra gli strumenti dal 26 novembre 2026, per fare posto a Rate e scadenze.
  // I «QR degli oggetti» sono tra gli strumenti dal 24 dicembre 2026, per fare posto alla Raccolta differenziata.
  // «Consumi e previsioni» è tra gli strumenti dal 24 dicembre 2026 (con il Simulatore), per fare posto a «Colf, babysitter e badanti».
  // Le «Decisioni di famiglia» sono tra gli strumenti dal 24 dicembre 2026, per fare posto a Compleanni e ricorrenze.
  // Il «Trasloco» è tra gli strumenti dal 24 dicembre 2026, per fare posto al Condominio.
  { id: 'tools', items: ['briefing', 'simulator', 'alerts', 'automations', 'monitor', 'connect', 'offline', 'history', 'tags', 'insights', 'decisions', 'moving'] },
]);
const STORAGE_KEY = 'cio-menu-groups';
const GROUP_IDS = new Set(MENU_GROUPS.map(g => g.id));

export function menuGroupOf(page) {
  return MENU_GROUPS.find(g => g.items.includes(page))?.id || null;
}

export function readOpenGroups(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter(id => GROUP_IDS.has(id)) : [];
  } catch { return []; }
}

export function saveOpenGroups(storage, open) {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify([...new Set(open)].filter(id => GROUP_IDS.has(id)))); } catch {}
}

export function toggleGroup(open, id) {
  return open.includes(id) ? open.filter(x => x !== id) : [...open, id];
}

// Aprendo una pagina il suo gruppo si apre (senza chiudere gli altri).
export function withPageGroup(open, page) {
  const group = menuGroupOf(page);
  return group && !open.includes(group) ? [...open, group] : open;
}
