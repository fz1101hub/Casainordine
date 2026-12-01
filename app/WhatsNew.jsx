'use client';
// Pannello «Cosa c'è di nuovo» in cima alla Home (lib/whats-new.mjs).
import { useEffect, useState } from 'react';
import { Sparkles, ChevronRight, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { NEWS_ITEMS, newsSeen, markNewsSeen } from '../lib/whats-new.mjs';

const store = () => { try { return window.localStorage; } catch { return null; } };

export default function WhatsNew({ onNavigate = () => {} }) {
  const { t: tr } = useLanguage();
  // Si decide dopo il primo disegno: sul server non c'è localStorage (niente differenze di idratazione).
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(!newsSeen(store())); }, []);
  if (!open) return null;
  const close = () => { markNewsSeen(store()); setOpen(false); };
  return (
    <section className="panel whats-new" aria-labelledby="whats-new-title">
      <div className="whats-new-head">
        <h2 id="whats-new-title"><Sparkles size={19} aria-hidden="true" /> {tr('news.title')}</h2>
        <button type="button" className="icon-button" aria-label={tr('news.closeAria')} title={tr('news.closeAria')} onClick={close}><X size={18} aria-hidden="true" /></button>
      </div>
      <p>{tr('news.help')}</p>
      <ul className="whats-new-list">
        {NEWS_ITEMS.map(item => (
          <li key={item.id}>
            <div><b>{tr(item.title)}</b><small>{tr(`news.item.${item.id}`)}</small></div>
            <button type="button" className="btn btn-soft" aria-label={tr('news.openAria', { what: tr(item.title) })} onClick={() => onNavigate(item.tab)}>
              {tr('news.open')} <ChevronRight size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="extra-buttons"><button type="button" className="btn btn-primary" onClick={close}>{tr('news.close')}</button></div>
    </section>
  );
}
