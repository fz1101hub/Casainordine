// Tema chiaro o scuro (scelta dell'utente del 1° dicembre 2026). La scelta resta su questo dispositivo
// (localStorage): «auto» segue l'impostazione del telefono o del computer. La stampa resta sempre chiara
// (app/globals.css: i colori scuri valgono solo sullo schermo).
export const THEMES = Object.freeze(['auto', 'light', 'dark']);
export const THEME_KEY = 'casainordine-theme';
export const THEME_COLORS = Object.freeze({ light: '#155f53', dark: '#0f1614' });
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export const normalizeTheme = value => (THEMES.includes(value) ? value : 'auto');
export const resolveTheme = (choice, prefersDark) => {
  const theme = normalizeTheme(choice);
  return theme === 'auto' ? (prefersDark ? 'dark' : 'light') : theme;
};

export function readTheme(storage) {
  try { return normalizeTheme(storage?.getItem(THEME_KEY)); } catch { return 'auto'; }
}
export function saveTheme(storage, choice) {
  const theme = normalizeTheme(choice);
  try {
    if (theme === 'auto') storage?.removeItem(THEME_KEY); else storage?.setItem(THEME_KEY, theme);
    return true;
  } catch { return false; }
}

// Nel <head>, prima del primo disegno: senza, chi usa il tema scuro vedrebbe un lampo chiaro.
export const THEME_SCRIPT = `(function(){try{var c=null;try{c=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}`
  + `var d=c==='dark'||(c!=='light'&&window.matchMedia&&matchMedia(${JSON.stringify(DARK_QUERY)}).matches);`
  + `document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})();`;
