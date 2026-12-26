'use client';
// Rete di sicurezza: qualcosa è andato storto fuori da una sezione (quelle hanno il loro riquadro, app/lazy-part.jsx).
import { useEffect, useState } from 'react';
import { errorPageTexts } from '../lib/error-page-texts.mjs';

export default function ErrorPage({ error }) {
  // Il testo si sceglie nel browser: sul server la lingua non si sa.
  const [texts, setTexts] = useState(() => errorPageTexts(null));
  useEffect(() => { setTexts(errorPageTexts()); console.error('[app]', error?.message || error); }, [error]);
  return <div className="loading error-page" role="alert" lang={texts.language}>
    <h1>{texts.title}</h1><p>{texts.body}</p>
    <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>{texts.retry}</button>
  </div>;
}
