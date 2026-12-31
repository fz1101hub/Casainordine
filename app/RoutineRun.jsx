'use client';
// Una routine a schermo intero (31 dicembre 2026, giro 35): un passo alla volta, con il disegno, il tempo che scende e un tasto solo. Il tempo che
// finisce non suona e non sgrida: dice di finire con calma. La voce è quella del telefono, se il bambino non legge ancora.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, PartyPopper, Undo2, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import FullScreen from './FullScreen';
import { STEP_ICON } from './routine-icons';
import { dateFormat } from '../lib/formats.mjs';
import { minutesTo, timerText } from '../lib/routines.mjs';

const VOICE = 'casainordine-routine-voce', remembered = () => { try { return window.localStorage.getItem(VOICE) === 'si'; } catch { return false; } };
export default function RoutineRun({ routine, done, onStep, onClose }) {
  const { t: tr, locale } = useLanguage(), [voice, setVoice] = useState(false), [now, setNow] = useState(() => Date.now()), [since, setSince] = useState(() => Date.now()), next = useRef(null), canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const at = routine.steps.findIndex(s => !done.includes(s.id)), step = routine.steps[at] || null, id = step?.id || 'fine', left = step?.minutes ? step.minutes * 60 - Math.floor((now - since) / 1000) : null, Icon = step ? STEP_ICON[step.icon] || STEP_ICON.star : PartyPopper;
  useEffect(() => { setVoice(remembered()); }, []);
  useEffect(() => { setSince(Date.now()); setNow(Date.now()); }, [id]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const say = useCallback(text => { if (!canSpeak) return; try { window.speechSynthesis.cancel(); const words = new window.SpeechSynthesisUtterance(text); words.lang = locale; words.rate = 0.9; window.speechSynthesis.speak(words); } catch {} }, [canSpeak, locale]);
  const words = step ? step.text : [tr('routines.finished', { child: routine.child }), routine.prize].filter(Boolean).join('. ');
  useEffect(() => { if (voice) say(words); }, [voice, words, say]);
  useEffect(() => () => { if (canSpeak) window.speechSynthesis.cancel(); }, [canSpeak]);
  const toggle = () => { const on = !voice; setVoice(on); if (!on && canSpeak) window.speechSynthesis.cancel(); try { window.localStorage.setItem(VOICE, on ? 'si' : 'no'); } catch {} };
  const clock = dateFormat(locale, { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now), ready = step && routine.ready_by ? minutesTo(routine.ready_by, dateFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)) : null;
  return <FullScreen label={`${routine.title}: ${routine.child}`} close={tr('routines.close')} onClose={onClose} className={`routine-run${step ? '' : ' routine-end'}`}>
    <header><p className="routine-who">{routine.child} · {routine.title}</p><p className="routine-clock">{clock}{ready !== null && <span className={ready < 0 ? 'routine-late' : ''}> · {ready < 0 ? tr('routines.lateBy', { count: -ready }) : tr('routines.readyIn', { count: ready })}</span>}</p></header>
    <ol className="routine-dots" aria-label={tr('routines.stepOf', { step: Math.min(at < 0 ? routine.steps.length : at + 1, routine.steps.length), total: routine.steps.length })}>{routine.steps.map(s => <li key={s.id} className={done.includes(s.id) ? 'done' : s.id === step?.id ? 'now' : ''} />)}</ol>
    <div className="routine-step" aria-live="polite"><span className="routine-icon"><Icon aria-hidden="true" /></span><p>{step ? step.text : tr('routines.finished', { child: routine.child })}</p>{!step && routine.prize && <p className="routine-prize hand">{routine.prize}</p>}</div>
    {left !== null && <div className="routine-time"><div className="routine-bar"><i style={{ width: `${Math.max(0, Math.min(100, (left / (step.minutes * 60)) * 100))}%` }} /></div><p role="timer">{left > 0 ? timerText(left) : tr('routines.calm')}</p></div>}
    <div className="routine-buttons">{step ? <button ref={next} type="button" className="btn btn-primary" onClick={() => onStep([...done, step.id])}><Check size={26} aria-hidden="true" /> {tr('routines.done')}</button> : <button type="button" className="btn btn-primary" onClick={onClose}>{tr('routines.bye')}</button>}
      {done.length > 0 && <button type="button" className="icon-button" aria-label={tr('routines.back')} title={tr('routines.back')} onClick={() => onStep(routine.steps.map(s => s.id).filter(s => done.includes(s)).slice(0, -1))}><Undo2 size={22} /></button>}{canSpeak && <button type="button" className="icon-button" aria-pressed={voice} aria-label={tr('routines.voice')} title={tr('routines.voice')} onClick={toggle}>{voice ? <Volume2 size={22} /> : <VolumeX size={22} />}</button>}</div></FullScreen>;
}
