// Scontrino in spesa (scelta dell'utente del 28 dicembre 2026, giro 19): dal testo di uno scontrino fotografato, negozio,
// giorno, totale e categoria di spesa. Funzioni pure per app/ReceiptExpense.jsx e per la finestra «Dove lo salvo?»
// (lib/capture.mjs). La foto si legge sul dispositivo e non si conserva. Se il totale non si trova resta vuoto: non si indovina.
import { receiptDate } from './capture.mjs';
import { addDaysISO } from './dates.mjs';

// Uno scontrino più vecchio di così, di solito, è una data letta male.
export const RECEIPT_DAYS = 400;
const AMOUNT = /(?<![\d.,])(\d{1,3}(?:[.\s]\d{3})+|\d{1,6})\s?[.,]\s?(\d{2})(?!\d|[.,]\d)/g;
const DATE = /\b(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})\b/g;
const fold = value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Dal più sicuro: «Totale complessivo» è la dicitura del documento commerciale italiano.
const TOTALS = [
  /\btot(?:ale|\.)?\s*compless/,
  /\b(?:importo\s+pagato|totale\s+(?:euro|eur\b|€|da\s+pagare|documento|scontrino)|total\s+(?:a\s+pagar|ttc|eur\b|€|a\s+payer|due|amount)|net\s+a\s+payer|gesamt(?:betrag|summe)?|zu\s+zahlen|summe|amount\s+due|grand\s+total)/,
  /^\W*tot(?:ale|al|\.)?(?=\W|\d|$)/,
  /\b(?:pagamento\s+elettronico|bancomat|pago\s*bancomat|carta\s+di\s+(?:credito|debito)|kartenzahlung|carte\s+bancaire|tarjeta|cartao)\b/,
];
const NOT_TOTAL = /\b(?:sub\s*-?\s*tot|zwischensumme|parzial|sconto|sconti|discount|descuento|remise|rabatt|desconto|pezzi|pz\b|articoli|artt?\.|items|articulos|articles|artigos|artikel|punti|points|resto|change|ruckgeld)/;
const TAX = /\b(?:iva|imposta|tva|vat|mwst|ust)\b/, TAX_IN = /\b(?:incl|inclusa|comprensivo|ttc|inkl)/;

