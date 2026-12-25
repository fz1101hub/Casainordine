// Il tono con chi legge è uno per lingua (audit del 25 dicembre 2026): «tu» in italiano, spagnolo, tedesco e portoghese,
// «vous» in francese. Prima si mescolavano, a volte nella stessa pagina. Sono segnali, non una grammatica: prendono i
// casi che si ripetono (pronomi, possessivi, imperativi a inizio frase).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATIONS } from '../lib/i18n.mjs';

const START = '(?:^|[.:;!?»] |, )';
const SIGNS = {
  // «Sie» in mezzo alla frase è chi legge; dopo il punto o i due punti può essere «essi».
  de: /\b(?:können|möchten|wollen|müssen|haben|sind|Wenn|wenn|dass|ob|oder|und|wie|was|Was) Sie\b|\b(?:Fügen|Geben|Wählen|Prüfen|Öffnen|Laden|Löschen|Entfernen|Tragen|Klären|Erledigen|Markieren|Meinten) Sie\b|\bIhnen\b|[a-zäöüß,] Ihre?[nmrs]?\b/,
  fr: new RegExp(`(?<!\\p{L})(?:tu|toi|ton|tes)(?!\\p{L})|${START}(?:[Cc]hoisis|[Cc]oche|[Aa]joute|[Éé]cris|[Vv]érifie|[Rr]éessaie|[Tt]ouche|[Rr]egarde)(?!\\p{L})`, 'u'),
  pt: new RegExp(`(?<!\\p{L})vocês?(?!\\p{L})|${START}(?:[Aa]dicione|[Ee]scolha|[Ee]screva|[Tt]oque|[Aa]bra|[Aa]tive|[Vv]erifique|[Tt]ente|[Gg]uarde|[Ii]ndique|[Ii]ntroduza|[Ss]elecione|[Cc]onfirme|[Cc]rie|[Ee]limine|[Rr]emova|[Aa]tualize|[Mm]arque|[Cc]omece|[Uu]se|[Vv]eja)(?!\\p{L})|${START}(?:Pode|Quer|Deve) (?=ver|usar|escolher|adicionar|eliminar|testar|marcar)`, 'u'),
};
// Frasi in cui il segnale è un'altra parola.
const FINE = { de: [], fr: ['extra.backup.help'], pt: [] };

for (const [lang, sign] of Object.entries(SIGNS)) test(`${lang}: un solo modo di rivolgersi a chi legge`, () => {
  const wrong = Object.entries(TRANSLATIONS[lang]).filter(([key, text]) => typeof text === 'string' && !FINE[lang].includes(key) && sign.test(text)).map(([key, text]) => `${key}: ${text}`);
  assert.deepEqual(wrong, []);
});
