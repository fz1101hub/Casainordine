'use client';
// Resoconto dell'anno (scelta dell'utente del 1° dicembre 2026): quanto è uscito e dove, mese per
// mese, bollette e consumi rispetto all'anno prima, pagamenti in tempo e voci del 730, nello spazio
// scelto. Si stampa (o si salva in PDF) così com'è: la stampa resta chiara anche con il tema scuro.
// I calcoli sono in lib/year-report.mjs; le bollette arrivano dalla pagina, il resto si legge qui.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Printer, ScrollText } from 'lucide-react';
import { useLanguage, useSection, withSection } from './LanguageProvider';
import { friendlyError } from '../lib/friendly-error.mjs';
import { selectAll } from '../lib/select-all.mjs';
import { todayRome } from '../lib/dates.mjs';
import { reportYears, yearReport } from '../lib/year-report.mjs';
import { comparableSpending, forecastChange, nextYearForecast } from '../lib/year-forecast.mjs';
import { FORECAST_PARTS } from '../lib/spending-forecast.mjs';
import { yearIncome } from '../lib/income.mjs';
import { firstError, loadSpending } from '../lib/spending-sources.mjs';
import { useLatestRequest, useStableCallback } from './use-stable';
import { numberFormat } from '../lib/formats.mjs';

const EMPTY = Object.freeze({ expenses: [], installments: [], plans: [], healthExpenses: [], petLog: [], projectExpenses: [], taxItems: [], upcoming: [] });

