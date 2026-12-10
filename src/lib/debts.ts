import type { Paise, Txn } from './types';
import { addMonths, diffDays, monthDay } from './dates';

/* Borrow and lend: money you owe someone (a friend, family, an app like Slice) or money
   someone owes you.

   The principle: borrowing or lending never changes what is yours.
   - Borrowed money that lands in your bank raises that account's balance (so it matches the
     bank), but Safe to spend and net worth leave it out: it is not your money.
   - Paying back the borrowed amount is therefore neutral too. Only interest and fees are a
     real cost, and they count as spending.
   - Money you lent has left your account, so you cannot spend it, but it is still yours:
     net worth keeps it until it comes back.

   Each debt writes its own ledger entries (kind "debtIn" / "debtOut", tagged with `debt`),
   so account balances, history and statements stay exact without special cases. */

export type DebtDirection = 'borrowed' | 'lent';
export type DebtSource = 'person' | 'app';

export type DebtPlan =
  | { type: 'none' }
  | { type: 'once'; due: string }
  | { type: 'emi'; count: number; emi: Paise; first: string };

export interface DebtPayment { id: string; amount: Paise; date: string; accountId?: string; note?: string; createdAt: number }

export interface Debt {
  id: string;
  direction: DebtDirection;
  who: string;
  source: DebtSource;
  /** The amount borrowed or lent. */
  amount: Paise;
  /** Everything to be paid back, interest and fees included. Never below `amount`. */
  total: Paise;
  date: string;
  /** Where the money landed (borrowed) or came from (lent). Empty: it never passed through your accounts. */
  accountId?: string;
  plan: DebtPlan;
  remindDaysBefore: number;
  payments: DebtPayment[];
  note?: string;
  /** Marked settled by hand (forgiven, written off, settled outside the app). */
  closedAt?: number;
  createdAt: number;
}

/** Lending apps people in India commonly borrow from. Tapping one fills the name. */
export const LENDER_APPS = ['Slice', 'Simpl', 'LazyPay', 'KreditBee', 'Navi', 'Paytm Postpaid', 'Amazon Pay Later', 'MoneyView'];

export const paidOf = (d: Debt) => d.payments.reduce((n, p) => n + p.amount, 0);
export const outstanding = (d: Debt) => Math.max(0, d.total - paidOf(d));
export const isOpen = (d: Debt) => !d.closedAt && outstanding(d) > 0;
export const interestOf = (d: Debt) => Math.max(0, d.total - d.amount);

/** The interest/fee part of one payment, spread evenly over everything to be paid back. */
export const interestPart = (d: Debt, amount: Paise) => (d.total > d.amount ? Math.round((amount * (d.total - d.amount)) / d.total) : 0);

/** Everything to pay back for a plan: an EMI plan is EMI × count; otherwise what was entered. */
export function planTotal(amount: Paise, plan: DebtPlan, entered?: Paise): Paise {
  if (plan.type === 'emi') return Math.max(amount, plan.emi * plan.count);
  return Math.max(amount, entered ?? amount);
}

export interface Instalment { n: number; of: number; date: string; amount: Paise; covered: Paise; paid: boolean }

/** The repayment schedule. Payments fill instalments in order, oldest first. */
export function schedule(d: Debt): Instalment[] {
  const p = d.plan;
  let rows: { date: string; amount: Paise }[] = [];
  if (p.type === 'once') rows = [{ date: p.due, amount: d.total }];
  if (p.type === 'emi') {
    const day = +p.first.slice(8);
    rows = Array.from({ length: p.count }, (_, i) => ({ date: i === 0 ? p.first : monthDay(addMonths(p.first.slice(0, 8) + '01', i), day), amount: p.emi }));
    // The last instalment absorbs any rounding so the plan adds up to the total.
    const sum = rows.reduce((n, r) => n + r.amount, 0);
    if (rows.length && sum !== d.total) rows[rows.length - 1].amount = Math.max(0, rows[rows.length - 1].amount + d.total - sum);
  }
  let left = paidOf(d);
  return rows.map((r, i) => {
    const covered = Math.min(r.amount, left);
    left -= covered;
    return { n: i + 1, of: rows.length, date: r.date, amount: r.amount, covered, paid: covered >= r.amount || !!d.closedAt };
  });
}

export interface Due { debt: Debt; date: string; amount: Paise; label: string; n?: number; of?: number }

/** The next unpaid date of an open debt, if it has one. */
export function nextDue(d: Debt): Due | undefined {
  if (!isOpen(d)) return undefined;
  const row = schedule(d).find((r) => !r.paid);
  if (!row) return undefined;
  return { debt: d, date: row.date, amount: Math.min(row.amount - row.covered, outstanding(d)), label: dueLabel(d, row), n: row.of > 1 ? row.n : undefined, of: row.of > 1 ? row.of : undefined };
}

