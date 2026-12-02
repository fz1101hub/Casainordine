'use client';
// Fascicolo per il CAF da stampare o salvare in PDF (lib/caf-dossier.mjs). Sullo schermo non si vede:
// la pagina lo mostra solo mentre si stampa (classe extra-print-only).
import { useLanguage } from './LanguageProvider';
import { itemWarnings } from '../lib/taxes.mjs';

export default function CafDossier({ dossier, docName = () => '', today }) {
  const { t: tr, money, date } = useLanguage();
  const euros = cents => money((Number(cents) || 0) / 100);
  const day = iso => (iso ? date(iso, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  return (
    <div className="extra-print-only caf-dossier">
      <h1>{tr('taxes.caf.title', { filing: dossier.filingYear, year: dossier.year })}</h1>
      <p className="caf-made">{tr('taxes.caf.made', { date: day(today) })}</p>
      {!dossier.count ? <p>{tr('taxes.caf.empty', { year: dossier.year })}</p> : <>
        <h2>{tr('taxes.caf.summary')}</h2>
        <table>
          <thead><tr><th scope="col">{tr('taxes.caf.col.type')}</th><th scope="col" className="num">{tr('taxes.caf.col.count')}</th><th scope="col" className="num">{tr('taxes.caf.col.total')}</th><th scope="col">{tr('taxes.caf.col.check')}</th></tr></thead>
          <tbody>{dossier.categories.map(c => <tr key={c.category}><td>{tr(`taxes.category.${c.category}`)}</td><td className="num">{c.count}</td><td className="num">{euros(c.total_cents)}</td><td>{c.warnings || ''}</td></tr>)}</tbody>
          <tfoot><tr><th scope="row">{tr('taxes.total')}</th><td className="num">{dossier.count}</td><td className="num">{euros(dossier.total_cents)}</td><td>{dossier.toCheck.length || ''}</td></tr></tfoot>
        </table>
      </>}
      <h2>{tr('taxes.caf.docs')}</h2>
      <ul className="caf-docs">
        {dossier.docs.map(d => <li key={d.key}><span aria-hidden="true">{d.ready ? '☑' : '☐'}</span> {tr(`taxes.cal.doc.${d.key}`)}
          {d.counted ? ` — ${d.count ? tr('taxes.cal.docCount', { count: d.count }) : tr('taxes.cal.docNone')}` : ''}</li>)}
      </ul>
      {dossier.toCheck.length > 0 && <>
        <h2>{tr('taxes.caf.toCheck')}</h2>
        <ul className="caf-check">{dossier.toCheck.map(({ item, warnings }) => <li key={item.id}><b>{item.description}</b> ({day(item.paid_on)}, {euros(item.amount_cents)}): {warnings.map(w => tr(`taxes.warning.${w}`)).join(' ')}</li>)}</ul>
      </>}
      {dossier.categories.map(c => (
        <section key={c.category} className="caf-category">
          <h2>{tr(`taxes.category.${c.category}`)} · {euros(c.total_cents)}</h2>
          <table>
            <thead><tr><th scope="col">{tr('taxes.caf.col.date')}</th><th scope="col">{tr('taxes.caf.col.description')}</th><th scope="col">{tr('taxes.caf.col.supplier')}</th><th scope="col">{tr('taxes.caf.col.payment')}</th><th scope="col">{tr('taxes.caf.col.document')}</th><th scope="col">{tr('taxes.caf.col.amount')}</th></tr></thead>
            <tbody>{c.items.map(i => <tr key={i.id} className={itemWarnings(i).length ? 'caf-warn' : ''}>
              <td>{day(i.paid_on)}</td><td>{i.description}{i.notes ? <small> · {i.notes}</small> : null}</td>
              <td>{[i.supplier, i.supplier_tax_code].filter(Boolean).join(' · ')}</td>
              <td>{i.payment_method ? tr(`taxes.payment.${i.payment_method}`) : ''}</td>
              <td>{docName(i)}</td><td>{euros(i.amount_cents)}</td>
            </tr>)}</tbody>
          </table>
        </section>
      ))}
      <p className="caf-note">{tr('taxes.caf.note')}</p>
      <p className="caf-note">{tr('taxes.disclaimer')}</p>
    </div>
  );
}
