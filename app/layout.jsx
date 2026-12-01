// Caratteri ospitati dall'app (prima da Google Fonts: ogni pagina mandava l'indirizzo IP a Google).
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/dm-sans/800.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './globals.css';
import {LanguageProvider} from './LanguageProvider';
import {ConfirmHost} from './ConfirmDialog';
import {translate} from '../lib/i18n.mjs';
import {THEME_COLORS,THEME_SCRIPT} from '../lib/theme.mjs';
import {ThemeWatcher} from './ThemeSelector';
// La pagina statica parte in italiano; nel browser LocalizedTitle passa alla lingua scelta.
export const metadata = { title: translate('it','meta.title'), description: translate('it','meta.description'), applicationName:'Casa in Ordine', appleWebApp:{capable:true,title:'Casa in Ordine',statusBarStyle:'default'}, icons:{apple:'/icon-192.png'} };
// Colore della barra del telefono secondo il tema del dispositivo; con una scelta diversa in
// Impostazioni lo cambia app/ThemeSelector.jsx.
export const viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: THEME_COLORS.light }, { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark }] };
export default function Layout({children}) {
  // data-theme lo mette lo script prima del primo disegno: React non deve segnalarlo come differenza.
  return <html lang="it" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:THEME_SCRIPT}}/></head><body><ThemeWatcher/><LanguageProvider>{children}<ConfirmHost/></LanguageProvider></body></html>;
}
