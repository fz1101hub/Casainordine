// Più cose in una volta (aggiunta a voce, scelta dell'utente del 29 dicembre 2026, giro 22): «latte e pane, dentista martedì
// alle 9, bolletta della luce 45 euro il 10» diventa tre voci da confermare (app/QuickAdd.jsx). Si divide dove si riprende
// fiato (la voce mette un punto), con le virgole, con «poi» e con «e», ma solo quando le due parti stanno in piedi da sole:
// «cena con Marco e Lucia sabato» resta una cena. Nel dubbio non si divide: meglio una voce da correggere che due sbagliate.
import { fold, parseQuick } from './quick-add.mjs';
import { normalizeLanguage } from './i18n-core.mjs';
import { WORDS } from './quick-words.mjs';

export const MANY_LIMITS = Object.freeze({ text: 1200, entries: 20 });
const THEN = { it: 'e poi|poi|e anche|e inoltre', en: 'and then|then|and also', es: 'y luego|luego|y despues|y tambien', fr: 'et puis|puis|ensuite|et aussi', de: 'und dann|dann|und auch', pt: 'e depois|depois|e tambem' };
const anchored = p => Boolean(p.date || p.until || p.time || p.amount);
const toBuy = p => p.buy && !anchored(p);
// Sta in piedi da sola: una visita o una cena, una bolletta con l'importo o il giorno, una cosa da fare con il suo verbo.
const standing = p => !p.bare && (p.known && (p.type === 'event' || p.type === 'bill') && anchored(p) || p.type === 'bill' && p.amount > 0 || p.verb || p.said && !p.buy);

export function parseMany(input, options = {}) {
  const lang = normalizeLanguage(options.language), text = String(input ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').slice(0, MANY_LIMITS.text), read = part => parseQuick(part, { ...options, language: lang });
  const then = new RegExp(`(?:^|\\s*[,;]?\\s+)(?:${THEN[lang]})(?=\\s)`, 'gu'), phrases = [];
  // Le frasi: un punto o un a capo; il punto di «15.04» o di «dott. Rossi» non chiude niente.
  for (const sentence of text.split(/\n+|;\s*|(?<=\p{L}{4,}|[\d€])(?<!(?<!\p{L})(?:dott|prof|cell|herr|frau|sign|doct))[.!?]+\s+(?=\S)(?!(?<=\d\.\s+)(?:bis|und|jan|feb|mär|apr|mai|jun|jul|aug|sep|okt|nov|dez))/iu)) {
    let at = 0; const folded = fold(sentence);
    for (const m of folded.matchAll(then)) { phrases.push(sentence.slice(at, m.index)); at = m.index + m[0].length; }
    phrases.push(sentence.slice(at));
  }
  // options.kind: le voci che riconosce chi chiama (lib/quick-home.mjs): una cosa messa via o una spesa di gruppo stanno in piedi da
  // sole; un punto per la riunione tiene tutto quello che segue, tranne un impegno con il suo giorno.
  const kindOf = p => options.kind?.(p) || '', stands = p => standing(p) || ['thing', 'share'].includes(kindOf(p));
  const cut = part => {
    const whole = read(part); if (!whole) return [];
    if (whole.said === 'note') return [whole];
    for (const m of fold(part).matchAll(new RegExp(`\\s*(,(?!(?<=\\d,)\\d))\\s*|\\s+(?:${WORDS[lang].and})\\s+`, 'gu'))) {
      const comma = Boolean(m[1]), left = read(part.slice(0, m.index)), right = part.slice(m.index + m[0].length).replace(new RegExp(`^(?:${WORDS[lang].and})\\s+`, 'iu'), ''), next = read(right);
      if (!left || !next || left.bare || next.bare) continue;
      if (kindOf(left) === 'point') { if (comma && standing(next) && anchored(next)) return [left, ...cut(right)]; continue; }
      if (stands(next) && (toBuy(left) || anchored(left) || stands(left) && (comma || !standing(left))) || comma && anchored(left) && standing(left) && toBuy(next)) return [left, ...cut(right)];
    }
    return [whole];
  };
  const out = [];
  for (const phrase of phrases) {
    const clean = phrase.replace(new RegExp(`^[\\s,;.:]*(?:(?:${WORDS[lang].and})\\s+)?`, 'iu'), '').trim(); if (!clean) continue;
    const last = out.at(-1), now = read(clean);
    // Una pausa in mezzo («dentista… martedì alle 9», «bolletta della luce… 45 euro»): si attacca a quello che precede.
    if (last && now?.bare && last.type !== 'note' && !(now.date && last.date) && !(now.time && last.time) && !(now.amount && last.amount)) { out.splice(-1, 1, ...cut(`${last.text} ${clean}`)); continue; }
    out.push(...cut(clean));
  }
  // La spesa è una lista sola, anche detta a pezzi.
  const list = out.filter(toBuy), first = list[0];
  if (list.length > 1) { const seen = new Set(); first.items = list.flatMap(p => p.items).filter(i => !seen.has(fold(i.title)) && seen.add(fold(i.title))); first.title = first.items.map(i => i.title).join(', '); }
  return out.filter(p => !toBuy(p) || p === first).slice(0, MANY_LIMITS.entries);
}
