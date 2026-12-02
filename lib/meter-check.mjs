// Controllo di una lettura del contatore prima di salvarla (scelta dell'utente del 2 dicembre 2026):
// una cifra in più o in meno rovina la stima della prossima bolletta. Non blocca niente: dice cosa
// sembra strano e chi scrive conferma o corregge. Usato nel browser (niente dizionario qui).

export const METER_CHECK = Object.freeze({ historyDays: 365, minDays: 7, factor: 3, minExcess: 20 });

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const days = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
const key = name => String(name || '').trim().toLowerCase();

// readings: letture dello spazio; candidate: { meter_name, unit, read_value, read_on }.
// Restituisce null se va tutto bene, altrimenti { issue, ... }:
// - future: data dopo oggi;
// - sameDay: c'è già una lettura dello stesso contatore quel giorno (other: quella);
// - lower: più bassa della lettura precedente (previous);
// - higherThanNext: più alta della lettura successiva (next), se si scrive una lettura passata;
// - high: molto più alta del solito (expected: valore atteso, rate: consumo al giorno di solito).
export function checkReading(readings, candidate, { today } = {}) {
  const value = Number(candidate?.read_value), on = String(candidate?.read_on || '');
  if (!Number.isFinite(value) || !ISO_DATE.test(on)) return null;
  if (ISO_DATE.test(String(today || '')) && on > today) return { issue: 'future' };
  const same = (readings || []).filter(r => r && key(r.meter_name) === key(candidate.meter_name) && r.unit === candidate.unit && ISO_DATE.test(String(r.read_on || '')) && Number.isFinite(Number(r.read_value)))
    .map(r => ({ ...r, value: Number(r.read_value) }))
    .sort((a, b) => a.read_on.localeCompare(b.read_on));
  const other = same.find(r => r.read_on === on);
  if (other) return { issue: 'sameDay', other };
  const before = same.filter(r => r.read_on < on), after = same.filter(r => r.read_on > on);
  const previous = before[before.length - 1], next = after[0];
  if (previous && value < previous.value) return { issue: 'lower', previous };
  if (next && value > next.value) return { issue: 'higherThanNext', next };
  if (!previous) return null;
  // Di solito: dalla lettura più vecchia dell'ultimo anno alla precedente, ad almeno una settimana.
  const base = before.find(r => days(r.read_on, previous.read_on) <= METER_CHECK.historyDays && days(r.read_on, previous.read_on) >= METER_CHECK.minDays);
  if (!base || previous.value < base.value) return null;
  const rate = (previous.value - base.value) / days(base.read_on, previous.read_on);
  const elapsed = Math.max(1, days(previous.read_on, on));
  const expected = previous.value + rate * elapsed;
  const used = value - previous.value;
  if (used > Math.max(rate * elapsed * METER_CHECK.factor, rate * elapsed + METER_CHECK.minExcess)) {
    return { issue: 'high', previous, expected: Math.round(expected), rate, used };
  }
  return null;
}
