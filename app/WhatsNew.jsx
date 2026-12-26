'use client';
// Pannello «Cosa c'è di nuovo» in cima alla Home (lib/whats-new.mjs).
import { useEffect, useState } from 'react';
import { Sparkles, ChevronRight, X } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { NEWS_ITEMS, NEWS_FIRST, newsHidden, markNewsSeen } from '../lib/whats-new.mjs';

const store = () => { try { return window.localStorage; } catch { return null; } };

// Il nome della sezione citato nel testo è sempre quello del menu, nella stessa lingua.
const QUOTED = { chores: 'nav.tasks' };

export default function WhatsNew({ onNavigate = () => {}, createdAt = null }) {
  const { t: tr } = useLanguage();
  // Si decide dopo il primo disegno: sul server non c'è localStorage (niente differenze di idratazione).
  const [open, setOpen] = useState(false), [all, setAll] = useState(false);
  useEffect(() => { setOpen(!newsHidden(store(), { createdAt })); }, [createdAt]);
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
        {(all ? NEWS_ITEMS : NEWS_ITEMS.slice(0, NEWS_FIRST)).map(item => (
          <li key={item.id}>
            <div><b>{tr(item.title)}</b><small>{tr(`news.item.${item.id}`, QUOTED[item.id] ? { section: tr(QUOTED[item.id]) } : undefined)}</small></div>
            <button type="button" className="btn btn-soft" aria-label={tr('news.openAria', { what: tr(item.title) })} onClick={() => onNavigate(item.tab)}>
              {tr('news.open')} <ChevronRight size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="extra-buttons">{!all && NEWS_ITEMS.length > NEWS_FIRST && <button type="button" className="btn btn-soft" onClick={() => setAll(true)}>{tr('news.showAll', { count: NEWS_ITEMS.length })}</button>}
        <button type="button" className="btn btn-primary" onClick={close}>{tr('news.close')}</button></div>
    </section>
  );
}
