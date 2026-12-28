import { headers } from 'next/headers';
import { getAdmin, hashToken } from '../../../lib/server.mjs';
import { acceptedLanguage, localeFor, translate } from '../../../lib/i18n.mjs';
import { CUSTODY_TOKEN } from '../../../lib/custody-link.mjs';
import SharedCustody from './SharedCustody';
export const dynamic = 'force-dynamic';

// La pagina per l'altro genitore, aperta da un link (migrate_v125_altro_genitore.sql) senza account: il calendario dei figli dalla
// sua parte. Il titolo della scheda non dice di chi sono i figli: lo leggono anche le anteprime delle app di messaggi.
async function language() { return acceptedLanguage((await headers()).get('accept-language')); }
export async function generateMetadata() {
  return { title: translate(await language(), 'share.custody.metaTitle'), description: '', robots: { index: false, follow: false }, referrer: 'no-referrer' };
}
// null: il link non vale; 'later': il database non risponde, e dire «non vale più» sarebbe falso.
async function open(token) {
  if (!CUSTODY_TOKEN.test(token || '')) return null;
  try {
    const { data, error } = await getAdmin().rpc('v125_custody_open', { p_hash: hashToken(token) });
    if (error) throw error;
    return data || null;
  } catch (error) { console.error('[due case]', String(error?.message || error).slice(0, 160)); return 'later'; }
}
export default async function SharedCustodyPage({ params }) {
  const { token } = await params, data = await open(token), lang = await language(), t = key => translate(lang, key);
  if (!data || data === 'later') return <main className="guest-page" lang={localeFor(lang)}><section className="panel"><h1>{t('share.custody.heading')}</h1><p>{t(data ? 'share.tryLater' : 'share.custody.unavailable')}</p></section></main>;
  return <SharedCustody token={token} initial={data} />;
}
