// Menu laterale in gruppi (scelta dell'utente, 23 novembre 2026: «Raggruppa voci»).
// In alto le tre viste generali, in fondo le Impostazioni; il resto in gruppi che si
// aprono e chiudono. Il gruppo della pagina aperta si apre da solo; gli altri restano come li ha
// lasciati la persona su questo dispositivo.
// L'Agenda (1° dicembre 2026) è tra le viste generali: raccoglie le scadenze di tutte le sezioni.
// Il Resoconto dell'anno (1° dicembre 2026, sera) anche: riassume le uscite di tutte le sezioni.
export const MENU_TOP = Object.freeze(['dashboard', 'agenda', 'overview', 'year', 'control']);
export const MENU_BOTTOM = Object.freeze(['settings']);
// Cinque gruppi dal 25 dicembre 2026 (prima quattro, tutti pieni): «Ogni giorno» raccoglie quello che si apre
// più spesso, il «Trasloco» torna con la casa e le «Decisioni di famiglia» con la famiglia.
// Dal 26 dicembre 2026 anche «Eventi e bacheca» sta in «Ogni giorno»: con le Pratiche la famiglia passava le 12 voci.
// Dal 28 dicembre 2026 «Figli, turni e cura»: chi lavora a turni e chi ha i figli in due case hanno la loro pagina.
// Dal 29 dicembre 2026 la riunione di famiglia sta in «Ogni giorno», e le taglie con i figli.
// Sempre dal 29 dicembre 2026 (giro 24) «Dove l'ho messo» sta con la casa: il passaporto dell'immobile passa agli strumenti, colf e
// «Se non ci sono io» alla cura.
// Dal 29 dicembre 2026 (giro 25) c'è «Insieme»: quello che la famiglia fa e decide insieme. «Ogni giorno» prende il piano B e
// «Da quanto tempo…».
// Dal 30 dicembre 2026 (giro 28) c'è «Cura e cambiamenti»: l'assistenza, «Se non ci sono io», i bonus e il trasloco lasciano i loro
// gruppi pieni; tessere e buoni vanno tra le spese, albero e linea del tempo con la famiglia.
// Dal 31 dicembre 2026 (giro 34) c'è «Cucina e spesa»: lista della spesa, scorte, ricettario, acquisti, tessere e buoni.
// «Via una cosa al giorno» passa a «Ogni giorno».
// Sempre dal 31 dicembre 2026 (giro 35) «Da appendere e da mostrare»: i fogli per il frigo, il calendario dell'anno, il conto alla rovescia, lo
// schermo in cucina e la guida per gli ospiti.
export const MENU_GROUPS = Object.freeze([
  { id: 'money', items: ['bills', 'utilities', 'installments', 'payments', 'contracts', 'pagopa', 'budget', 'savings', 'radar', 'fraud', 'taxes'] },
  { id: 'daily', items: ['tasks', 'board', 'planb', 'since', 'laundry', 'declutter', 'sell', 'waste', 'garden', 'pets', 'vehicles'] },
  { id: 'kitchen', items: ['shopping', 'recipes', 'stock', 'purchases', 'cards'] },
  { id: 'together', items: ['meeting', 'freetime', 'groups', 'favors', 'decisions', 'minds', 'challenges', 'coupons', 'hunt', 'pacts', 'draws', 'party'] },
  { id: 'show', items: ['fridge', 'calendar', 'countdown', 'screen', 'guide'] },
  { id: 'kids', items: ['school', 'routines', 'breaks', 'custody', 'shifts', 'staff', 'sizes', 'skills'] },
  { id: 'life', items: ['baby', 'care', 'away', 'pension', 'handover', 'benefits', 'moving'] },
  { id: 'family', items: ['household', 'contacts', 'health', 'iddocs', 'procedures', 'occasions', 'trips', 'vacation', 'sos', 'tree', 'timeline'] },
  { id: 'home', items: ['properties', 'letters', 'maintenance', 'seasonal', 'professionals', 'projects', 'replacement', 'archive', 'inventory', 'places', 'rental', 'condo'] },
  { id: 'tools', items: ['briefing', 'simulator', 'alerts', 'automations', 'monitor', 'connect', 'offline', 'history', 'tags', 'insights', 'energy', 'passport'] },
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
