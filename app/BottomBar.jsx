'use client';
// Barra in basso sul telefono (giro 22): Home, Agenda, «+», la spesa (o le bollette nello spazio privato, dove la lista
// della spesa non c'è) e «Altro», che apre il menu. Con la vista semplice non c'è: lì bastano i pulsanti grandi.
import { CalendarDays, House, LayoutGrid, Plus, ReceiptText, ShoppingBasket } from 'lucide-react';
import { useLanguage } from './LanguageProvider';

export default function BottomBar({ tab, homeId, menuOpen, onOpen, onMenu, onAdd }) {
  const { t } = useLanguage();
  const third = homeId ? { id: 'shopping', icon: ShoppingBasket } : { id: 'bills', icon: ReceiptText };
  const item = ({ id, icon: Icon }) => <button key={id} type="button" className={`bar-item${tab === id ? ' active' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => onOpen(id)}><Icon size={23} aria-hidden="true" /><span>{t('bar.' + id)}</span></button>;
  return <nav className="bottom-bar" aria-label={t('bar.label')}>
    {item({ id: 'dashboard', icon: House })}{item({ id: 'agenda', icon: CalendarDays })}
    {onAdd ? <button type="button" className="bar-add" aria-label={t('bar.add')} onClick={onAdd}><Plus size={27} aria-hidden="true" /></button> : <span className="bar-gap" />}
    {item(third)}
    <button type="button" className="bar-item" aria-expanded={menuOpen} aria-controls="menu" onClick={onMenu}><LayoutGrid size={23} aria-hidden="true" /><span>{t('bar.more')}</span></button>
  </nav>;
}
