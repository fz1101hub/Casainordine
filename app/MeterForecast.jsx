'use client';
// «Prossima bolletta dalle autoletture» in Consumi e previsioni (lib/meter-forecast.mjs): consumo al
// giorno dalle letture del contatore, prossimo periodo come l'ultima bolletta, spesa al costo medio per
// unità (lib/unit-price.mjs), confronto con la stima dell'utenza.
import { useMemo } from 'react';
import { Gauge } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { meterForecasts } from '../lib/meter-forecast.mjs';
import { unitPriceSummary } from '../lib/unit-price.mjs';
import { todayRome } from '../lib/dates.mjs';
import { numberFormat } from '../lib/formats.mjs';

export default function MeterForecast({ readings = [], bills = [], utilities = [] }) {
  const { t: tr, money, date, locale } = useLanguage();
  const list = useMemo(() => {
    const today = todayRome();
    const prices = Object.fromEntries(unitPriceSummary(bills, { today }).map(s => [s.unit, (s.recent || s.latest).price]));
    return meterForecasts(readings, bills, { today, prices, utilities });
  }, [readings, bills, utilities]);
  const number = useMemo(() => numberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const perUnit = useMemo(() => numberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 3, maximumFractionDigits: 3 }), [locale]);
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  if (!readings.length) return null;
  return <section className="panel extra-panel meter-forecast" aria-labelledby="meter-forecast-title">
    <h2 id="meter-forecast-title"><Gauge size={19} aria-hidden="true"/> {tr('meterForecast.title')}</h2>
    <p>{tr('meterForecast.help')}</p>
    <ul className="meter-forecast-list">{list.map(f => <li key={`${f.meter}|${f.unit}`}>
      <b>{f.meter}</b>
      {f.problem === 'few' && <p className="muted">{tr('meterForecast.few')}</p>}
      {f.problem === 'lower' && <p className="muted">{tr('meterForecast.lower', { from: day(f.from), to: day(f.to) })}</p>}
      {!f.problem && <>
        <p className="meter-forecast-value">{f.cost !== null
          ? tr('meterForecast.estimate', { consumption: `${number.format(f.consumption)} ${f.unit}`, cost: money(f.cost) })
          : tr('meterForecast.estimateNoPrice', { consumption: `${number.format(f.consumption)} ${f.unit}` })}</p>
        <p className="muted">{tr(f.fromBill ? 'meterForecast.period' : 'meterForecast.periodDefault', { from: day(f.periodFrom), to: day(f.periodTo), count: f.periodDays })}</p>
        <p className="muted">{tr('meterForecast.rate', { rate: `${number.format(f.rate)} ${f.unit}`, from: day(f.from), to: day(f.to) })}</p>
        {f.price !== null ? <p className="muted">{tr('meterForecast.price', { price: `${perUnit.format(f.price)}/${f.unit}` })}</p> : <p className="muted">{tr('meterForecast.noPrice')}</p>}
        {f.utility?.far && <p className="meter-forecast-utility">{tr('meterForecast.utilityFar', { supplier: f.utility.supplier, estimate: money(f.utility.estimate) })}</p>}
      </>}
    </li>)}</ul>
  </section>;
}
