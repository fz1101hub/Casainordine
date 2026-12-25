'use client';
// Quando a non funzionare è la cornice stessa dell'app (app/layout.jsx): qui servono anche html e body.
import './globals.css';
import ErrorPage from './ErrorPage';
export default function GlobalError({ error }) { return <html lang="it"><body><ErrorPage error={error}/></body></html>; }
