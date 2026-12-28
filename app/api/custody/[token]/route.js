import { getAdmin, hashToken, json } from '../../../../lib/server.mjs';
import { CUSTODY_LINK_LIMITS, CUSTODY_TOKEN, linkWrite } from '../../../../lib/custody-link.mjs';
import { processCustodyAlerts } from '../../../../lib/custody-alerts.mjs';
import { configuredPush, sendPush } from '../../../../lib/push.mjs';
import { todayRome } from '../../../../lib/dates.mjs';
export const runtime = 'nodejs';

// Quello che l'altro genitore fa dalla pagina del link (app/due-case/[token]): rispondere a una proposta, farne una, rispondere su una
// spesa, segnarne una, scrivere nel quaderno. Nessun account: vale il codice. I controlli sono in lib/custody-link.mjs e poi in
// v125_custody_write. Chi ha il calendario riceve subito l'avviso.
export async function POST(request, { params }) {
  const { token } = await params;
  if (!CUSTODY_TOKEN.test(token || '')) return json({ error: 'custody.link.gone' }, 404);
  try {
    const text = await request.text(); if (text.length > CUSTODY_LINK_LIMITS.bodyBytes) return json({ error: 'custody.link.failed' }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: 'custody.link.failed' }, 400); }
    const admin = getAdmin(), hash = hashToken(token), today = todayRome(), open = async () => { const { data, error } = await admin.rpc('v125_custody_open', { p_hash: hash }); if (error) throw error; return data; };
    const data = await open(); if (!data) return json({ error: 'custody.link.gone' }, 404);
    const write = linkWrite(data, body?.what, body?.form, today); if (write.error) return json({ error: write.error }, 400);
    const { error } = await admin.rpc('v125_custody_write', { p_hash: hash, p_what: write.what, p: write.value });
    if (error) { if (error.code === 'P0001') return json({ error: 'custody.link.tooMany' }, 429); if (error.code === 'P0002') return json({ error: 'custody.link.changed' }, 409); if (error.code === '42501') return json({ error: 'custody.link.gone' }, 404); throw error; }
    // Un avviso che non parte non è un errore per chi ha scritto: il lavoro giornaliero lo recupera.
    const counts = { errors: [] }; await processCustodyAlerts(admin, today, counts, { sendPush, configuredPush, only: data.custody_id }).catch(e => counts.errors.push(e?.message)); if (counts.errors.length) console.error('[due case] avvisi:', String(counts.errors[0]).slice(0, 160));
    return json(await open() || { error: 'custody.link.gone' });
  } catch (error) { console.error('[due case]', String(error?.message || error).slice(0, 160)); return json({ error: 'custody.link.failed' }, 503); }
}
