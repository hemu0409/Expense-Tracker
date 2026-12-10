import type { Paise } from './types';

/* Group trips live apart from the personal ledger: nothing here touches accounts,
   the daily allowance or the advisor. All money is in whole paise, so splits always
   add up exactly (any leftover paisa goes to the first people in the split). */

export interface TripMember { id: string; name: string; upi?: string; me?: boolean }

export type TripSplit =
  | { type: 'equal'; members: string[] }
  | { type: 'exact'; amounts: Record<string, Paise> }
  | { type: 'shares'; shares: Record<string, number> };

export interface TripExpense {
  id: string;
  title: string;
  amount: Paise;
  paidBy: string;
  split: TripSplit;
  category: string;
  date: string;
  note?: string;
  createdAt: number;
}

export interface TripSettlement { id: string; from: string; to: string; amount: Paise; date: string; createdAt: number }

export interface Trip {
  id: string;
  name: string;
  start: string;
  end?: string;
  members: TripMember[];
  expenses: TripExpense[];
  settlements: TripSettlement[];
  budgetPerHead?: Paise;
  /** The trip fund (kitty): everyone puts in `perHead`, one person keeps the money, shared costs are paid from it. */
  fund?: TripFund;
  status: 'active' | 'ended';
  createdAt: number;
  endedAt?: number;
}

export interface TripContribution { id: string; member: string; amount: Paise; date: string; createdAt: number }
export interface TripFund { perHead: Paise; holder: string; contributions: TripContribution[] }

/** Payer id used for expenses paid out of the trip fund. */
export const FUND = 'fund';

export const fundTarget = (t: Trip) => (t.fund ? t.fund.perHead * t.members.length : 0);
export const fundCollected = (t: Trip) => (t.fund ? t.fund.contributions.reduce((n, c) => n + c.amount, 0) : 0);
export const fundSpent = (t: Trip) => t.expenses.filter((e) => e.paidBy === FUND).reduce((n, e) => n + e.amount, 0);
export const fundLeft = (t: Trip) => fundCollected(t) - fundSpent(t);
export const putIn = (t: Trip, member: string) => (t.fund ? t.fund.contributions.filter((c) => c.member === member).reduce((n, c) => n + c.amount, 0) : 0);

export const TRIP_CATEGORIES = [
  { id: 'stay', label: 'Stay', icon: 'BedDouble', color: '#7c8cff' },
  { id: 'food', label: 'Food', icon: 'UtensilsCrossed', color: '#ff9f43' },
  { id: 'drinks', label: 'Drinks', icon: 'Wine', color: '#e056fd' },
  { id: 'travel', label: 'Travel', icon: 'Plane', color: '#22a6f2' },
  { id: 'local', label: 'Cabs & rides', icon: 'CarTaxiFront', color: '#f9ca24' },
  { id: 'fuel', label: 'Fuel', icon: 'Fuel', color: '#eb4d4b' },
  { id: 'rental', label: 'Bike / car rent', icon: 'Bike', color: '#00b894' },
  { id: 'activities', label: 'Activities', icon: 'Waves', color: '#00cec9' },
  { id: 'tickets', label: 'Tickets', icon: 'Ticket', color: '#a29bfe' },
  { id: 'shopping', label: 'Shopping', icon: 'ShoppingBag', color: '#fd79a8' },
  { id: 'groceries', label: 'Groceries', icon: 'ShoppingBasket', color: '#55efc4' },
  { id: 'other', label: 'Other', icon: 'Ellipsis', color: '#95a5a6' },
] as const;

export const tripCategory = (id: string) => TRIP_CATEGORIES.find((c) => c.id === id) ?? TRIP_CATEGORIES[TRIP_CATEGORIES.length - 1];

/** Split `total` across people by weight, in whole paise; the leftover goes one paisa at a time to the first people. */
function byWeight(total: Paise, weights: [string, number][]): Record<string, Paise> {
  const live = weights.filter(([, w]) => w > 0);
  const sum = live.reduce((n, [, w]) => n + w, 0);
  const out: Record<string, Paise> = {};
  if (!sum) return out;
  let given = 0;
  for (const [id, w] of live) { out[id] = Math.floor((total * w) / sum); given += out[id]; }
  for (let i = 0; given < total; i = (i + 1) % live.length) { out[live[i][0]]++; given++; }
  return out;
}

