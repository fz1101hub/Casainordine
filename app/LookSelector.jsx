'use client';
import { useEffect, useState } from 'react';
import { useLanguage } from './LanguageProvider';
import { DEFAULT_LOOK, LOOKS, LOOK_OPTIONS, lookAttributes, normalizeLook, readLook, saveLook } from '../lib/look.mjs';

const EVENT = 'casainordine-look';
const storage = () => { try { return window.localStorage; } catch { return null; } };

export function applyLook(value = readLook(storage())) {
  const look = normalizeLook(value);
  for (const [name, choice] of Object.entries(lookAttributes(look))) document.documentElement.setAttribute('data-' + name, choice);
  return look;
}
// Segue la scelta fatta in un'altra scheda dello stesso dispositivo.
export function LookWatcher() {
  useEffect(() => {
    const update = () => applyLook();
    update();
    window.addEventListener('storage', update);
    window.addEventListener(EVENT, update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener(EVENT, update); };
  }, []);
  return null;
}

// Impostazioni → Aspetto: lo stile, quanto nastro e se le voci scritte da voi si vedono a mano.
export default function LookSelector() {
  const { t } = useLanguage();
  const [value, setValue] = useState(DEFAULT_LOOK);
  useEffect(() => { setValue(readLook(storage())); }, []);
  function change(patch) {
    const next = normalizeLook({ ...value, ...patch });
    setValue(next); saveLook(storage(), next); applyLook(next);
    window.dispatchEvent(new window.Event(EVENT));
  }
  const group = (name, options, big) => <div className={big ? 'look-picker' : 'look-choices'} role="radiogroup" aria-label={t('settings.look.' + name)}>
    {options.map(option => <label key={option} className={`${big ? `look-option look-option-${option}` : 'look-choice'}${value[name] === option ? ' selected' : ''}`}>
      <input type="radio" name={'settings-look-' + name} value={option} checked={value[name] === option} onChange={() => change({ [name]: option })} />
      {big && <span className="look-sample" aria-hidden="true"><i /><i /><i /></span>}
      <span>{t(`settings.look.${name}.${option}`)}</span>
    </label>)}
  </div>;
  return <div className="look-settings">
    {group('look', LOOKS, true)}
    {value.look !== 'essenziale' && <><div className="look-line"><b>{t('settings.look.tape')}</b>{group('tape', LOOK_OPTIONS.tape)}</div>
      <div className="look-line"><b>{t('settings.look.hand')}</b>{group('hand', LOOK_OPTIONS.hand)}</div></>}
  </div>;
}
