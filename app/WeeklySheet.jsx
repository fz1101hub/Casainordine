'use client';
// Foglio della settimana (scelta dell'utente del 1° dicembre 2026): una pagina da stampare e appendere,
// con le terapie e i loro orari giorno per giorno, le voci dell'agenda di ogni giorno e le caselle da
// spuntare a penna. Si mostra solo durante la stampa (come il fascicolo per il CAF).
import { useLanguage } from './LanguageProvider';
import { dateFormat } from '../lib/formats.mjs';

export default function WeeklySheet({ sheet, spaceName = '', titleOf, detailOf }) {
  const { t: tr, date, locale } = useLanguage();
  const weekday = iso => { const w = dateFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)); return w.charAt(0).toUpperCase() + w.slice(1); };
  const short = iso => date(iso, { day: 'numeric', month: 'short' });
  return <div className="extra-print-only weekly-sheet">
    <h1>{tr('agenda.sheet.title')}</h1>
    <p className="weekly-sheet-range">{tr('agenda.sheet.range', { from: date(sheet.from, { day: 'numeric', month: 'long' }), to: date(sheet.to, { day: 'numeric', month: 'long', year: 'numeric' }) })}{spaceName ? ` · ${spaceName}` : ''}</p>
    {sheet.therapies.length > 0 && <>
      <h2>{tr('agenda.sheet.therapies')}</h2>
      <table className="weekly-sheet-therapies">
        <thead><tr><th scope="col">{tr('agenda.sheet.therapy')}</th>{sheet.days.map(d => <th key={d.date} scope="col">{weekday(d.date)} {short(d.date)}</th>)}</tr></thead>
        <tbody>{sheet.therapies.map(row => <tr key={row.id}>
          <th scope="row">{row.name}{row.dose ? ` (${row.dose})` : ''}{row.person ? <small> · {row.person}</small> : null}</th>
          {row.times.map((times, i) => <td key={sheet.days[i].date}>{times.map(time => <span key={time} className="weekly-sheet-dose">☐ {time}</span>)}</td>)}
        </tr>)}</tbody>
      </table>
    </>}
    {sheet.late.length > 0 && <>
      <h2>{tr('agenda.sheet.late')}</h2>
      <ul className="weekly-sheet-list">{sheet.late.map(item => <li key={item.id}>☐ {short(item.date)} · {titleOf(item)}{detailOf(item) ? ` — ${detailOf(item)}` : ''}</li>)}</ul>
    </>}
    <div className="weekly-sheet-days">{sheet.days.map(day => <section key={day.date}>
      <h2>{weekday(day.date)} {short(day.date)}</h2>
      {day.items.length
        ? <ul className="weekly-sheet-list">{day.items.map(item => <li key={item.id}>☐ {titleOf(item)}{detailOf(item) ? ` — ${detailOf(item)}` : ''}</li>)}</ul>
        : <p className="weekly-sheet-empty">—</p>}
    </section>)}</div>
    <h2>{tr('agenda.sheet.notes')}</h2>
    <div className="weekly-sheet-notes" />
  </div>;
}
