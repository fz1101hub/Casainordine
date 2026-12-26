import { NextResponse } from 'next/server';

// «Condividi» di Android arriva qui solo se il service worker (public/sw.js) non è ancora pronto: di solito la prima
// volta dopo l'installazione. Il contenuto non si legge e non si conserva: l'app chiede di condividere di nuovo.
const back = (request, query) => NextResponse.redirect(new URL('/' + query, request.url), 303);
export async function POST(request) { return back(request, '?condiviso=no'); }
export async function GET(request) { return back(request, ''); }
