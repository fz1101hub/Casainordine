// I formati di numeri e date si preparano una volta sola (30 dicembre 2026, giro 32): creare un Intl.NumberFormat o un
// Intl.DateTimeFormat costa molto più che usarlo, e con migliaia di voci una pagina restava ferma per secondi sul telefono.
const made = new Map();
function keep(kind, Format, locale, options) {
  const key = `${kind}|${locale}|${JSON.stringify(options || null)}`; let found = made.get(key);
  if (!found) { found = new Format(locale, options); if (made.size > 500) made.clear(); made.set(key, found); }
  return found;
}
export const numberFormat = (locale, options) => keep('n', Intl.NumberFormat, locale, options);
export const pluralRules = locale => keep('p', Intl.PluralRules, locale);
export const dateFormat = (locale, options) => keep('d', Intl.DateTimeFormat, locale, options);
