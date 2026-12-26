'use client';
// Schermata di accesso e schermata di attesa. Stanno a parte dal resto dell'app (app/MainApp.jsx):
// chi apre l'app senza essere collegato scarica solo queste (scripts/prove-telefono-lento.mjs).
import { useEffect, useState } from 'react';
import { House, Bell, ChevronRight, LockKeyhole } from 'lucide-react';
import { useLanguage, LanguageSelector } from './LanguageProvider';
import { ForgotPasswordButton } from './AccountSecurity';
import { MIN_PASSWORD_LENGTH, passwordTooShort, markPasswordUpgrade, clearPasswordUpgrade } from '../lib/password-policy.mjs';
import { authErrorKey } from '../lib/friendly-error.mjs';

export function AppLoading() {
  const { t } = useLanguage();
  return <div className="loading"><div className="brand-icon"><House size={26}/></div><p>{t('v32.shell.loading')}</p></div>;
}

// onStart: la persona comincia a scrivere; si può iniziare a scaricare il resto dell'app.
export default function Auth({ client, onStart }) {
  const {t}=useLanguage();
  const [signup,setSignup] = useState(false);
  const [email,setEmail] = useState(''); const [password,setPassword] = useState('');
  const [error,setError] = useState(''); const [pending,setPending] = useState(false); const [info,setInfo] = useState('');
  // Perché si è tornati qui (sessione finita) o perché si arriva (un invito): prima si leggeva solo «Bentornato a casa»
  // (audit del 25 dicembre 2026). Il codice dell'invito resta da parte per dopo l'accesso (app/HouseholdHub.jsx).
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    try{
      const invite=new URLSearchParams(window.location.search).get('invite');
      if(invite&&/^[a-f0-9]{64}$/.test(invite))sessionStorage.setItem('pending_house_invite',invite);
      const ended=sessionStorage.getItem('casa-session-ended')&&!sessionStorage.getItem('casa-leaving');
      if(sessionStorage.getItem('pending_house_invite'))setNotice('auth.invited');else if(ended)setNotice('auth.sessionEnded');
      return ()=>{sessionStorage.removeItem('casa-session-ended');sessionStorage.removeItem('casa-leaving');};
    }catch{return undefined;}
  },[]);
  async function submit(e) {
    e.preventDefault(); setError('');
    // Password nuove: almeno 8 caratteri. Chi ne ha già una più corta entra e poi la cambia.
    if (signup && passwordTooShort(password)) { setError(t('auth.passwordTooShort')); return; }
    const upgrade = !signup && passwordTooShort(password);
    if (upgrade) markPasswordUpgrade(sessionStorage, email);
    setPending(true);
    const {data,error:err} = signup ? await client.auth.signUp({email,password}) : await client.auth.signInWithPassword({email,password});
    setPending(false);
    if (err) { if (upgrade) clearPasswordUpgrade(sessionStorage); setError(t(authErrorKey(err))); }
    else if (signup && !data.session) setError(t('auth.confirm'));
  }
  async function google() {
    onStart?.();
    const invite=new URLSearchParams(window.location.search).get('invite');
    if(invite && /^[a-f0-9]{64}$/.test(invite))sessionStorage.setItem('pending_house_invite',invite);
    const {error:err} = await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.origin}});
    if (err) setError(t(authErrorKey(err)));
  }
  return <div className="auth-wrap"><div className="auth-decoration"><span className="auth-logo"><House size={23}/></span><p>{t('auth.brandLine')}</p><h1>{t('auth.tagline')}</h1><p className="auth-intro">{t('auth.intro')}</p><div className="auth-quote"><Bell size={21}/> {t('auth.reminder')}</div></div>
    <div className="auth-card"><LanguageSelector id="auth-language" className="auth-language" label={true}/><div className="brand auth-mobile"><span className="brand-icon"><House size={22}/></span><b>Casa<span>inOrdine</span></b></div><div className="eyebrow">{t('v32.notifications.authEyebrow')}</div><h2>{t(signup?'auth.signupTitle':'auth.title')}</h2><p className="muted">{t(signup?'auth.signupHelp':'auth.loginHelp')}</p>
      {notice&&<p className="auth-info auth-notice" role="status">{t(notice)}</p>}
      <form onSubmit={submit} onFocus={onStart}><label>{t('auth.email')}<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder={t('ui.emailPlaceholder')}/></label><label>{t('auth.password')}<input type="password" minLength={signup?MIN_PASSWORD_LENGTH:undefined} autoComplete={signup?'new-password':'current-password'} required value={password} onChange={e=>setPassword(e.target.value)} placeholder={signup?t('auth.passwordHint'):undefined}/></label>{!signup&&<ForgotPasswordButton client={client} email={email} t={t} onMessage={message=>{setError('');setInfo(message);}}/>}<button className="btn btn-primary full" disabled={pending}>{t(pending?'auth.signingIn':signup?'auth.signUp':'auth.signIn')}<ChevronRight size={17}/></button></form>
      <div className="auth-separator">{t('auth.or')}</div><a className="btn btn-soft full" href="/prova" style={{textDecoration:'none',justifyContent:'center'}}><House size={18}/> {t('auth.demo')}</a><button className="btn btn-soft full" onClick={google}><span className="google-dot">G</span> {t('auth.google')}</button>
      {error&&<p className="auth-error">{error}</p>}{info&&!error&&<p className="auth-info" role="status">{info}</p>}<p className="auth-switch">{t(signup?'auth.hasAccount':'auth.noAccount')} <button onClick={()=>{setSignup(!signup);setError('');}}>{t(signup?'auth.signIn':'auth.signUp')}</button></p><p className="privacy-line"><LockKeyhole size={13}/> {t('auth.privacy')}</p>
    </div></div>;
}
