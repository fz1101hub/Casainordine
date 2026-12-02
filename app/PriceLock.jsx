'use client';
// Fine del prezzo bloccato di un contratto (migrate_v74): la data, quanti giorni mancano e, negli
// ultimi 60 giorni o dopo, il collegamento al Portale Offerte dell'ARERA per confrontare.
import { useLanguage } from './LanguageProvider';
import { todayRome } from '../lib/dates.mjs';
import { PRICE_LOCK_DAYS, PORTALE_OFFERTE } from '../lib/price-lock.mjs';

export default function PriceLock({ until }) {
  const { t, date } = useLanguage();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(until || ''))) return null;
  const days = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${todayRome()}T12:00:00Z`)) / 864e5);
  const nice = date(until, { day: 'numeric', month: 'long', year: 'numeric' });
  const soon = days <= PRICE_LOCK_DAYS;
  const text = days < 0 ? t('extra.contracts.priceLockEnded', { date: nice }) : days === 0 ? t('extra.contracts.priceLockToday')
    : soon ? t('extra.contracts.priceLockSoon', { count: days, date: nice }) : t('extra.contracts.priceLockShown', { date: nice });
  return <small className={soon ? 'price-lock price-lock-soon' : 'price-lock'}>{text}
    {soon && <> · <a href={PORTALE_OFFERTE} target="_blank" rel="noopener noreferrer">{t('extra.contracts.compare')}<span className="sr-only"> {t('extra.contracts.newWindow')}</span></a></>}
  </small>;
}
