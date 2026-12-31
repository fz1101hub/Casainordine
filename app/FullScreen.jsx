'use client';
// Una pagina a tutto schermo sopra l'app (31 dicembre 2026, giro 34): lo schermo in cucina, la ricetta mentre si cucina, le routine. Il resto
// dell'app non si raggiunge finché è aperta; «Indietro» ed Esc la chiudono; lo schermo resta acceso.
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useBackLayer } from './use-back';
import { inertOutside } from './inert-outside';
import { useWakeLock } from './use-wake-lock';

export default function FullScreen({ label, close, onClose, className = '', wide = false, children }) {
  const box = useRef(null), button = useRef(null); useBackLayer(true, onClose); useWakeLock(true);
  useEffect(() => {
    const release = inertOutside(box.current), before = document.activeElement; button.current?.focus();
    // A tutto schermo davvero, se il browser lo permette; se non si può va bene anche così.
    if (wide) document.documentElement.requestFullscreen?.().catch(() => {});
    return () => { release(); if (wide && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); setTimeout(() => before?.focus?.(), 0); };
  }, [wide]);
  return <div ref={box} className={`full-screen ${className}`} role="dialog" aria-modal="true" aria-label={label} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
    <button ref={button} type="button" className="icon-button full-screen-close" aria-label={close} title={close} onClick={onClose}><X size={22} /></button>{children}</div>;
}
