'use client';
import { useEffect, useState } from 'react';
import { useLanguage } from './LanguageProvider';
import { DARK_QUERY, THEMES, THEME_COLORS, readTheme, resolveTheme, saveTheme } from '../lib/theme.mjs';

const EVENT = 'casainordine-theme';
const storage = () => { try { return window.localStorage; } catch { return null; } };
const prefersDark = () => { try { return window.matchMedia(DARK_QUERY).matches; } catch { return false; } };

// Applica la scelta: attributo sulla pagina (app/globals.css) e colore della barra del telefono.
export function applyTheme(choice = readTheme(storage())) {
  const theme = resolveTheme(choice, prefersDark());
  document.documentElement.setAttribute('data-theme', theme);
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', THEME_COLORS[theme]);
  return theme;
}

// Sempre presente nella pagina: con «come il dispositivo» segue i cambi del telefono (per esempio il
// passaggio automatico allo scuro la sera) e le scelte fatte in un'altra scheda.
export function ThemeWatcher() {
  useEffect(() => {
    applyTheme();
    let query = null;
    try { query = window.matchMedia(DARK_QUERY); } catch { /* browser vecchio */ }
    const update = () => applyTheme();
    query?.addEventListener?.('change', update);
    window.addEventListener('storage', update);
    window.addEventListener(EVENT, update);
    return () => {
      query?.removeEventListener?.('change', update);
      window.removeEventListener('storage', update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return null;
}

export default function ThemeSelector({ id = 'settings-theme' }) {
  const { t } = useLanguage();
  const [choice, setChoice] = useState('auto');
  useEffect(() => { setChoice(readTheme(storage())); }, []);
  function change(next) {
    setChoice(next);
    saveTheme(storage(), next);
    applyTheme(next);
    window.dispatchEvent(new window.Event(EVENT));
  }
  return <div className="theme-picker" role="radiogroup" aria-label={t('settings.theme')}>
    {THEMES.map(theme => <label key={theme} className={`theme-option${choice === theme ? ' selected' : ''}`}>
      <input type="radio" name={id} value={theme} checked={choice === theme} onChange={() => change(theme)} />
      <span className={`theme-swatch theme-swatch-${theme}`} aria-hidden="true" />
      {t('settings.theme.' + theme)}
    </label>)}
  </div>;
}
