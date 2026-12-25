'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

// «Copia» accanto alla password: i testi arrivano dal server, nella lingua del browser di chi apre il link.
export default function CopyText({ text, label, done }) {
  const [copied, setCopied] = useState(false);
  async function copy() { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* resta scritta: si copia a mano */ } }
  return <button type="button" className="btn btn-soft" onClick={copy}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />} <span aria-live="polite">{copied ? done : label}</span></button>;
}
