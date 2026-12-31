// Titolo e dettaglio di una voce dell'Agenda (lib/agenda.mjs) nella lingua scelta: li usano l'Agenda e
// «Oggi in casa» nella Home, e l'avviso della sera (lib/evening.mjs). texts dice quali dizionari di sezione sono già arrivati.
import { ruleName } from './waste.mjs';

export function agendaTitle(item, tr, { tax = false, doc = false, waste = false } = {}) {
  if (item.kind === 'tax') return tax ? tr('taxes.cal.deadline.' + item.taxKey, { year: item.year }) : tr('agenda.kind.tax');
  if (item.kind === 'document') return item.title || (doc ? tr('iddocs.kind.' + item.docKind) : tr('agenda.kind.document'));
  if (item.kind === 'maintenance') return `${tr(item.sub === 'warranty' ? 'agenda.warranty' : 'agenda.service')}: ${item.title}`;
  if (item.kind === 'meter') return `${tr('agenda.meterReading')}: ${item.title}`;
  if (item.kind === 'contract') return `${tr(item.sub === 'priceLock' ? 'agenda.priceLock' : 'agenda.renewal')}: ${item.title}`;
  if (item.kind === 'waste') return item.sub === 'bulky' ? tr('agenda.bulky') : waste ? item.rules.map(r => ruleName(r, tr)).join(', ') : tr('agenda.kind.waste');
  if (item.kind === 'staff') return item.sub === 'thirteenth' ? tr('agenda.thirteenth', { name: item.title }) : tr('agenda.inps', { name: item.title });
  if (item.kind === 'condo') return tr('agenda.condo.' + item.sub, { name: item.title });
  if (item.kind === 'occasion') return tr('agenda.occasion.' + item.sub, { name: item.title });
  if (item.kind === 'allowance') return tr('agenda.allowance', { name: item.title });
  if (item.kind === 'loan') return tr('agenda.loan.' + item.sub, { what: item.title });
  if (item.kind === 'trip' && item.sub !== 'booking') return tr('agenda.trip.' + item.sub, { what: item.title });
  if (item.kind === 'shift') return tr('agenda.shift.' + item.sub, { who: item.detail, name: item.title, until: item.until });
  if (item.kind === 'work') return tr('agenda.work.' + item.sub, { who: item.title, until: item.until });
  if (item.kind === 'fine') return tr('agenda.fine.' + item.sub, { what: item.title });
  if (item.kind === 'care') return tr('agenda.care.' + item.sub, { name: item.title, who: item.detail, until: item.until });
  if (item.kind === 'custody') return item.sub && item.sub !== 'swap' ? tr('agenda.custody.' + item.sub, { children: item.title, home: item.home, who: item.who }) : tr('agenda.custody', { children: item.title, home: item.home });
  if (item.kind === 'material') return tr('agenda.material', { what: item.title });
  if (item.kind === 'cover') return tr('agenda.cover.' + item.sub, { who: item.title, until: item.until });
  if (item.kind === 'benefit') return tr('agenda.benefit.' + item.sub, { what: item.title });
  if (item.kind === 'meeting') return tr('agenda.meeting');
  if (item.kind === 'planb') return `${tr('nav.planb')}: ${item.title ? `${item.title} (${tr(`agenda.planb.${item.sub}`)})` : tr(`agenda.planb.${item.sub}`)}`;
  if (item.kind === 'move') return tr('agenda.moveTitle', { what: tr(`agenda.move.${item.sub}`) });
  if (item.kind === 'break') return tr('agenda.break.' + item.sub, { who: item.title, count: item.count });
  if (item.kind === 'kit') return tr('agenda.kit.' + item.sub, { what: item.title });
  if (item.kind === 'policy') return tr('agenda.policy.' + item.sub, { what: item.title });
  if (item.kind === 'subscription') return tr('agenda.subscription.' + item.sub, { what: item.title });
  if (item.kind === 'car') return item.until ? tr('agenda.car.until', { what: item.title, until: item.until }) : item.title;
  if (item.kind === 'procedure') return tr('agenda.procedure.' + item.sub, { what: item.title });
  if (item.kind === 'purchase') return tr('agenda.purchase.' + item.sub, { what: item.title });
  if (item.kind === 'voucher') return tr(item.sub === 'coupon' ? 'agenda.coupon' : 'agenda.voucher', { what: item.title });
  if (item.kind === 'pact' || item.kind === 'challenge') return tr(`agenda.${item.kind}`, { what: item.title });
  if (item.kind === 'party') return tr(`agenda.party.${item.sub}`, { what: item.title });
  if (item.kind === 'favor') return tr(`agenda.favor.${item.sub}`, { who: item.title, what: tr(`agenda.favorKind.${item.favor}`) });
  if (item.kind === 'away') return tr(`agenda.away.${item.sub}`, { who: item.title });
  if (item.kind === 'school') return tr('agenda.school.' + item.sub, { what: item.title });
  if (item.kind === 'letter') return tr('agenda.letter', { who: item.title });
  if (item.kind === 'sale') return tr(`agenda.sale.${item.sub}`, { who: item.who, what: item.title });
  if (item.kind === 'freetime') return tr('agenda.freetime', { who: item.title });
  return item.title || tr('agenda.kind.' + item.kind);
}
export function agendaExtra(item, tr) {
  if (item.kind === 'chore') return tr('agenda.turnOf', { name: item.detail });
  if (item.kind === 'loan') return tr(item.sub === 'borrowed' ? 'agenda.loan.to' : 'agenda.loan.from', { person: item.detail });
  if (item.kind === 'event') return [item.people?.length ? item.people.join(', ') : '', item.part ? tr('agenda.event.part', { part: item.part.n, total: item.part.of }) : ''].filter(Boolean).join(' · ');
  if (item.kind === 'school') return [item.detail, item.bring ? tr('agenda.school.bring', { what: item.bring }) : '', item.takes ? tr('agenda.school.takes', { person: item.takes }) : '', item.collects ? tr('agenda.school.collects', { person: item.collects }) : ''].filter(Boolean).join(' · ');
  if (item.kind === 'shift') return item.free?.length ? tr('agenda.shift.free', { people: item.free.join(', ') }) : tr('agenda.shift.nobody');
  if (item.kind === 'break') return [item.detail, item.sub !== 'open' && item.count > 1 ? tr('agenda.break.days', { count: item.count }) : ''].filter(Boolean).join(' · ');
  if (item.kind === 'care') return item.what || '';
  if (item.kind === 'custody' && item.sub && item.sub !== 'swap') return item.detail;
  if (item.kind === 'custody') return [item.school ? tr(item.parent ? 'agenda.custody.schoolBy' : 'agenda.custody.school', { parent: item.parent }) : item.detail, item.bring ? tr('agenda.school.bring', { what: item.bring }) : ''].filter(Boolean).join(' · ');
  if (item.kind === 'voucher' && item.sub === 'coupon') return tr('agenda.coupon.who', { from: item.from, to: item.to });
  if (item.kind === 'challenge') return item.left ? tr('agenda.challenge.left', { amount: [item.left, item.unit].filter(Boolean).join(' ') }) : '';
  if (item.kind === 'party' && item.sub === 'todo') return [item.detail, item.who].filter(Boolean).join(' · ');
  if (item.kind === 'meal') return tr('agenda.meal.' + item.slot);
  if (item.kind === 'staff' && item.sub === 'inps') return tr('agenda.quarter', { quarter: item.quarter, year: item.year });
  if (item.kind === 'occasion' && item.years) return tr('agenda.years', { count: item.years });
  return item.detail;
}
