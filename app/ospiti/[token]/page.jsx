import { headers } from 'next/headers';
import QRCode from 'qrcode';
import { MapPin, Phone, Wifi } from 'lucide-react';
import { getAdmin, hashToken } from '../../../lib/server.mjs';
import { acceptedLanguage, localeFor, translate } from '../../../lib/i18n.mjs';
import { formatV20Timestamp } from '../../../lib/v20-timestamp.mjs';
import DeviceTimestamp from '../../vacanza/[token]/DeviceTimestamp';
import { GUEST_TOKEN, dialable, guideParts, wifiCode } from '../../../lib/guest-guide.mjs';
import CopyText from './CopyText';
export const dynamic = 'force-dynamic';

// Guida della casa, aperta da un link a scadenza (migrate_v93_guida_ospiti.sql) da chi non ha un account:
// la lingua viene dal browser; i testi della guida restano come li ha scritti chi gestisce la casa.
// Il titolo della scheda non dice di chi è la casa: lo leggono anche le anteprime delle app di messaggi.
async function language() { return acceptedLanguage((await headers()).get('accept-language')); }
export async function generateMetadata() {
  return { title: translate(await language(), 'guest.metaTitle'), description: '', robots: { index: false, follow: false }, referrer: 'no-referrer' };
}
// null: il link non vale; 'later': il database non risponde, e dire «è scaduto» sarebbe falso.
async function open(token) {
  if (!GUEST_TOKEN.test(token || '')) return null;
  try {
    const { data, error } = await getAdmin().rpc('v93_guide_open', { p_hash: hashToken(token) });
    if (error) throw error;
    return data || null;
  } catch (error) { console.error('[guida]', String(error?.message || error).slice(0, 160)); return 'later'; }
}
export default async function GuestPage({ params }) {
  const { token } = await params, guide = await open(token), lang = await language(), t = (key, values) => translate(lang, key, values);
  if (!guide || guide === 'later') return <main className="guest-page" lang={localeFor(lang)}><section className="panel"><h1>{t('guest.heading')}</h1><p>{t(guide ? 'share.tryLater' : 'guest.unavailable')}</p></section></main>;
  const { infos, phones } = guideParts((guide.items || []).map((item, n) => ({ ...item, id: String(n), position: n })));
  const code = wifiCode(guide), image = code ? await QRCode.toDataURL(code, { errorCorrectionLevel: 'M', width: 360, margin: 2 }).catch(() => '') : '';
  // Al posto di {date} va la data, che nel browser può aggiungere l'ora del dispositivo.
  const [before, after = ''] = t('guest.validUntil', { date: '\u0000' }).split('\u0000');
  return <main className="guest-page" lang={localeFor(lang)}>
    <header><p className="eyebrow">{t('guest.heading')}</p><h1>{guide.name}</h1>{guide.welcome && <p className="guide-text">{guide.welcome}</p>}
      {guide.address && <p><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(guide.address)}`} target="_blank" rel="noopener noreferrer"><MapPin size={15} aria-hidden="true" /> {guide.address}</a></p>}</header>
    {guide.wifi_name && <section className="panel" aria-labelledby="guest-wifi"><h2 id="guest-wifi"><Wifi size={19} aria-hidden="true" /> {t('guest.wifi')}</h2>
      <dl><dt>{t('guest.wifiName')}</dt><dd>{guide.wifi_name}</dd>{guide.wifi_password && <><dt>{t('guest.wifiPassword')}</dt><dd><code>{guide.wifi_password}</code> <CopyText text={guide.wifi_password} label={t('guest.copy')} done={t('guest.copied')} /></dd></>}</dl>
      {/* Data URL preparata dal server: next/image qui non serve. */}
      {image && <details><summary>{t('guest.scan')}</summary><img className="guide-qr" width={180} height={180} src={image} alt={t('guest.qrAlt', { name: guide.wifi_name })} /></details>}</section>}
    {infos.map(item => <section key={item.id} className="panel"><h2>{item.title}</h2><p className="guide-text">{item.body}</p></section>)}
    {phones.length > 0 && <section className="panel" aria-labelledby="guest-phones"><h2 id="guest-phones"><Phone size={19} aria-hidden="true" /> {t('guest.phones')}</h2>
      <ul className="guide-list">{phones.map(item => <li key={item.id} className="guide-item"><b>{item.title}</b><a className="guide-phone" href={`tel:${dialable(item.phone)}`}>{item.phone}</a>{item.body && <small>{item.body}</small>}</li>)}</ul></section>}
    <footer><p>{t('guest.emergency')}</p><p>{before}<DeviceTimestamp value={String(guide.expires_at)} locale={localeFor(lang)} italian={formatV20Timestamp(String(guide.expires_at), localeFor(lang))} italyLabel={t('time.italy')} deviceLabel={t('time.device')} />{after}</p></footer>
  </main>;
}
