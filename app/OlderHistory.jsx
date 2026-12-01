'use client';
// Pulsante «Mostra anche le voci prima del …» per lo storico caricato a pezzi (lib/history-window.mjs).
import { useState } from 'react';
import { History } from 'lucide-react';
import { useLanguage } from './LanguageProvider';

export default function OlderHistory({ from, onLoad }) {
  const { t: tr, date } = useLanguage();
  const [busy, setBusy] = useState(false);
  if (!from) return null;
  return <button type="button" className="btn btn-soft older-history" disabled={busy} aria-busy={busy}
    onClick={async () => { setBusy(true); try { await onLoad(); } finally { setBusy(false); } }}>
    <History size={15} aria-hidden="true" /> {tr(busy ? 'older.loading' : 'older.show', { date: date(from, { day: 'numeric', month: 'long', year: 'numeric' }) })}
  </button>;
}
