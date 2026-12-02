// Controllo automatico del codice (1° dicembre 2026): ESLint con le regole di React gira in CI e trova
// davvero i problemi che deve trovare. Prova su piccoli file in memoria, con la configurazione del progetto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';

const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname });
const rules = async (code, file = 'app/Prova.jsx') => (await eslint.lintText(code, { filePath: file }))[0].messages.map(m => m.ruleId);

test('nomi non definiti, anche come componenti: errore', async () => {
  assert.ok((await rules("export function A(){ return exportCalendar(); }")).includes('no-undef'), 'funzione non importata');
  assert.ok((await rules("export default function A(){ return <Missing/>; }")).includes('react/jsx-no-undef'), 'componente non importato');
});

test('import senza uso: errore; usato solo in JSX: va bene', async () => {
  assert.ok((await rules("import { X } from 'lucide-react';\nexport default function A(){ return null; }")).includes('no-unused-vars'));
  assert.deepEqual(await rules("import { X } from 'lucide-react';\nexport default function A(){ return <X/>; }"), []);
});

test('hook fuori dalle regole: errore', async () => {
  assert.ok((await rules("import { useState } from 'react';\nexport default function A({ on }){ if (on) { const [x] = useState(0); return x; } return null; }")).includes('react-hooks/rules-of-hooks'));
});

test('in CI prima dei test, con lo script npm run lint', () => {
  const workflow = readFileSync(new URL('../.github/workflows/tests.yml', import.meta.url), 'utf8');
  assert.match(workflow, /run: npm run lint\n\s+- name: Esegui i test di logica/);
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts.lint, 'eslint .');
});
