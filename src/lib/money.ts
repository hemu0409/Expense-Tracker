import type { Paise } from './types';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹12,34,567 (Indian grouping). Shows paise only when not whole rupees and `exact` is set. */
export function fmt(p: Paise, opts: { exact?: boolean; sign?: boolean } = {}): string {
  const neg = p < 0;
  const abs = Math.abs(p);
  const body = opts.exact && abs % 100 !== 0 ? inr2.format(abs / 100) : inr.format(Math.round(abs / 100));
  const s = neg ? '−' : opts.sign ? '+' : '';
  return `${s}₹${body}`;
}

/** Compact: ₹1.2L, ₹45k */
export function fmtShort(p: Paise): string {
  const r = Math.abs(p) / 100;
  const s = p < 0 ? '−' : '';
  if (r >= 1e7) return `${s}₹${(r / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (r >= 1e5) return `${s}₹${(r / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (r >= 1e3) return `${s}₹${(r / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `${s}₹${Math.round(r)}`;
}

/** Parse "1,254.50", "₹450", "4.5k", "1.2L" into paise. */
export function parseRupees(input: string): Paise | undefined {
  const m = input.replace(/[,₹\s]/g, '').match(/^(\d+(?:\.\d{1,2})?)(k|l|lakh|cr)?$/i);
  if (!m) return undefined;
  let v = parseFloat(m[1]);
  const u = (m[2] || '').toLowerCase();
  if (u === 'k') v *= 1e3;
  if (u === 'l' || u === 'lakh') v *= 1e5;
  if (u === 'cr') v *= 1e7;
  return Math.round(v * 100);
}

/** Live typing format: Indian grouping (1,23,456.50), keeps a trailing dot, max 2 decimals, optional k/L/Cr suffix. */
export function groupTyping(raw: string): string {
  const m = raw.replace(/[^\d.kKlLcCrR]/g, '').match(/^([\d.]*)([kKlL]|cr|Cr|CR)?/);
  const num = m?.[1] ?? '';
  const unit = m?.[2] ?? '';
  const dot = num.indexOf('.');
  let int = (dot >= 0 ? num.slice(0, dot) : num).replace(/^0+(?=\d)/, '').slice(0, 10);
  const dec = dot >= 0 ? num.slice(dot + 1).replace(/\./g, '').slice(0, 2) : '';
  if (int.length > 3) int = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + int.slice(-3);
  if (dot >= 0 && !int) int = '0';
  return int + (dot >= 0 ? '.' + dec : '') + unit;
}

/** Months as people say them: 0.4, 2.5, 11, 24+. */
export function fmtMonths(m: number): string {
  if (m >= 24) return '24+ months';
  const v = m >= 10 ? String(Math.round(m)) : m.toFixed(1).replace(/\.0$/, '');
  return `${v} month${v === '1' ? '' : 's'}`;
}

export const rupees = (r: number): Paise => Math.round(r * 100);
