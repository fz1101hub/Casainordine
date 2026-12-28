'use client';
// «Leggi dallo scontrino» nel modulo delle spese di casa (scelta dell'utente del 28 dicembre 2026, giro 19): la foto si legge sul
// dispositivo (lib/document-reader.js), riempie il modulo e non si conserva. Salva sempre la persona.
import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { useLanguage, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';

// found: quello che si è letto; same: la spesa uguale già segnata.
function ReceiptExpense({ found, same, disabled, onFound, onNotify }) {
  const { t: tr, date, money } = useLanguage(), picker = useRef(null), [busy, setBusy] = useState('');
  async function read(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || busy) return;
    setBusy(tr('import.preparing'));
    try { const { readReceiptDocument } = await import('../lib/document-reader.js'); onFound(await readReceiptDocument(file, step => setBusy(tr(step.key, step.params)))); }
    catch (error) { onNotify(friendlyError(error, tr), { error: true }); } finally { setBusy(''); }
  }
  const facts = found ? [found.shop, found.amount && money(found.amount), found.date && date(found.date, { day: 'numeric', month: 'long' })].filter(Boolean) : [];
  return <div className="receipt-read">
    <button type="button" className="btn btn-soft" disabled={disabled || Boolean(busy)} onClick={() => picker.current?.click()}><Camera size={16} /> {tr('receipt.read')}</button>
    <input ref={picker} hidden type="file" aria-label={tr('receipt.read')} accept="image/*,.heic,.heif,application/pdf,.pdf" onChange={read} />
    <div aria-live="polite">{busy ? <small>{busy}</small> : !found ? <small>{tr('receipt.help')}</small> : <>
      <small>{facts.length ? <b>{tr('receipt.found', { what: facts.join(', ') })}</b> : tr('receipt.nothing')}</small>
      {facts.length > 0 && !found.amount && <small className="danger-text">{tr('receipt.noTotal')}</small>}{facts.length > 0 && !found.date && <small>{tr('receipt.noDate')}</small>}
      {found.fuel && <small>{tr('receipt.fuel', { page: tr('nav.vehicles') })}</small>}</>}
      {same && <small className="danger-text">{tr('receipt.same', { title: same.title })}</small>}</div>
  </div>;
}

export default withSection('receipt', ReceiptExpense);
