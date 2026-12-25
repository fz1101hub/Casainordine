// Secondo audit, A1: le sezioni che non si vedono all'avvio si scaricano quando si aprono.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const page = readFileSync(new URL('../app/MainApp.jsx', import.meta.url), 'utf8');

test('Sezioni caricate a richiesta (lazyPart: con «Riprova» se il file non arriva)', () => {
  assert.match(page, /const lazy=lazyPart;/);
  assert.doesNotMatch(page, /next\/dynamic/);
  for (const name of ['MailImporter', 'HouseholdHub', 'PushSettings', 'CalendarFeed', 'HomeExtra', 'V20Hub', 'V21Hub', 'SampleAccountSetup']) {
    assert.doesNotMatch(page, new RegExp(`^import ${name} from`, 'm'), `${name} importato all'avvio`);
    assert.match(page, new RegExp(`const ${name}=lazy\\(\\(\\)=>import\\('\\./${name}'\\)\\);`), name);
  }
  // La Home resta nel pacchetto iniziale: è la prima pagina che si vede.
  assert.match(page, /^import PersonalizedHome from '\.\/PersonalizedHome';$/m);
  // Niente next/dynamic nell'app: un file che non arriva faceva sparire tutta la pagina (audit del 25 dicembre 2026).
  for (const file of readdirSync(new URL('../app/', import.meta.url)).filter(f => f.endsWith('.jsx'))) assert.doesNotMatch(readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8'), /next\/dynamic/, file);
});