const amounts = line => [...line.matchAll(AMOUNT)].map(m => Number(`${m[1].replace(/[.\s]/g, '')}.${m[2]}`)).filter(n => n > 0);
function findTotal(lines) {
  for (const label of TOTALS) for (let i = 0; i < lines.length; i++) {
    const line = fold(lines[i]).trim(); if (!label.test(line) || NOT_TOTAL.test(line) || (TAX.test(line) && !TAX_IN.test(line))) continue;
    const here = amounts(line); if (here.length) return here.at(-1);
    // L'importo può essere andato a capo, da solo.
    const below = lines[i + 1] && !/\p{L}{3}/u.test(lines[i + 1].replace(/eur[o]?/i, '')) ? amounts(lines[i + 1]) : []; if (below.length) return below.at(-1);
  }
  return null;
}
function findDate(text, today) {
  const oldest = addDaysISO(today, -RECEIPT_DAYS);
  return [...text.matchAll(DATE)].map(m => receiptDate(m[1])).find(d => d && d <= today && d >= oldest) || '';
}
const NOT_SHOP = /\b(?:via|viale|v\.le|piazza|p\.?zza|corso|c\.so|largo|strada|p\.?\s?iva|partita|cod\.?\s*fisc|c\.?f\.|tel|fax|www|http|documento|commerciale|scontrino|vendita|prestazione|ricevuta|copia|cliente|benvenut|cassa|operatore|calle|avenida|rue|strasse|nif|cif|siret|ust-?id|vat|receipt|rechnung|factura|facture|fatura|ticket)\b|@|\b\d{5}\b/;
const LEGAL = /\s*[,-]?\s*\b(?:s\.?\s?p\.?\s?a|s\.?\s?r\.?\s?l\.?\s?s?|s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s|soc\.?\s*coop[a-z.]*|gmbh|ltd|s\.?\s?l\.?\s?u?|lda|sarl)\b\.?.*$/i;
function findShop(lines) {
  for (const raw of lines.slice(0, 8)) {
    const name = raw.replace(/[^\p{L}\p{N}&'’. -]/gu, ' ').replace(LEGAL, '').replace(/\s+/g, ' ').replace(/^[\W_]+|[\s'’.&-]+$/gu, '').trim();
    if ((name.match(/\p{L}/gu) || []).length < 3 || !/\p{L}{2}/u.test(name) || NOT_SHOP.test(fold(raw)) || amounts(raw).length) continue;
    return (name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'’.&-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()) : name).slice(0, 60).trim();
  }
  return '';
}
// Le categorie di «Spese da dividere» (app/HouseholdHub.jsx), dalle parole dello scontrino; prima quelle del nome del negozio.
const KINDS = [
  ['Trasporti', /\b(?:carburante|benzina|gasolio|diesel|metano auto|distributore|stazione di servizio|gasolina|essence|tankstelle|gasoleo|parcheggio|parking|parkhaus|autostrad\w*|pedaggio|trenitalia|italo|taxi|autolavaggio)\b/],
  ['Salute', /\b(?:farmacia|parafarmacia|pharmacy|pharmacie|apotheke|farmacia|ottica|optik|opticien|sanitaria|medicinali|ticket sanitario)\b/],
  ['Svago', /\b(?:ristorante|pizzeria|trattoria|osteria|bar|caffe|gelateria|pub|cinema|teatro|libreria|museo|coperto|coperti|restaurant\w*|cafe|bistro\w*|cafeteria|biglietto)\b/],
  ['Spesa alimentare', /\b(?:supermercat\w*|ipermercat\w*|supermarket|supermarkt|supermarche|supermercado|alimentari|panificio|forno|macelleria|pescheria|ortofrutta|frutta|salumeria|minimarket|conad|coop|esselunga|lidl|eurospin|carrefour|penny|aldi|despar|eurospar|interspar|pam|tigros|bennet|famila|crai|sigma|iper|ipercoop|mercadona|rewe|edeka|kaufland|leclerc|auchan|intermarche|monoprix|continente|pingo doce|tesco|sainsbury\w*|latte|pane|pasta)\b/],
  ['Casa', /\b(?:ferramenta|brico\w*|ikea|leroy merlin|obi|casalinghi|colorificio|vivaio|detersivo|hornbach|bauhaus|castorama)\b/],
];
export function receiptCategory(shop, text) {
  for (const source of [shop, text]) { const words = fold(source); const hit = KINDS.find(([, re]) => re.test(words)); if (hit) return hit[0]; }
  return 'Altro';
}
const FUEL = /\b(?:benzina|gasolio|diesel|gpl auto|metano auto|carburante|super senza piombo|gasolina|gasoleo)\b/;

// { shop, amount, date, category, fuel }: amount null e date vuota se non si leggono.
export function parseReceipt(text, { today } = {}) {
  const content = String(text || '').slice(0, 20000), lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean), shop = findShop(lines);
  return { shop, amount: findTotal(lines), date: findDate(content, today), category: receiptCategory(shop, content), fuel: FUEL.test(fold(content)) };
}
// Lo scontrino di un negozio, e non la prova d'acquisto di qualcosa con la garanzia: nella finestra «Dove lo salvo?» si propone
// come spesa di casa.
const SHOP_RECEIPT = /\b(?:documento\s+commerciale|scontrino|totale\s+compless\w*|resto|pagamento\s+contant\w*|kassenbon|ticket\s+de\s+caisse|recibo\s+de\s+compra|factura\s+simplificada|fatura\s+simplificada)\b/;
const GUARANTEED = /\b(?:garanzia|matricola|numero\s+di\s+serie|s\/n|imei|modello|warranty|serial|garantie|garantia|bolletta|kwh|smc)\b/;
export const isShopReceipt = (text, found) => Boolean(found?.amount) && SHOP_RECEIPT.test(fold(text)) && !GUARANTEED.test(fold(text));
// Quanto si è letto: per scegliere fra due letture della stessa foto.
export const receiptScore = found => (found.amount ? 3 : 0) + (found.date ? 2 : 0) + (found.shop ? 1 : 0);
// La stessa spesa segnata prima: stesso giorno e stesso importo.
export const sameExpense = (expenses = [], { amount, date }) => (amount && date ? expenses.find(e => e.incurred_on === date && Math.round(Number(e.amount) * 100) === Math.round(Number(amount) * 100)) || null : null);