export function dueLabel(d: Debt, row: Pick<Instalment, 'n' | 'of'>): string {
  if (d.direction === 'lent') return `${d.who} pays you back`;
  return row.of > 1 ? `${d.who} EMI ${row.n}/${row.of}` : `Pay back ${d.who}`;
}

/** Every unpaid date between `from` and `to` (both included), for calendars. Overdue dates are not moved. */
export function duesBetween(debts: Debt[], from: string, to: string): Due[] {
  const out: Due[] = [];
  for (const d of debts) {
    if (!isOpen(d)) continue;
    for (const r of schedule(d)) {
      if (r.paid || r.date < from || r.date > to) continue;
      out.push({ debt: d, date: r.date, amount: r.amount - r.covered, label: dueLabel(d, r), n: r.of > 1 ? r.n : undefined, of: r.of > 1 ? r.of : undefined });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Dates to show on a calendar month: unpaid and paid instalments alike (paid ones dimmed). */
export function calendarDues(debts: Debt[], from: string, to: string): (Due & { done: boolean })[] {
  const out: (Due & { done: boolean })[] = [];
  for (const d of debts) {
    for (const r of schedule(d)) {
      if (r.date < from || r.date > to) continue;
      out.push({ debt: d, date: r.date, amount: r.paid ? r.amount : r.amount - r.covered, label: dueLabel(d, r), n: r.of > 1 ? r.n : undefined, of: r.of > 1 ? r.of : undefined, done: r.paid || !isOpen(d) });
    }
  }
  return out;
}

/** Dues to nudge about today: overdue ones, and those inside their reminder window. */
export function debtReminders(debts: Debt[], today: string): (Due & { days: number })[] {
  const out: (Due & { days: number })[] = [];
  for (const d of debts) {
    const n = nextDue(d);
    if (!n) continue;
    const days = diffDays(today, n.date);
    if (days < 0 || days <= d.remindDaysBefore) out.push({ ...n, days });
  }
  return out.sort((a, b) => a.days - b.days);
}

export function totals(debts: Debt[]) {
  let owe = 0, owed = 0;
  for (const d of debts) {
    if (!isOpen(d)) continue;
    if (d.direction === 'borrowed') owe += outstanding(d); else owed += outstanding(d);
  }
  return { owe, owed };
}

/** "Due in 3 days", "Due today", "4 days overdue". */
export function whenText(date: string, today: string): string {
  const n = diffDays(today, date);
  if (n === 0) return 'due today';
  if (n === 1) return 'due tomorrow';
  if (n > 1) return `due in ${n} days`;
  return `${-n} day${n === -1 ? '' : 's'} overdue`;
}

/* ---------- Ledger entries ---------- */

export const debtTxnId = (debtId: string) => `debt:${debtId}`;
export const debtPayTxnId = (paymentId: string) => `debtpay:${paymentId}`;

/** The ledger entries a debt stands for: the money moving at the start, then each payment through an account. */
export function debtTxns(d: Debt): Txn[] {
  const out: Txn[] = [];
  const borrowed = d.direction === 'borrowed';
  if (d.accountId) {
    out.push({
      id: debtTxnId(d.id), kind: borrowed ? 'debtIn' : 'debtOut', amount: d.amount, accountId: d.accountId, category: 'debt',
      merchant: borrowed ? `Borrowed from ${d.who}` : `Lent to ${d.who}`, note: d.note, date: d.date, status: 'confirmed', source: 'manual',
      debt: { id: d.id, role: 'principal', dir: d.direction, closed: d.closedAt ? true : undefined }, createdAt: d.createdAt,
    });
  }
  for (const p of d.payments) {
    if (!p.accountId) continue;
    const interest = interestPart(d, p.amount);
    out.push({
      id: debtPayTxnId(p.id), kind: borrowed ? 'debtOut' : 'debtIn', amount: p.amount, accountId: p.accountId, category: 'debt',
      merchant: borrowed ? `Paid back ${d.who}` : `${d.who} paid you back`, note: p.note, date: p.date, status: 'confirmed', source: 'manual',
      interest: interest || undefined, debt: { id: d.id, role: 'payment', dir: d.direction, closed: d.closedAt ? true : undefined }, createdAt: p.createdAt,
    });
  }
  return out;
}

/** Suggested amount for the next payment: the next instalment, or everything left. */
export function suggestedPayment(d: Debt): Paise {
  return nextDue(d)?.amount ?? outstanding(d);
}
