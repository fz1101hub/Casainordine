// Testi della pagina di errore (app/error.jsx, app/global-error.jsx). Stanno qui e non nei dizionari perché devono
// esserci anche quando è proprio il resto dell'app a non essersi caricato (audit del 25 dicembre 2026): prima compariva la
// pagina bianca del framework, in inglese in tutte le lingue.
import { browserLanguage, LANGUAGE_STORAGE_KEY, normalizeLanguage } from './i18n-core.mjs';

export const ERROR_PAGE_TEXTS = Object.freeze({
  it: ['L’app non si è caricata bene', 'I tuoi dati sono al sicuro. Controlla la connessione e riprova.', 'Riprova'],
  en: ['The app didn’t load properly', 'Your data is safe. Check your connection and try again.', 'Try again'],
  es: ['La aplicación no se ha cargado bien', 'Tus datos están a salvo. Comprueba la conexión e inténtalo de nuevo.', 'Reintentar'],
  fr: ['L’application ne s’est pas bien chargée', 'Vos données sont en sécurité. Vérifiez la connexion et réessayez.', 'Réessayer'],
  de: ['Die App wurde nicht richtig geladen', 'Deine Daten sind sicher. Prüfe die Verbindung und versuche es erneut.', 'Erneut versuchen'],
  pt: ['A aplicação não carregou bem', 'Os teus dados estão a salvo. Verifica a ligação e tenta de novo.', 'Tentar de novo'],
});
export function errorPageTexts(win = globalThis.window) {
  let language = 'it';
  try {
    const stored = win?.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    language = stored ? normalizeLanguage(stored) : browserLanguage(win?.navigator?.languages?.[0] || win?.navigator?.language);
  } catch { /* memoria del browser non disponibile */ }
  const [title, body, retry] = ERROR_PAGE_TEXTS[language] || ERROR_PAGE_TEXTS.it;
  return { language, title, body, retry };
}
