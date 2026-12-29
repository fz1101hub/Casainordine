// I QR stampati dall'app: un oggetto (?asset=), un posto (?posto=), un foglietto della caccia al tesoro (?caccia=…&t=…). Nel codice c'è
// solo l'identificativo: lo spazio si trova leggendo la riga, e chi non è della casa non vede niente.
const LINKS = Object.freeze({ posto: ['home_places', 'places'], caccia: ['home_hunts', 'hunt'], asset: ['maintenance_assets', 'tags'] }), UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function qrLink(search) { const query = new URLSearchParams(search || ''), key = Object.keys(LINKS).find(k => query.has(k)); if (!key) return null; const id = query.get(key), [table, tab] = LINKS[key]; return { key, id: UUID.test(id) ? id.toLowerCase() : '', table, tab }; }
