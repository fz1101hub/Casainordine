'use client';
// «Quanto paghi al kWh e al Smc» in Consumi e previsioni (lib/unit-price.mjs): costo medio per unità
// dalle bollette con il consumo, variazione, fornitori, offerta del contratto, grafico e tabella.
import { useMemo } from 'react';
import { Gauge } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { unitPriceSummary } from '../lib/unit-price.mjs';
import { todayRome } from '../lib/dates.mjs';
import { numberFormat } from '../lib/formats.mjs';

const UNIT_ID = { kWh: 'kwh', Smc: 'smc', 'm³': 'm3' };

export default function UnitPrices({ bills = [], contracts = [] }) {
  const { t: tr, money, date, locale } = useLanguage();
  const summary = useMemo(() => unitPriceSummary(bills, { today: todayRome(), contracts }), [bills, contracts]);
  const perUnit = useMemo(() => numberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 3, maximumFractionDigits: 3 }), [locale]);
  const number = useMemo(() => numberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const percent = useMemo(() => numberFormat(locale, { style: 'percent', signDisplay: 'exceptZero' }), [locale]);
  const price = (value, unit) => `${perUnit.format(value)}/${unit}`;
  const day = iso => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const short = iso => date(iso, { month: 'short', year: '2-digit' }), narrow = iso => date(iso, { month: 'narrow' });

  return <section className="panel extra-panel unit-prices" aria-labelledby="unit-prices-title">
    <h2 id="unit-prices-title"><Gauge size={19} aria-hidden="true"/> {tr('unitPrice.title')}</h2>
    <p>{tr('unitPrice.help')}</p>
    {!summary.length && <p className="muted">{tr('unitPrice.empty')}</p>}
    {summary.map(s => {
      const id = UNIT_ID[s.unit], max = Math.max(...s.series.map(r => r.price));
      return <div className="unit-price" key={s.unit}>
        <h3 id={`unit-price-${id}`}>{tr(`unitPrice.unit.${id}`)}</h3>
        {s.recent ? <>
          <p className="unit-price-value">{price(s.recent.price, s.unit)}</p>
          <p className="muted">{tr('unitPrice.recent', { count: s.recent.count, value: `${number.format(s.recent.value)} ${s.unit}`, amount: money(s.recent.amount) })}</p>
          {s.change !== null && <p>{tr('unitPrice.change', { change: percent.format(s.change / 100), price: price(s.previous.price, s.unit) })}</p>}
        </> : <p className="muted">{tr('unitPrice.noRecent')}</p>}
        <p>{tr('unitPrice.latest', { supplier: s.latest.supplier || s.latest.title, date: day(s.latest.date), price: price(s.latest.price, s.unit) })}</p>
        {s.offers.map(o => <p className="unit-price-offer" key={o.id}>{tr('unitPrice.offer', { supplier: o.supplier, service: o.service, price: price(o.price, s.unit), energy: money(o.energy), amount: money(s.latest.amount), share: o.share, other: money(o.other) })}</p>)}
        {!s.offers.length && <p className="muted">{tr('unitPrice.offerHint')}</p>}
        {s.suppliers.length > 1 && <><h4>{tr('unitPrice.suppliers')}</h4>
          <ul className="unit-price-suppliers">{s.suppliers.map(x => <li key={x.supplier}>{tr('unitPrice.supplierRow', { supplier: x.supplier || '—', price: price(x.price, s.unit), count: x.count })}</li>)}</ul></>}
        {s.series.length > 1 && <>
          <ol className="unit-chart" aria-label={tr('unitPrice.chart', { unit: s.unit })}>
            {s.series.map(r => <li key={r.id} title={`${day(r.date)} · ${r.supplier} · ${price(r.price, s.unit)}`}>
              <span className="unit-chart-plot" aria-hidden="true"><span style={{ height: `${Math.max(4, (r.price / max) * 100)}%` }}/></span>
              <span className="unit-chart-label" aria-hidden="true"><span className="year-wide">{short(r.date)}</span><span className="year-narrow">{narrow(r.date)}</span></span>
              <span className="sr-only">{tr('unitPrice.barAria', { date: day(r.date), supplier: r.supplier || r.title, price: price(r.price, s.unit) })}</span>
            </li>)}
          </ol>
          <details className="year-details"><summary>{tr('unitPrice.table')}</summary>
            <div className="table-scroll"><table className="year-table">
              <thead><tr><th scope="col">{tr('unitPrice.col.date')}</th><th scope="col">{tr('unitPrice.col.supplier')}</th><th scope="col">{tr('unitPrice.col.consumption')}</th><th scope="col">{tr('unitPrice.col.amount')}</th><th scope="col">{tr('unitPrice.col.price')}</th></tr></thead>
              <tbody>{s.series.slice().reverse().map(r => <tr key={r.id}><th scope="row">{day(r.date)}</th><td>{r.supplier || r.title}</td><td>{number.format(r.value)} {s.unit}</td><td>{money(r.amount)}</td><td>{price(r.price, s.unit)}</td></tr>)}</tbody>
            </table></div>
          </details>
        </>}
      </div>;
    })}
  </section>;
}
