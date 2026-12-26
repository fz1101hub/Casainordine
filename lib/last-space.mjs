// L'ultimo spazio aperto (una casa o «Privato») si ricorda su questo dispositivo, per ogni account (audit del
// 25 dicembre 2026). Senza memoria del browser si parte da «Privato», come prima.
const key = userId => `casa-ultimo-spazio-${userId}`;
export function readLastSpace(userId, storage = globalThis.localStorage) {
  try { return (userId && storage.getItem(key(userId))) || null; } catch { return null; }
}
export function saveLastSpace(userId, homeId, storage = globalThis.localStorage) {
  if (!userId) return;
  try { if (homeId) storage.setItem(key(userId), homeId); else storage.removeItem(key(userId)); } catch { /* memoria del browser non disponibile */ }
}
