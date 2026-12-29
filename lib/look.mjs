// Aspetto dell'app (scelta dell'utente del 29 dicembre 2026, giro 22): «Taccuino», con carta, nastro adesivo e scritte a
// mano, oppure «Essenziale», com'era prima. La scelta resta su questo dispositivo, come il tema chiaro o scuro: ognuno in
// famiglia può avere la sua. Dal giro 23 anche «Domestica» (pennellate di tempera, terracotta) e «Natura» (verde, carta chiara):
// sono il Taccuino con altri colori e un'altra Home (app/look-styles.css), perciò nella pagina data-look resta «taccuino» e
// data-style dice quale dei tre. I colori sono in app/look-colors.css (scripts/build-look.mjs), il resto in app/look.css.
export const LOOKS = Object.freeze(['taccuino', 'domestica', 'natura', 'essenziale']);
export const LOOK_KEY = 'casainordine-look';
// Nastro e foglietti: tanti o pochi. Scritte a mano: sì o no (chi le legge male le spegne e resta tutto il resto).
export const LOOK_OPTIONS = Object.freeze({ tape: Object.freeze(['many', 'few']), hand: Object.freeze(['yes', 'no']) });
export const DEFAULT_LOOK = Object.freeze({ look: 'taccuino', tape: 'many', hand: 'yes' });

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
export const normalizeLook = value => ({
  look: pick(value?.look, LOOKS, DEFAULT_LOOK.look),
  tape: pick(value?.tape, LOOK_OPTIONS.tape, DEFAULT_LOOK.tape),
  hand: pick(value?.hand, LOOK_OPTIONS.hand, DEFAULT_LOOK.hand),
});
export function readLook(storage) {
  try { return normalizeLook(JSON.parse(storage?.getItem(LOOK_KEY) || 'null')); } catch { return normalizeLook(null); }
}
export function saveLook(storage, value) {
  const next = normalizeLook(value);
  try {
    if (Object.keys(DEFAULT_LOOK).every(k => next[k] === DEFAULT_LOOK[k])) storage?.removeItem(LOOK_KEY); else storage?.setItem(LOOK_KEY, JSON.stringify(next));
    return true;
  } catch { return false; }
}
// Gli attributi di <html>.
export const lookAttributes = value => { const { look, ...rest } = normalizeLook(value); return { look: look === 'essenziale' ? look : 'taccuino', style: look, ...rest }; };
// Nel <head>, prima del primo disegno: senza, si vedrebbe un lampo dell'altro aspetto.
export const LOOK_SCRIPT = `(function(){var d=${JSON.stringify(DEFAULT_LOOK)},o=${JSON.stringify({ look: LOOKS, ...LOOK_OPTIONS })},s=null,e=document.documentElement;`
  + `try{s=JSON.parse(localStorage.getItem(${JSON.stringify(LOOK_KEY)})||'null')}catch(x){}`
  + `for(var k in d){var v=s&&o[k].indexOf(s[k])>=0?s[k]:d[k];if(k==='look'){e.setAttribute('data-style',v);v=v==='essenziale'?v:'taccuino'}e.setAttribute('data-'+k,v)}})();`;
