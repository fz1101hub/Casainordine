// Controllo automatico del codice (scelta dell'utente del 1° dicembre 2026, dopo l'audit): nomi non
// definiti (anche nei componenti JSX), import rimasti senza uso, regole degli hook di React. Prima c'era
// solo una prova con le espressioni regolari (tests/funzioni-definite.test.mjs), nata dopo che il
// pulsante «Esporta calendario» aveva smesso di funzionare per un import tolto per sbaglio.
// Si esegue con «npm run lint», anche in CI.
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['.next/**', 'node_modules/**', 'public/**', 'lib/i18n-dicts/**', 'coverage/**', 'test-results/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '19' } },
    rules: {
      'react/jsx-no-undef': 'error',
      'react/jsx-uses-vars': 'error',
      'react/jsx-uses-react': 'off',
      'react-hooks/rules-of-hooks': 'error',
      // Errore, non più avviso (1° dicembre 2026, dopo aver rivisto i 61 casi): una funzione o un valore
      // usato in un effetto e lasciato fuori dalle dipendenze mostra dati o testi vecchi. Per le funzioni
      // che non devono far ripartire l'effetto c'è useStableCallback (app/use-stable.js).
      'react-hooks/exhaustive-deps': 'error',
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Voluto: le espressioni regolari tolgono caratteri di controllo, spazi speciali e caratteri invisibili
      // dai testi incollati o letti dalle email; gli escape in più non cambiano niente.
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      'no-irregular-whitespace': ['error', { skipStrings: true, skipRegExps: true, skipTemplates: true, skipComments: true }],
    },
  },
  {
    // Le prove cercano apposta spazi multipli e caratteri combinati nei testi.
    files: ['tests/**', 'scripts/**'],
    rules: { 'no-regex-spaces': 'off', 'no-misleading-character-class': 'off' },
  },
];