function YearReport({ client, demo, user, homeId, bills = [], utilities = [], spaceName = '', onNotify = () => {}, onOpen = () => {} }) {
  const { t: tr, money, date, locale } = useLanguage();
  const notifyNow = useStableCallback(onNotify), trNow = useStableCallback(tr), beginLoad = useLatestRequest();
  const today = todayRome();
  const years = useMemo(() => reportYears(bills, today), [bills, today]);
  const [year, setYear] = useState(() => Number(today.slice(0, 4)));
  const [sources, setSources] = useState(EMPTY), [loading, setLoading] = useState(!demo);

  const load = useCallback(async () => {
    const fresh = beginLoad();
    if (demo || !client || !user?.id) { setSources(EMPTY); setLoading(false); return; }
    setLoading(true);
    // L'anno scelto e quello prima (per il confronto).
    const from = `${year - 1}-01-01`, to = `${year}-12-31`;
    const scope = query => (homeId ? query.eq('home_id', homeId) : query.eq('user_id', user.id).is('home_id', null));
    // Anno in corso: anche le rate in calendario fino a dicembre del prossimo, per la previsione.
    const current = year === Number(todayRome().slice(0, 4));
    const [spending, taxItems] = await Promise.all([
      loadSpending(client, { scope, homeId, from, to, incomes: true, due: current ? { from: `${todayRome().slice(0, 7)}-01`, to: `${year + 1}-12-31` } : null }),
      selectAll(count => scope(client.from('home_tax_items').select('id,tax_year,amount_cents', count ? { count: 'exact' } : undefined)).eq('tax_year', year).order('id')),
    ]);
    if (!fresh()) return;
    const failed = spending.error || firstError([taxItems]);
    if (failed) notifyNow(friendlyError(failed, trNow),{error:true});
    setSources({ ...spending.sources, taxItems: taxItems.data || [] });
    setLoading(false);
  }, [client, demo, homeId, user?.id, year, beginLoad, notifyNow, trNow]);
  useEffect(() => { setSources(EMPTY); load(); }, [load]);

  const report = useMemo(() => yearReport({ ...sources, bills }, year, today), [sources, bills, year, today]);
  // Le entrate, se sono segnate (lib/income.mjs): quanto è entrato e quanto è rimasto.
  const income = useMemo(() => yearIncome(sources, year, today, report.total), [sources, year, today, report.total]), incomeTexts = useSection(income ? 'income' : null);
  // Previsione dell'anno prossimo (lib/year-forecast.mjs): solo guardando l'anno in corso.
  const forecast = useMemo(() => (report.partial ? nextYearForecast({ ...sources, bills, utilities, installments: sources.upcoming, today }) : null),
    [report.partial, bills, utilities, sources, today]);
  const maxForecast = Math.max(1, ...(forecast?.months || []).map(m => m.cents));
  const euros = cents => money(cents / 100);
  const kwh = value => `${numberFormat(locale).format(value)} kWh`;
  const pct = value => (value === null ? tr('year.new') : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`);
  const monthName = month => date(`${month}-01`, { month: 'long' });
  const shortMonth = month => date(`${month}-01`, { month: 'short' });
  const narrowMonth = month => date(`${month}-01`, { month: 'narrow' });
  const maxMonth = Math.max(1, ...report.months.map(m => m.cents));
  const category = name => tr('billCategory.' + name) || name;
  const p = report.punctuality;

  return <div className="extra-main year-report">
    <div className="page-heading">
      <div>
        <div className="eyebrow">{tr('year.eyebrow')}</div>
        <h1><ScrollText size={26} aria-hidden="true" /> {tr('year.title', { year })}</h1>
        <p>{tr('year.help')}</p>
        <p className="year-print-head">{tr('year.printHead', { space: spaceName, date: date(today, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
      </div>
      <div className="heading-actions">
        <label className="year-select">{tr('year.year')}
          <select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
        </label>
        <button type="button" className="btn btn-soft" onClick={() => window.print()}><Printer size={17} aria-hidden="true" /> {tr('year.print')}</button>
      </div>
    </div>
    {demo && <div className="informative"><p>{tr('year.demo')}</p></div>}
    {report.partial && <p className="muted year-note">{tr('year.partial', { date: date(today, { day: 'numeric', month: 'long' }), previous: year - 1 })}</p>}
    {loading ? <p className="import-progress" role="status">{tr('general.loading')}</p> : <>
      <dl className="year-stats">
        <div className="year-stat"><dt>{tr('year.total')}</dt><dd>{euros(report.total)}<small>{report.previous ? tr('year.vsPrevious', { change: pct(report.change), year: year - 1, amount: euros(report.previous) }) : tr('year.noPrevious', { year: year - 1 })}</small></dd></div>
        <div className="year-stat"><dt>{tr('year.topMonth')}</dt><dd>{report.top ? monthName(report.top.month) : '—'}<small>{report.top ? euros(report.top.cents) : tr('year.nothing')}</small></dd></div>
        <div className="year-stat"><dt>{tr('year.onTime')}</dt><dd>{p.paid ? tr('year.onTimeValue', { onTime: p.onTime, paid: p.paid }) : '—'}<small>{p.share === null ? tr('year.noBillsPaid') : tr('year.onTimeShare', { share: p.share })}</small></dd></div>
        <div className="year-stat"><dt>{tr('year.deductible')}</dt><dd>{euros(report.deductible.cents)}<small>{tr('year.deductibleCount', { count: report.deductible.count })}</small></dd></div>
      </dl>

      {income && incomeTexts && <section className="panel extra-panel year-section year-income" aria-labelledby="year-income">
        <h2 id="year-income">{tr('year.income')}</h2>
        <p className={income.left < 0 ? 'year-warn' : ''}><b>{tr(income.left < 0 ? 'year.incomeShort' : 'year.incomeLeft', { amount: euros(Math.abs(income.left)), share: income.share })}</b></p>
        <table className="year-table"><tbody>
          {income.kinds.map(k => <tr key={k.kind}><th scope="row">{tr(k.kind === 'solar' ? 'year.solar' : 'income.kind.' + k.kind)}</th><td>{euros(k.cents)}</td></tr>)}
          <tr><th scope="row"><b>{tr('year.incomeTotal')}</b></th><td><b>{euros(income.total)}</b></td></tr>
          <tr><th scope="row">{tr('year.incomeSpent')}</th><td>−{euros(income.spent)}</td></tr>
        </tbody></table>
      </section>}

      {!report.total && !report.previous ? <p className="muted">{tr('year.empty', { year })}</p> : <>
        <section className="panel extra-panel year-section" aria-labelledby="year-where">
          <h2 id="year-where">{tr('year.where')}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="year-where"><table className="year-table">
            <thead><tr><th scope="col">{tr('year.col.area')}</th><th scope="col">{year}</th><th scope="col">{year - 1}</th><th scope="col">{tr('year.col.change')}</th></tr></thead>
            <tbody>{report.areas.map(a => <tr key={a.area}>
              <th scope="row">{tr('year.area.' + a.area)}<span className="year-bar" aria-hidden="true"><span style={{ width: `${a.share}%` }} /></span></th>
              <td>{euros(a.cents)} <small>{tr('year.share', { share: a.share })}</small></td><td>{a.previous ? euros(a.previous) : '—'}</td><td>{pct(a.change)}</td>
            </tr>)}</tbody>
          </table></div>
          {report.areas.some(a => a.area === 'mortgages' || a.area === 'subscriptions') && <p className="muted">{tr('year.plannedNote')}</p>}
        </section>

        <section className="panel extra-panel year-section" aria-labelledby="year-months">
          <h2 id="year-months">{tr('year.months')}</h2>
          <ol className="year-chart">
            {report.months.map(m => <li key={m.month} className={report.top?.month === m.month ? 'top' : ''}>
              <span className="year-chart-plot" aria-hidden="true"><span style={{ height: `${m.cents ? Math.max(2, (m.cents / maxMonth) * 100) : 0}%` }} /></span>
              <span className="year-chart-label" aria-hidden="true"><span className="year-wide">{shortMonth(m.month)}</span><span className="year-narrow">{narrowMonth(m.month)}</span></span>
              <span className="year-sr">{tr('year.monthAria', { month: monthName(m.month), amount: euros(m.cents) })}</span>
            </li>)}
          </ol>
          <details className="year-details"><summary>{tr('year.monthsTable')}</summary>
            <table className="year-table"><tbody>{report.months.map(m => <tr key={m.month}><th scope="row">{monthName(m.month)}</th><td>{euros(m.cents)}</td></tr>)}</tbody></table>
          </details>
        </section>

        {report.billCategories.length > 0 && <section className="panel extra-panel year-section" aria-labelledby="year-bills">
          <h2 id="year-bills">{tr('year.billTypes')}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="year-bills"><table className="year-table">
            <thead><tr><th scope="col">{tr('year.col.type')}</th><th scope="col">{year}</th><th scope="col">{year - 1}</th><th scope="col">{tr('year.col.change')}</th></tr></thead>
            <tbody>{report.billCategories.map(c => <tr key={c.category}><th scope="row">{category(c.category)}</th><td>{c.cents ? euros(c.cents) : '—'}</td><td>{c.previous ? euros(c.previous) : '—'}</td><td>{pct(c.change)}</td></tr>)}</tbody>
          </table></div>
        </section>}

        {report.consumption.length > 0 && <section className="panel extra-panel year-section" aria-labelledby="year-consumption">
          <h2 id="year-consumption">{tr('year.consumption')}</h2>
          <p className="muted">{tr('year.consumptionHelp')}</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="year-consumption"><table className="year-table">
            <thead><tr><th scope="col">{tr('year.col.type')}</th><th scope="col">{year}</th><th scope="col">{year - 1}</th><th scope="col">{tr('year.col.change')}</th></tr></thead>
            <tbody>{report.consumption.map(c => <tr key={c.category + c.unit}><th scope="row">{category(c.category)}</th><td>{c.value ? `${c.value} ${c.unit}` : '—'}</td><td>{c.previous ? `${c.previous} ${c.unit}` : '—'}</td><td>{pct(c.change)}</td></tr>)}</tbody>
          </table></div>
        </section>}
      </>}

      {report.solar && <section className="panel extra-panel year-section" aria-labelledby="year-solar">
        <h2 id="year-solar">{tr('year.solar')}</h2>
        <ul className="year-list">
          <li>{tr('year.solarProduced', { kwh: kwh(report.solar.produced), period: tr('year.solarMonths', { count: report.solar.months }) })}</li>
          <li>{tr('year.solarUsed', { kwh: kwh(report.solar.produced - report.solar.exported) })}</li>
          <li>{tr('year.solarExported', { kwh: kwh(report.solar.exported) })}{report.solar.earned > 0 ? ` ${tr('year.solarEarned', { amount: euros(report.solar.earned) })}` : ''}</li>
        </ul>
      </section>}

      {forecast && <section className="panel extra-panel year-section year-forecast" aria-labelledby="year-forecast">
        <h2 id="year-forecast">{tr('year.forecast.title', { year: forecast.year })}</h2>
        <p className="muted">{tr('year.forecast.help')}</p>
        {!forecast.total ? <p className="muted">{tr('year.forecast.empty')}</p> : <>
          <dl className="year-stats year-stats-2">
            <div className="year-stat"><dt>{tr('year.forecast.total', { year: forecast.year })}</dt><dd>{euros(forecast.total)}<small>{comparableSpending(report)
              ? tr('year.forecast.compare', { year, amount: euros(comparableSpending(report)), change: pct(forecastChange(forecast, report)) }) : tr('year.forecast.noCompare', { year })}</small></dd></div>
            <div className="year-stat"><dt>{tr('year.topMonth')}</dt><dd>{forecast.peak ? monthName(forecast.peak.month) : '—'}<small>{forecast.peak ? euros(forecast.peak.cents) : ''}</small></dd></div>
          </dl>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="year-forecast">
            <table className="year-table"><tbody>{FORECAST_PARTS.filter(part => forecast.parts[part]).map(part => <tr key={part}><th scope="row">{tr('extra.forecast.part.' + part)}</th><td>{euros(forecast.parts[part])}</td></tr>)}</tbody></table>
          </div>
          <ol className="year-chart year-chart-forecast">
            {forecast.months.map(m => <li key={m.month} className={forecast.peak?.month === m.month ? 'top' : ''}>
              <span className="year-chart-plot" aria-hidden="true"><span style={{ height: `${m.cents ? Math.max(2, (m.cents / maxForecast) * 100) : 0}%` }} /></span>
              <span className="year-chart-label" aria-hidden="true"><span className="year-wide">{shortMonth(m.month)}</span><span className="year-narrow">{narrowMonth(m.month)}</span></span>
              <span className="year-sr">{tr('year.monthAria', { month: monthName(m.month), amount: euros(m.cents) })}</span>
            </li>)}
          </ol>
          {forecast.unknown > 0 && <p className="muted">{tr('extra.forecast.unknown', { count: forecast.unknown })}</p>}
        </>}
      </section>}

      <section className="panel extra-panel year-section" aria-labelledby="year-payments">
        <h2 id="year-payments">{tr('year.payments')}</h2>
        <ul className="year-list">
          <li>{tr('year.paidOnTime', { count: p.onTime })}</li>
          <li>{tr('year.paidLate', { count: p.late })}</li>
          {p.overdue > 0 && <li className="year-warn">{tr('year.overdue', { count: p.overdue })}</li>}
          {p.open > 0 && <li>{tr('year.open', { count: p.open })}</li>}
        </ul>
        <div className="extra-buttons">
          {p.overdue > 0 && <button type="button" className="btn btn-soft" onClick={() => onOpen('bills')}>{tr('year.openBills')}</button>}
          <button type="button" className="btn btn-soft" onClick={() => onOpen('taxes')}>{tr('year.openTaxes')}</button>
        </div>
      </section>
    </>}
  </div>;
}

// Testi della sezione scaricati quando si apre (lib/i18n-core.mjs, SECTIONS).
export default withSection('year', YearReport);
