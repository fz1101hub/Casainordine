// «Oggi in casa» (scelta dell'utente del 24 dicembre 2026, giro 12): che cosa ricordare oggi, domani e nei
// prossimi giorni dalle sezioni nuove. Funzione pura per app/HomeToday.jsx; le voci sono quelle dell'Agenda.
// - Differenziata: il ritiro di domani si espone stasera, quello di oggi passa oggi;
// - turni, pasti e paghette di oggi e domani (i turni in ritardo restano in cima);
// - alimenti scaduti o in scadenza entro domani; ricorrenze, assemblee, contributi e cose da
//   riavere o restituire entro sette giorni.
import { addDaysISO } from './dates.mjs';
import { agendaItems } from './agenda.mjs';
import { useSoon as foodToUse } from './food.mjs';

export const HOME_TODAY_DAYS = 7;
export const HOME_TODAY_GROUPS = Object.freeze(['late', 'today', 'tomorrow', 'soon']);
const SHORT = new Set(['waste', 'chore', 'meal', 'allowance']);
const KINDS = new Set(['waste', 'chore', 'meal', 'occasion', 'condo', 'staff', 'allowance', 'loan']);
const ORDER = ['waste', 'chore', 'food', 'meal', 'allowance', 'loan', 'occasion', 'condo', 'staff'];

export function homeToday(sources = {}, today) {
  const tomorrow = addDaysISO(today, 1), to = addDaysISO(today, HOME_TODAY_DAYS), out = [];
  for (const item of agendaItems(sources, { from: today, to, today })) {
    if (!KINDS.has(item.kind)) continue;
    if (SHORT.has(item.kind) && item.date > tomorrow) continue;
    // Dei turni di ogni faccenda solo il prossimo: quelli dopo sono nell'Agenda.
    const chore = item.kind === 'chore' ? (sources.chores || []).find(c => `chore-${c.id}` === item.id) : null;
    if (item.kind === 'chore' && !chore) continue;
    // La prima convocazione di un'assemblea, quando c'è la seconda, di solito va deserta.
    if (item.kind === 'condo' && item.sub === 'first') continue;
    const waste = item.kind === 'waste' ? (item.date === tomorrow ? 'tonight' : 'pickup') : null;
    const group = item.date < today ? 'late' : item.date === today || waste === 'tonight' ? 'today' : item.date === tomorrow ? 'tomorrow' : 'soon';
    out.push({ ...item, group, ...(waste ? { when: waste } : {}), ...(chore ? { chore } : {}) });
  }
  for (const f of foodToUse(sources.food || [], today)) {
    if (f.days > 1) continue;
    out.push({ id: `food-${f.item.id}`, kind: 'food', tab: 'stock', date: f.on, title: f.item.name, group: f.days < 0 ? 'late' : f.days === 0 ? 'today' : 'tomorrow', when: f.days < 0 ? 'expired' : 'expires' });
  }
  return out.sort((a, b) => HOME_TODAY_GROUPS.indexOf(a.group) - HOME_TODAY_GROUPS.indexOf(b.group) || (a.group === 'soon' ? a.date.localeCompare(b.date) : 0)
    || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}
