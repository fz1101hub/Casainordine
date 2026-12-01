'use client';
// Etichetta «più cara del solito» (lib/bill-anomaly.mjs): nell'elenco delle bollette, nella Home e
// nella campanella. Il dettaglio (rispetto a quale bolletta) è nel testo per chi usa un lettore di
// schermo e nel suggerimento al passaggio del mouse.
import { TrendingUp } from 'lucide-react';
import { useLanguage } from './LanguageProvider';

export function highBillDetail(info, t, date) {
  return info.reference.kind === 'yearAgo'
    ? t('bill.high.yearAgo', { percent: info.percent, date: date(info.reference.due_date, { month: 'long', year: 'numeric' }) })
    : t('bill.high.recent', { percent: info.percent, count: info.reference.count });
}

export default function HighBillTag({ info }) {
  const { t, date } = useLanguage();
  if (!info) return null;
  const detail = highBillDetail(info, t, date);
  return <span className="tag tag-amber bill-high" title={detail}><TrendingUp size={12} aria-hidden="true" /> {t('bill.high', { percent: info.percent })}<span className="sr-only">{` · ${detail}`}</span></span>;
}
