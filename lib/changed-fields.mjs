// Solo i campi cambiati nel modulo rispetto a com'era la voce quando si è aperto. Un modulo che riscriveva tutto
// rimetteva anche ciò che nel frattempo aveva cambiato un altro: correggere il titolo di una faccenda la faceva
// tornare da fare, cambiare la soglia di una scorta rimetteva i pezzi già usati (audit del 25 dicembre 2026).
// Come numeri solo se uno dei due lo è: un codice cliente «0012345» non è «12345».
const same = (a, b) => (a ?? null) === (b ?? null) || ((typeof a === 'number' || typeof b === 'number') && typeof a !== 'object' && typeof b !== 'object' && a != null && b != null && a !== '' && b !== '' && !Number.isNaN(Number(a)) && Number(a) === Number(b)) || stable(a) === stable(b);
const stable = value => JSON.stringify(value ?? null, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v));
export const changedFields = (before = {}, value = {}) => Object.fromEntries(Object.entries(value).filter(([key, v]) => !same(before?.[key], v)));

// Elenco di voci fatte, salvato intero: si aggiungono e tolgono solo quelle toccate, a partire da com'è adesso.
export const mergeList = (latest = [], before = [], next = []) => [...latest.filter(x => next.includes(x) || !before.includes(x)), ...next.filter(x => !before.includes(x) && !latest.includes(x))];
