'use client';
// Menu su misura, nelle Impostazioni: preferiti in alto e sezioni nascoste (lib/menu-preferences.mjs). Ogni
// tocco si vede subito nel menu e si salva da solo; le due scorciatoie («Solo l'essenziale», «Mostra tutto»)
// hanno «Annulla».
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, ListFilter, PanelLeft, Star, X } from 'lucide-react';
import { useLanguage, useSection } from './LanguageProvider';
import { MENU_TOP, MENU_GROUPS } from '../lib/menu-groups.mjs';
import { ALWAYS_SHOWN, MENU_LIMITS, moveFavorite, normalizeMenu, onlyEssential, sameMenu, setShown, showAll, toggleFavorite } from '../lib/menu-preferences.mjs';

function Editor({ prefs, onChange, focus, onFocused, onNotify }) {
  const { t: tr } = useLanguage(), title = useRef(null), { favorites, hidden } = normalizeMenu(prefs);
  const name = id => tr('nav.' + id);
  // Dal pulsante in fondo al menu: si arriva qui, non in cima alle Impostazioni.
  const [open, setOpen] = useState(false);
  useEffect(() => { if (focus) { setOpen(true); title.current?.scrollIntoView({ block: 'start' }); title.current?.focus({ preventScroll: true }); onFocused?.(); } }, [focus, onFocused]);
  const full = favorites.length >= MENU_LIMITS.favorites;
  function preset(next, message) {
    if (sameMenu(next, prefs)) { onNotify(message); return; }
    onChange(next);
    onNotify(message, { action: { text: tr('undo.action'), label: tr('undo.action'), run: () => onChange(prefs) } });
  }
  const star = id => {
    const on = favorites.includes(id);
    return <button type="button" className={`icon-button menu-star ${on ? 'on' : ''}`} aria-pressed={on} aria-label={tr('menu.favoriteNamed', { name: name(id) })} title={tr('menu.favorite')}
      onClick={() => { if (!on && full) { onNotify(tr('menu.full', { max: MENU_LIMITS.favorites }), { error: true }); return; } onChange(toggleFavorite(prefs, id)); }}><Star size={17} aria-hidden="true" /></button>;
  };
  const groups = [{ id: 'top', items: MENU_TOP.filter(id => !ALWAYS_SHOWN.includes(id)) }, ...MENU_GROUPS];
  return <section className="panel settings-panel menu-editor">
    <div className="settings-heading"><span className="settings-icon"><PanelLeft size={20} /></span><div><h2 ref={title} tabIndex={-1}>{tr('menu.title')}</h2><p>{tr('menu.help')}</p></div></div>
    <div className="extra-buttons">
      <button type="button" className="btn btn-soft" onClick={() => preset(onlyEssential(prefs), tr('menu.essentialDone'))}><ListFilter size={15} /> {tr('menu.essential')}</button>
      <button type="button" className="btn btn-soft" onClick={() => preset(showAll(prefs), tr('menu.allDone'))}><Eye size={15} /> {tr('menu.all')}</button>
    </div>
    <h3>{tr('menu.favorites')}</h3>
    {!favorites.length ? <p className="muted">{tr('menu.noFavorites')}</p> : <ol className="menu-favorites">{favorites.map((id, n) => <li key={id}><span>{name(id)}</span>
      <button type="button" className="icon-button" disabled={n === 0} aria-label={tr('menu.upNamed', { name: name(id) })} title={tr('menu.up')} onClick={() => onChange(moveFavorite(prefs, id, -1))}><ArrowUp size={16} /></button>
      <button type="button" className="icon-button" disabled={n === favorites.length - 1} aria-label={tr('menu.downNamed', { name: name(id) })} title={tr('menu.down')} onClick={() => onChange(moveFavorite(prefs, id, 1))}><ArrowDown size={16} /></button>
      <button type="button" className="icon-button" aria-label={tr('menu.removeNamed', { name: name(id) })} title={tr('menu.remove')} onClick={() => onChange(toggleFavorite(prefs, id))}><X size={16} /></button></li>)}</ol>}
    <p className="muted" role="status">{hidden.length ? tr('menu.hiddenCount', { count: hidden.length }) : tr('menu.nothingHidden')}</p>
    <details className="menu-sections" open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary>{tr('menu.sections')}</summary>
    <div className="menu-groups">{groups.map(group => <fieldset key={group.id}><legend>{tr(group.id === 'top' ? 'menu.top' : 'nav.group.' + group.id)}</legend>
      {group.items.map(id => <div key={id} className="menu-row"><label className="extra-toggle"><input type="checkbox" checked={!hidden.includes(id)} onChange={e => onChange(setShown(prefs, id, e.target.checked))} />{name(id)}</label>{star(id)}</div>)}
    </fieldset>)}</div></details>
  </section>;
}

// I testi arrivano quando si aprono le Impostazioni (lib/i18n-dicts/<lingua>.menu.json).
export default function MenuEditor(props) {
  const { t } = useLanguage();
  return useSection('menu') ? <Editor {...props} /> : <p className="import-progress" role="status">{t('general.loading')}</p>;
}
