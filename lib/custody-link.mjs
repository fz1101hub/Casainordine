// La pagina per l'altro genitore, senza account (scelta dell'utente del 28 dicembre 2026, giro 20; migrate_v125). Funzioni pure per
// app/CustodyLinks.jsx, per la pagina app/due-case/[token] e per app/api/custody/[token]. Chi apre il link vede tutto dalla sua
// parte: per lui «here» è la sua casa. Quello che scrive passa dagli stessi controlli dell'app, e poi da quelli del database.
import { normalizeCost } from './custody.mjs';
import { normalizeLog, normalizeRequest, requestNights } from './custody-deals.mjs';

export const CUSTODY_TOKEN = /^[0-9a-f]{64}$/;
export const CUSTODY_LINK_DAYS = Object.freeze([30, 90, 180, 365]);
export const CUSTODY_LINK_LIMITS = Object.freeze({ active: 5, label: 60, writesPerDay: 60, bodyBytes: 8000 });
export const custodyUrl = (origin, token) => (CUSTODY_TOKEN.test(token || '') ? `${origin}/due-case/${token}` : '');
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Il calendario arrivato dal link con dentro le sue feste, e solo quello che serve alle parti della pagina.
export const linkPlan = data => ({ ...data.plan, periods: data.periods || [] });
// Quello che si può mandare al database: { what, value } oppure { error } (chiave del testo).
export function linkWrite(data, what, form, today) {
  const custody = linkPlan(data), side = custody.here, input = form && typeof form === 'object' ? form : {};
  if (!data.can_write) return { error: 'custody.link.readOnly' };
  if (what === 'ask') { const result = normalizeRequest({ ...input, asked_by: side, back: Boolean(input.back_from) }, { custody, days: data.days, today }); return result.error ? result : { what, value: result.value }; }
  if (what === 'answer') {
    const request = (data.requests || []).find(r => r.id === input.id && r.state === 'open' && r.asked_by !== side && r.to_on >= today); if (!request) return { error: 'custody.link.changed' };
    const yes = input.yes === true; return { what, value: { id: request.id, yes, text: yes ? '' : clean(input.text, 300), nights: yes ? requestNights(custody, data.days, request) : [] } };
  }
  if (what === 'withdraw') return (data.requests || []).some(r => r.id === input.id && r.state === 'open' && r.asked_by === side) ? { what, value: { id: input.id } } : { error: 'custody.link.changed' };
  if (what === 'cost' && data.show_money) { const result = normalizeCost({ ...input, paid_by: side, share_a: '' }, { today }); if (result.error) return result; const { title, kind, amount_cents, on_date, planned } = result.value; return { what, value: { title, kind, amount_cents, on_date, planned } }; }
  if (what === 'answer_cost' && data.show_money) { const cost = UUID.test(input.id || '') && (data.costs || []).find(c => c.id === input.id && c.planned && c.agreed === 'asked' && c.paid_by !== side && !c.settled_on); if (!cost) return { error: 'custody.link.changed' }; const yes = input.yes === true; return { what, value: { id: cost.id, yes, text: yes ? '' : clean(input.text, 300) } }; }
  if (what === 'log' && data.show_log) { const result = normalizeLog({ ...input, shared: true }, { today }); if (result.error) return result; const { on_date, kind, body } = result.value; return { what, value: { on_date, kind, body } }; }
  return { error: 'custody.link.changed' };
}
export const linkState = (link, now = Date.now()) => (link.revoked_at ? 'revoked' : Date.parse(link.expires_at) <= now ? 'expired' : 'active');
