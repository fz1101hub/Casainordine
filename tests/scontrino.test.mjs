// Scontrino in spesa (scelta dell'utente del 28 dicembre 2026): lib/receipt.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isShopReceipt, parseReceipt, receiptScore, sameExpense } from '../lib/receipt.mjs';

const today = '2026-12-28', read = text => parseReceipt(text, { today });
const MARKET = `CONAD CITY\nSupermercati Rossi S.r.l.\nVia Roma 12 - 20100 Milano\nP.IVA 01234567890\nDOCUMENTO COMMERCIALE\ndi vendita o prestazione\nLATTE INTERO 10% 1,49\nPANE 4% 2,30\nSCONTO -0,50\nSUBTOTALE 3,29\nTOTALE COMPLESSIVO 23,45\ndi cui IVA 1,23\nPagamento contante 50,00\nResto 26,55\nImporto pagato 23,45\n27-12-2026 18:42 DOC. N. 0123-0045`;

test('un documento commerciale: negozio, giorno, totale complessivo e categoria', () => {
  assert.deepEqual(read(MARKET), { shop: 'Conad City', amount: 23.45, date: '2026-12-27', category: 'Spesa alimentare', fuel: false });
  assert.equal(receiptScore(read(MARKET)), 6);
  assert.ok(isShopReceipt(MARKET, read(MARKET)));
});
test('il totale: non il subtotale, l\'IVA, il contante o il resto', () => {
  assert.equal(read('BAR SPORT\nSUBTOTALE 9,00\nTOTALE IVA 1,10\nTOTALE 12,10\nCONTANTI 20,00\nRESTO 7,90').amount, 12.1);
  assert.equal(read('FARMACIA BIANCHI\nTOTALE EURO\n12 ,80').amount, 12.8, 'a capo e con uno spazio');
  assert.equal(read('NEGOZIO\nTOTALE € 1.234,50').amount, 1234.5);
  assert.equal(read('NEGOZIO\nTOTALE PEZZI 3\nBANCOMAT 18,00').amount, 18, 'solo la carta');
  assert.equal(read('NEGOZIO\nPANE 2,30\nCONTANTI 50,00').amount, null, 'non si indovina');
});
test('scontrini di altri paesi', () => {
  assert.deepEqual([read('REWE Markt GmbH\nSumme EUR 18,20\nMwSt 1,19\n24.12.2026').amount, read('LECLERC\nTOTAL TTC 31,05\nTVA 1,60').amount, read('MERCADONA S.A.\nTOTAL (€) 22,40').amount, read('CONTINENTE\nTOTAL A PAGAR 9,99').amount], [18.2, 31.05, 22.4, 9.99]);
});
test('il giorno: anno corto, niente futuro, niente date lontane', () => {
  assert.equal(read('BAR\n26/12/26 09:10').date, '2026-12-26');
  assert.equal(read('BAR\n01/03/2031\n24/12/2026').date, '2026-12-24');
  assert.equal(read('BAR\nLicenza 03/04/2009').date, '');
});
test('il nome del negozio: niente indirizzi, partita IVA o forma societaria', () => {
  assert.equal(read('DOCUMENTO COMMERCIALE\nVIA ROMA 1\n** FERRAMENTA D\'ANGELO S.N.C. **\nTOTALE 5,00').shop, 'Ferramenta D\'Angelo');
  assert.equal(read('20100 MILANO\n1234').shop, '');
});
test('categoria dal nome prima che dal resto; un rifornimento si riconosce', () => {
  assert.equal(read('FARMACIA CENTRALE\nPASTA DENTIFRICIA 3,20\nTOTALE 3,20').category, 'Salute');
  const fuel = read('STAZIONE ENI\nGASOLIO L 30,12 X 1,679\nTOTALE € 50,57'); assert.ok(fuel.fuel); assert.equal(fuel.category, 'Trasporti'); assert.equal(fuel.amount, 50.57);
  assert.equal(read('XYZ\nTOTALE 5,00').category, 'Altro');
});
test('con la garanzia o senza totale resta una prova d\'acquisto', () => {
  const tv = `ELETTRO CASA\nDOCUMENTO COMMERCIALE\nTELEVISORE\nMatricola: AB12345\nTOTALE COMPLESSIVO 499,00`;
  assert.equal(isShopReceipt(tv, read(tv)), false); assert.equal(isShopReceipt('DOCUMENTO COMMERCIALE', read('DOCUMENTO COMMERCIALE')), false);
  assert.equal(isShopReceipt('Bolletta luce\nTotale da pagare 80,00\nresto', read('Bolletta luce\nTotale da pagare 80,00')), false);
});
test('la stessa spesa già segnata; testo vuoto', () => {
  const list = [{ id: 'a', amount: '23.45', incurred_on: '2026-12-27', title: 'Conad' }];
  assert.equal(sameExpense(list, { amount: 23.45, date: '2026-12-27' }).id, 'a'); assert.equal(sameExpense(list, { amount: '23.45', date: '2026-12-26' }), null); assert.equal(sameExpense(list, { amount: '', date: '2026-12-27' }), null);
  assert.deepEqual(read(''), { shop: '', amount: null, date: '', category: 'Altro', fuel: false });
});
