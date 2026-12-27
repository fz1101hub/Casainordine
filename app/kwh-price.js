'use client';
// Prezzo al kWh scritto a mano, usato da «Quanto consuma ogni cosa» e dal fotovoltaico: resta su questo dispositivo e vale
// al posto di quello medio delle bollette (billPrice in lib/appliances.mjs).
import { normalizePrice } from '../lib/appliances.mjs';

const PRICE_KEY = 'cio-kwh-price';
export const readPrice = () => { try { return normalizePrice(localStorage.getItem(PRICE_KEY)); } catch { return null; } };
export const writePrice = value => { try { if (value) localStorage.setItem(PRICE_KEY, String(value)); else localStorage.removeItem(PRICE_KEY); } catch { /* resta per questa volta */ } };
