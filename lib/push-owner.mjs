// Le notifiche di questo dispositivo sono di chi le ha accese. Se la sua sessione finisce da sola restano attive
// (sul suo telefono i promemoria delle medicine devono continuare ad arrivare); quando però entra un altro
// account si spengono: prima continuava ad arrivare la posta del primo, e il secondo non poteva accendere le sue
// (audit del 25 dicembre 2026). Il server toglie l'iscrizione alla prima consegna rifiutata (410).
export const PUSH_OWNER_KEY = 'casa-push-owner';
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };
export function rememberPushOwner(userId, store = storage()) {
  try { if (userId) store?.setItem(PUSH_OWNER_KEY, userId); else store?.removeItem(PUSH_OWNER_KEY); } catch { /* memoria non disponibile */ }
}

// endpoints: () → gli indirizzi delle iscrizioni dell'account (GET /api/push/subscribe); se non risponde non si tocca niente.
export async function dropForeignPush({ serviceWorker, userId, endpoints, store = storage() }) {
  const registration = await serviceWorker?.getRegistration?.(), subscription = await registration?.pushManager?.getSubscription?.();
  if (!subscription || !userId) return false;
  let owner = null;
  try { owner = store?.getItem(PUSH_OWNER_KEY) || null; } catch { /* memoria non disponibile */ }
  if (owner === userId) return false;
  const mine = await endpoints();
  if (!Array.isArray(mine)) return false;
  if (mine.includes(subscription.endpoint)) { rememberPushOwner(userId, store); return false; }
  await subscription.unsubscribe();
  rememberPushOwner(null, store);
  return true;
}