/** Who owes what for one expense. Always sums to the expense amount (exact splits are validated on entry). */
export function shareOf(e: TripExpense): Record<string, Paise> {
  if (e.split.type === 'equal') return byWeight(e.amount, e.split.members.map((m) => [m, 1]));
  if (e.split.type === 'shares') return byWeight(e.amount, Object.entries(e.split.shares));
  return { ...e.split.amounts };
}

export interface MemberBalance { id: string; paid: Paise; fromFund: Paise; put: Paise; held: Paise; share: Paise; sent: Paise; received: Paise; net: Paise }

/** net > 0: the group owes them. net < 0: they owe the group. Settlements already paid are counted.
    The fund is money the keeper holds for everyone: money put in counts as paid to the keeper, and
    costs paid from the fund count as paid by the keeper. Whatever is left in the fund at the end
    therefore comes out as the keeper owing it back, split by what each person put in and used. */
export function balances(t: Trip): MemberBalance[] {
  const m = new Map<string, MemberBalance>(t.members.map((x) => [x.id, { id: x.id, paid: 0, fromFund: 0, put: 0, held: 0, share: 0, sent: 0, received: 0, net: 0 }]));
  const holder = t.fund ? m.get(t.fund.holder) : undefined;
  for (const c of t.fund?.contributions ?? []) {
    const b = m.get(c.member);
    if (b) b.put += c.amount;
    if (holder) holder.held += c.amount;
  }
  for (const e of t.expenses) {
    if (e.paidBy === FUND) { if (holder) holder.fromFund += e.amount; }
    else { const payer = m.get(e.paidBy); if (payer) payer.paid += e.amount; }
    for (const [id, v] of Object.entries(shareOf(e))) { const b = m.get(id); if (b) b.share += v; }
  }
  for (const s of t.settlements) {
    const f = m.get(s.from), to = m.get(s.to);
    if (f) f.sent += s.amount;
    if (to) to.received += s.amount;
  }
  for (const b of m.values()) b.net = b.paid + b.fromFund + b.put - b.held - b.share + b.sent - b.received;
  return [...m.values()];
}

/** The fewest payments that settle everyone (largest debtor pays largest creditor first). */
export function settleUp(t: Trip): { from: string; to: string; amount: Paise }[] {
  const owe = balances(t).filter((b) => b.net < 0).map((b) => ({ id: b.id, v: -b.net })).sort((a, b) => b.v - a.v);
  const get = balances(t).filter((b) => b.net > 0).map((b) => ({ id: b.id, v: b.net })).sort((a, b) => b.v - a.v);
  const out: { from: string; to: string; amount: Paise }[] = [];
  let i = 0, j = 0;
  while (i < owe.length && j < get.length) {
    const x = Math.min(owe[i].v, get[j].v);
    if (x > 0) out.push({ from: owe[i].id, to: get[j].id, amount: x });
    owe[i].v -= x; get[j].v -= x;
    if (owe[i].v === 0) i++;
    if (get[j].v === 0) j++;
  }
  return out;
}

export const tripTotal = (t: Trip) => t.expenses.reduce((n, e) => n + e.amount, 0);

export function byCategory(t: Trip) {
  const m = new Map<string, Paise>();
  for (const e of t.expenses) m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
  return [...m.entries()].map(([id, v]) => ({ id, v })).sort((a, b) => b.v - a.v);
}

export function byDay(t: Trip) {
  const m = new Map<string, TripExpense[]>();
  for (const e of [...t.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)) {
    if (!m.has(e.date)) m.set(e.date, []);
    m.get(e.date)!.push(e);
  }
  return [...m.entries()];
}

/** "Day 2 of 5", "Day 3", or "Starts in 4 days". */
export function dayLabel(t: Trip, today: string): string {
  const d = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  if (today < t.start) { const n = d(today, t.start); return `Starts in ${n} day${n > 1 ? 's' : ''}`; }
  const day = d(t.start, today) + 1;
  if (t.end && today > t.end) return `${d(t.start, t.end) + 1} days`;
  return t.end ? `Day ${day} of ${d(t.start, t.end) + 1}` : `Day ${day}`;
}

/** A UPI deep link that opens GPay / PhonePe / Paytm with the amount filled in. */
export function upiLink(upi: string, name: string, amount: Paise, note: string) {
  const p = new URLSearchParams({ pa: upi, pn: name, am: (amount / 100).toFixed(2), cu: 'INR', tn: note.slice(0, 50) });
  return `upi://pay?${p.toString()}`;
}

export const isUpiId = (v: string) => /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(v.trim());
