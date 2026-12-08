import { createContext, useContext } from 'react';

export const PrivacyContext = createContext(false);
export const usePrivacy = () => useContext(PrivacyContext);

const eurFmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const eur0Fmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat('es-ES', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numFmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 4 });

export const MASK = '•••••';

export function eur(v: number | undefined, privacy = false, decimals = 2) {
  if (privacy) return MASK;
  if (v == null || !Number.isFinite(v)) return '—';
  return (decimals === 0 ? eur0Fmt : eurFmt).format(v);
}

export function money(v: number | undefined, currency: string, privacy = false) {
  if (privacy) return MASK;
  if (v == null || !Number.isFinite(v)) return '—';
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency, maximumFractionDigits: 4, minimumFractionDigits: 2 }).format(v);
  } catch {
    return `${numFmt.format(v)} ${currency}`;
  }
}

export function signedEur(v: number, privacy = false) {
  if (privacy) return MASK;
  return (v > 0 ? '+' : '') + eur(v);
}

export function pct(v: number | undefined, signed = false) {
  if (v == null || !Number.isFinite(v)) return '—';
  return (signed && v > 0 ? '+' : '') + pctFmt.format(v);
}

export function num(v: number | undefined, privacy = false) {
  if (privacy) return MASK;
  if (v == null || !Number.isFinite(v)) return '—';
  return numFmt.format(v);
}

export function tone(v: number) {
  return v > 0.000001 ? 'pos' : v < -0.000001 ? 'neg' : '';
}

const dateFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export function fdate(iso: string | undefined) {
  if (!iso) return '—';
  return dateFmt.format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
}

export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Lee números escritos con coma o punto decimal. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(/\s/g, '').replace(/[€$]/g, '');
  if (!t) return undefined;
  let norm = t;
  if (t.includes(',') && t.includes('.')) {
    norm = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (t.includes(',')) norm = t.replace(',', '.');
  const n = Number(norm);
  return Number.isFinite(n) ? n : undefined;
}
