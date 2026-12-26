'use client';
// Energia di casa (giro 17, 26 dicembre 2026): il fotovoltaico e le scorte per scaldarsi, una sezione sola perché quasi
// nessuno le ha tutte e due.
import { useLanguage, withSection } from './LanguageProvider';
import Heating from './Heating';
import Solar from './Solar';

function EnergyPage(props) {
  const { t: tr } = useLanguage();
  return <div className="extra-main energy">
    <div className="page-heading"><div><div className="eyebrow">{tr('energy.eyebrow')}</div><h1>{tr('nav.energy')}</h1><p>{tr('energy.help')}</p></div></div>
    <Solar {...props} />
    <Heating {...props} />
  </div>;
}

// I testi arrivano quando si apre la sezione (lib/i18n-dicts/<lingua>.energy.json).
export default withSection('energy', EnergyPage);
