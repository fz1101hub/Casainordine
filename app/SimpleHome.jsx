'use client';
// Home della Vista semplice (scelta dell'utente del 26 dicembre 2026, giro 17): la data, le medicine di oggi, «Oggi in
// casa», chi chiamare con un tocco e pochi pulsanti grandi. I riquadri sono quelli della Home completa: qui cambiano solo
// la misura e la quantità.
import { useEffect, useState } from 'react';
import { Phone, Siren } from 'lucide-react';
import { useLanguage, withSection } from './LanguageProvider';
import { askConfirm } from './ConfirmDialog';
import HomeToday from './HomeToday';
import { useExtraCards } from './HomeExtraCards';
import { todayRome } from '../lib/dates.mjs';
import { EMERGENCY_NUMBER, telLink } from '../lib/contacts.mjs';
import { simplePhones } from '../lib/simple-view.mjs';

const MEDICINES = ['medicines'];
// Senza medicine il riquadro non serve: useExtraCards passa un paragrafo «home3-empty».
function SimpleCard({ title, icon: Icon, children }) {
  if (children?.props?.className === 'home3-empty') return null;
  return <section className="panel simple-card"><h2><Icon size={22} aria-hidden="true" /> {title}</h2>{children}</section>;
}

function SimpleHomePage({ client, demo, user, homeId, canWrite, tiles = [], refreshKey = 0, onNavigate, onNotify = () => {}, onExit }) {
  const { t: tr, date } = useLanguage();
  const [phones, setPhones] = useState([]);
  const cards = useExtraCards({ ids: MEDICINES, client, demo, user, homeId, canWrite, limit: 20, refreshKey, onNavigate, onNotify, HomeWidget: SimpleCard });
  useEffect(() => {
    setPhones([]); if (demo || !client || !user?.id) return undefined;
    let live = true; const q = client.from('home_contacts').select('id,name,role,phone,phone2,favorite').eq('favorite', true).limit(50);
    // È un di più: se la Rubrica non si legge, gli altri pulsanti restano.
    (homeId ? q.eq('home_id', homeId) : q.eq('user_id', user.id).is('home_id', null)).then(({ data }) => { if (live) setPhones(simplePhones(data || [], telLink)); }, () => {});
    return () => { live = false; };
  }, [client, demo, homeId, user?.id]);
  const leave = async () => { if (await askConfirm(tr('simple.exitConfirm'), { confirmLabel: tr('simple.exit') })) onExit(); };

  return <div className="simple-home">
    <h1>{date(todayRome(), { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
    {cards.medicines}
    {!demo && <HomeToday client={client} user={user} homeId={homeId} canWrite={canWrite} refreshKey={refreshKey} onNavigate={onNavigate} onNotify={onNotify} />}
    <nav className="simple-tiles" aria-label={tr('simple.sections')}>{tiles.map(({ id, icon: Icon, label, note }) => <button key={id} type="button" onClick={() => onNavigate(id)}><Icon size={34} aria-hidden="true" /><b>{label}</b>{note && <small>{note}</small>}</button>)}</nav>
    <section className="simple-phones" aria-labelledby="simple-phones"><h2 id="simple-phones"><Phone size={22} aria-hidden="true" /> {tr('simple.call')}</h2>
      <ul>{phones.map(c => <li key={c.id}><a className="btn-primary" href={telLink(c.phone)}><Phone size={24} aria-hidden="true" /><span><b>{c.name}</b>{c.role && <small>{c.role}</small>}</span></a></li>)}
        <li><a className="simple-sos" href={`tel:${EMERGENCY_NUMBER}`}><Siren size={24} aria-hidden="true" /><span><b>{EMERGENCY_NUMBER}</b><small>{tr('simple.emergency')}</small></span></a></li></ul>
      {!phones.length && !demo && <p className="muted">{tr('simple.phonesHelp')}</p>}</section>
    <button type="button" className="btn btn-soft simple-exit" onClick={leave}>{tr('simple.exit')}</button>
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.simple.json).
export default withSection('simple', SimpleHomePage);
