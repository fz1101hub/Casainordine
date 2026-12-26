// Quello che arriva da «Condividi» di un'altra app (26 dicembre 2026). Lo mette da parte public/sw.js, che tiene gli
// stessi nomi; qui si prende una volta sola. Dopo un'ora non si apre più: chi ha condiviso e poi ha lasciato stare
// non se lo ritrova davanti il giorno dopo.
export const SHARED_CACHE = 'casa-condivisi';
export const SHARED_HOURS = 1;

// Un testo solo per l'aggiunta rapida: il titolo solo se il testo non lo ripete, l'indirizzo in fondo.
export function sharedText({ title = '', text = '', url = '' } = {}, max = 300) {
  const parts = [];
  for (const part of [title, text, url].map(p => String(p ?? '').replace(/\s+/g, ' ').trim())) if (part && !parts.some(p => p.includes(part))) parts.push(part);
  return parts.filter((p, i) => !parts.some((other, j) => j !== i && other.includes(p))).join(' ').slice(0, max).trim();
}

// null: non c'è niente da aprire (già aperto, scaduto o non arrivato).
export async function takeShared(store = globalThis.caches, now = Date.now()) {
  if (!store) return null;
  const box = await store.open(SHARED_CACHE), [saved, kept] = await Promise.all([box.match('/condiviso/dati'), box.match('/condiviso/file')]);
  const data = saved ? await saved.json().catch(() => null) : null, blob = kept ? await kept.blob() : null;
  await store.delete(SHARED_CACHE);
  if (!data || !(now - data.at <= SHARED_HOURS * 3600000)) return null;
  if (data.big) return { big: true };
  if (blob) return { file: new File([blob], data.name || 'documento', { type: kept.headers.get('Content-Type') || '' }), count: Number(data.count) || 1 };
  const text = sharedText(data);
  return text ? { text } : null;
}
