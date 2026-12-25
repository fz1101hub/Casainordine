// Le medicine tenute fra le Scorte (health_therapies.stock_item_id) hanno una scadenza come gli alimenti, ma il
// loro nome dice di che cura si tratta: fuori dall'app (notifiche, avviso della sera, email, calendario) lo legge
// solo chi ha inserito la persona e ha acceso i dettagli della salute (health_push_details), come per le dosi e
// le visite (lib/health-reminders.mjs). Per gli altri diventa «Medicina» (audit del 25 dicembre 2026).
import { readIn } from './batch.mjs';

const MISSING = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);

// itemIds: voci delle Scorte. Restituisce (voce, persona) → true se il nome va nascosto.
export async function hiddenMedicines(admin, itemIds = []) {
  const ids = [...new Set(itemIds.filter(Boolean))];
  if (!ids.length) return () => false;
  let therapies;
  try { therapies = await readIn(admin, 'health_therapies', 'id,person_id,stock_item_id', 'stock_item_id', ids); }
  catch (error) { if (MISSING.has(error?.code)) return () => false; throw error; }
  if (!therapies.length) return () => false;
  const people = new Map((await readIn(admin, 'health_people', 'id,user_id', 'id', [...new Set(therapies.map(t => t.person_id))])).map(p => [p.id, p.user_id]));
  const prefs = await readIn(admin, 'user_alert_preferences', 'user_id,health_push_details', 'user_id', [...new Set(people.values())]);
  const details = new Set(prefs.filter(p => p.health_push_details === true).map(p => p.user_id)), readers = new Map();
  for (const t of therapies) {
    if (!readers.has(t.stock_item_id)) readers.set(t.stock_item_id, new Set());
    const owner = people.get(t.person_id);
    if (details.has(owner)) readers.get(t.stock_item_id).add(owner);
  }
  return (itemId, userId) => readers.has(itemId) && !readers.get(itemId).has(userId);
}
