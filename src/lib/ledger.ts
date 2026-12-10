import type { Account, Paise, Rule, Settings, Txn } from './types';
import { addDays, addMonths, diffDays, lastWorkingDay, monthDay, parse, iso, weekday, ym } from './dates';

/* ---------------------------------------------------------------------------
   How money moves (one rule per kind, so every obligation is counted once):
   - expense on bank/cash/wallet: lowers that balance
   - expense on credit: raises card debt
   - income: raises the balance (or lowers debt if it lands on a card)
   - transfer A -> B: lowers A, raises B. Bank -> card lowers bank and card debt.
     Bank -> loan: principal lowers the loan, `interest` part is an expense.
   - refund: reverses the refunded part on the original account
   - debtIn / debtOut: borrowed or lent money moving in or out of an account. It changes the
     balance, but Safe to spend and net worth take it back out (see debtAdjust): borrowing
     and lending never change what is yours. Only the interest part of a repayment is spending.
--------------------------------------------------------------------------- */

export const isLiability = (a: Account) => a.kind === 'credit' || a.kind === 'loan';

/** Signed effect of one txn on one account, as "value held" (debt is negative value). */
export function effect(t: Txn, a: Account): Paise {
  const liab = isLiability(a);
  if (t.kind === 'transfer') {
    let v = 0;
    if (t.accountId === a.id) v -= t.amount;
    if (t.toAccountId === a.id) v += t.amount - (liab && a.kind === 'loan' ? t.interest ?? 0 : 0);
    return v;
  }
  if (t.accountId !== a.id) return 0;
  if (t.kind === 'expense' || t.kind === 'debtOut') return -t.amount;
  return t.amount; // income, refund, debtIn
}

/** Balance as value held. Assets positive; for cards and loans this is minus the amount owed. */
export function balance(a: Account, txns: Txn[], opts: { upTo?: string; includeExpected?: boolean } = {}): Paise {
  let v = isLiability(a) ? -a.opening : a.opening;
  for (const t of txns) {
    if (t.status === 'expected' && !opts.includeExpected) continue;
    if (opts.upTo && t.date > opts.upTo) continue;
    if (t.date < a.openingDate) continue;
    v += effect(t, a);
  }
  return v;
}

export const owed = (a: Account, txns: Txn[]) => Math.max(0, -balance(a, txns));

/** How much of the money in `accounts` is borrowed (not yours), and how much you lent out of them
    that is still to come back (yours, but not in the account). Per debt, principal only:
    borrowed principal in minus principal paid back; lent principal out minus principal returned. */
export function debtAdjust(accounts: Account[], txns: Txn[]): { borrowed: Paise; lent: Paise } {
  const ids = new Map(accounts.map((a) => [a.id, a]));
  const per = new Map<string, { dir: 'borrowed' | 'lent'; v: Paise }>();
  for (const t of txns) {
    // A record marked settled (forgiven or settled outside the app) no longer moves anything.
    if (!t.debt || t.debt.closed || t.status !== 'confirmed') continue;
    const a = ids.get(t.accountId);
    if (!a || t.date < a.openingDate) continue;
    const principal = t.amount - (t.interest ?? 0);
    const x = per.get(t.debt.id) ?? { dir: t.debt.dir, v: 0 };
    const into = t.kind === 'debtIn' ? 1 : -1;
    x.v += (t.debt.dir === 'borrowed' ? into : -into) * principal;
    per.set(t.debt.id, x);
  }
  let borrowed = 0, lent = 0;
  for (const x of per.values()) if (x.v > 0) { if (x.dir === 'borrowed') borrowed += x.v; else lent += x.v; }
  return { borrowed, lent };
}

/* ---------- Credit card statements ---------- */

export interface Statement {
  lastStatement: string; // date the last statement closed
  nextStatement: string;
  due: string; // due date of the last statement
  billed: Paise; // owed as of last statement, less payments since
  unbilled: Paise; // spending since the last statement
  outstanding: Paise; // total owed
  minDue: Paise;
  limit: Paise;
  available: Paise;
  utilization: number; // 0..1
}

export function statement(a: Account, txns: Txn[], today: string): Statement {
  const sd = a.statementDay ?? 1;
  const dd = a.dueDay ?? 20;
  let last = monthDay(today, sd);
  if (last > today) last = monthDay(addMonths(today, -1), sd);
  const next = monthDay(addMonths(last, 1), sd);
  let due = monthDay(last, dd);
  if (due <= last) due = monthDay(addMonths(last, 1), dd);
  const owedAtStatement = Math.max(0, -balance(a, txns, { upTo: last }));
  let paidSince = 0;
  let spentSince = 0;
  for (const t of txns) {
    if (t.status !== 'confirmed' || t.date <= last) continue;
    if (t.kind === 'transfer' && t.toAccountId === a.id) paidSince += t.amount;
    if (t.kind === 'refund' && t.accountId === a.id) paidSince += t.amount;
    if (t.kind === 'expense' && t.accountId === a.id) spentSince += t.amount;
  }
  const billed = Math.max(0, owedAtStatement - paidSince);
  const outstanding = owed(a, txns);
  const unbilled = Math.max(0, outstanding - billed);
  const limit = a.creditLimit ?? 0;
  const minDue = billed === 0 ? 0 : Math.min(billed, Math.max(20000, Math.round(billed * 0.05)));
  return {
    lastStatement: last, nextStatement: next, due, billed, unbilled,
    outstanding, minDue, limit, available: Math.max(0, limit - outstanding), utilization: limit ? outstanding / limit : 0,
  };
}

/* ---------- Recurring rules ---------- */

export function occurrenceIn(rule: Rule, month: string, cal: string): string | undefined {
  const ovr = rule.overrides?.[ym(month)];
  if (ovr) return ovr;
  const c = rule.cadence;
  if (c.type === 'monthly') return monthDay(month, c.day);
  if (c.type === 'lastWorkingDay') return lastWorkingDay(month, cal);
  if (c.type === 'yearly') {
    const m = parse(month).getUTCMonth() + 1;
    return m === c.month ? monthDay(month, c.day) : undefined;
  }
  return undefined;
}

/** All occurrence dates of a rule in [from, to]. */
export function occurrences(rule: Rule, from: string, to: string, cal: string): string[] {
  if (rule.paused) return [];
  const out: string[] = [];
  const start = rule.startDate > from ? rule.startDate : from;
  const end = rule.endDate && rule.endDate < to ? rule.endDate : to;
  if (start > end) return out;
  if (rule.cadence.type === 'weekly') {
    let d = start;
    while (weekday(d) !== rule.cadence.weekday) d = addDays(d, 1);
    for (; d <= end; d = addDays(d, 7)) out.push(d);
    return out;
  }
  let m = start.slice(0, 8) + '01';
  while (m <= end) {
    const d = occurrenceIn(rule, m, cal);
    if (d && d >= start && d <= end) out.push(d);
    m = addMonths(m, 1);
  }
  return out;
}

export const ruleTxnId = (ruleId: string, date: string) => `r:${ruleId}:${date}`;

export function ruleToTxn(rule: Rule, date: string, status: Txn['status']): Txn {
  return {
    id: ruleTxnId(rule.id, date), kind: rule.kind, amount: rule.amount, accountId: rule.accountId,
    toAccountId: rule.toAccountId, category: rule.category, merchant: rule.merchant, date, status,
    source: 'rule', ruleId: rule.id, createdAt: Date.now(),
  };
}

/** Catch up missed occurrences once (rule id + date). Returns new txns and updated rules. */
export function catchUp(rules: Rule[], txns: Txn[], today: string, cal: string): { add: Txn[]; rules: Rule[] } {
  const have = new Set(txns.map((t) => t.id));
  const add: Txn[] = [];
  const next = rules.map((r) => {
    const lookback = addDays(today, -62);
    const dates = occurrences(r, lookback, today, cal).filter((d) => !r.done.includes(d));
    if (!dates.length) return r;
    for (const d of dates) {
      const id = ruleTxnId(r.id, d);
      if (!have.has(id)) add.push(ruleToTxn(r, d, r.autoConfirm ? 'confirmed' : 'expected'));
    }
    return { ...r, done: [...r.done, ...dates].slice(-36) };
  });
  return { add, rules: next };
}

/* ---------- Payday and allowance ---------- */

export function nextPayday(rules: Rule[], today: string, cal: string): { date: string; amount: Paise; rule?: Rule } {
  const salary = rules.find((r) => r.kind === 'income' && r.category === 'salary' && !r.paused);
  if (!salary) {
    const d = lastWorkingDay(today, cal);
    return { date: d >= today ? d : lastWorkingDay(addMonths(today, 1), cal), amount: 0 };
  }
  const occ = occurrences(salary, addDays(today, 1), addMonths(today, 2), cal);
  const thisMonth = occurrenceIn(salary, today, cal);
  const received = thisMonth && salary.done.includes(thisMonth);
  const date = thisMonth && thisMonth >= today && !received ? thisMonth : occ[0] ?? addMonths(today, 1);
  return { date, amount: salary.amount, rule: salary };
}

export interface Commitment { date: string; name: string; amount: Paise; ruleId?: string; kind: 'expense' | 'transfer'; accountId: string }

export interface Allowance {
  spendable: Paise; // bank + cash + wallet included
  borrowed: Paise; // borrowed money sitting in those accounts: not yours, so not spendable
  cardReserve: Paise;
  commitments: Paise;
  commitmentList: Commitment[];
  buffer: Paise;
  available: Paise;
  days: number;
  perDay: Paise;
  payday: string;
  paydayAmount: Paise;
  shortfall: Paise; // > 0 when commitments exceed funds
  spentToday: Paise;
  leftToday: Paise;
}

const SPENDABLE = new Set(['bank', 'cash', 'wallet']);

export function allowance(accounts: Account[], txns: Txn[], rules: Rule[], settings: Settings, today: string, extra: Txn[] = []): Allowance {
  const all = extra.length ? [...txns, ...extra] : txns;
  const cal = settings.holidayCalendar;
  const live = accounts.filter((a) => !a.archived && a.includeInAllowance);
  const spendAccts = live.filter((a) => SPENDABLE.has(a.kind));
  const spendable = spendAccts.reduce((s, a) => s + balance(a, all), 0);
  const borrowed = debtAdjust(spendAccts, all).borrowed;
  const cards = live.filter((a) => a.kind === 'credit');
  const cardReserve = cards.reduce((s, a) => {
    const st = statement(a, all, today);
    return s + (settings.cardReserve === 'all' ? st.outstanding : st.billed);
  }, 0);
  const pay = nextPayday(rules, today, cal);
  const end = addDays(pay.date, -1);
  // Upcoming outflows from cash before payday. Card payments are already reserved above.
  const commitmentList: Commitment[] = [];
  const liveIds = new Set(live.map((a) => a.id));
  for (const r of rules) {
    if (r.kind === 'income' || r.paused) continue;
    if (!liveIds.has(r.accountId)) continue;
    const funding = accounts.find((a) => a.id === r.accountId);
    if (!funding || !SPENDABLE.has(funding.kind)) continue;
    const target = r.toAccountId ? accounts.find((a) => a.id === r.toAccountId) : undefined;
    if (target?.kind === 'credit') continue;
    for (const d of occurrences(r, today, end, cal)) {
      if (r.done.includes(d)) continue;
      commitmentList.push({ date: d, name: r.name, amount: r.amount, ruleId: r.id, kind: r.kind === 'transfer' ? 'transfer' : 'expense', accountId: r.accountId });
    }
  }
  // Expected (unconfirmed) outflows already in the ledger also count.
  for (const t of all) {
    if (t.status !== 'expected' || t.kind === 'income' || t.date > end) continue;
    const a = accounts.find((x) => x.id === t.accountId);
    if (!a || !SPENDABLE.has(a.kind)) continue;
    if (commitmentList.some((c) => c.ruleId && t.ruleId === c.ruleId && c.date === t.date)) continue;
    commitmentList.push({ date: t.date, name: t.merchant, amount: t.amount, ruleId: t.ruleId, kind: 'expense', accountId: t.accountId });
  }
  commitmentList.sort((a, b) => a.date.localeCompare(b.date));
  const commitments = commitmentList.reduce((s, c) => s + c.amount, 0);
  const buffer = settings.bufferPaise;
  const raw = spendable - borrowed - cardReserve - commitments - buffer;
  const days = Math.max(1, diffDays(today, pay.date));
  const available = Math.max(0, raw);
  const perDay = Math.floor(available / days / 100) * 100;
  const spentToday = all
    .filter((t) => t.date === today && t.kind === 'expense' && t.status === 'confirmed' && t.category !== 'emi')
    .reduce((s, t) => s + t.amount, 0);
  return {
    spendable, borrowed, cardReserve, commitments, commitmentList, buffer, available, days, perDay,
    payday: pay.date, paydayAmount: pay.amount, shortfall: raw < 0 ? -raw : 0, spentToday,
    leftToday: perDay - spentToday,
  };
}

/** Day-by-day projected cash (bank + cash + wallet) until payday, with known events. */
export function forecast(accounts: Account[], txns: Txn[], rules: Rule[], settings: Settings, today: string, extra: Txn[] = []) {
  const a = allowance(accounts, txns, rules, settings, today, extra);
  const cards = accounts.filter((x) => x.kind === 'credit' && !x.archived && x.includeInAllowance);
  const events: { date: string; name: string; amount: Paise }[] = a.commitmentList.map((c) => ({ date: c.date, name: c.name, amount: -c.amount }));
  for (const c of cards) {
    const st = statement(c, [...txns, ...extra], today);
    if (st.billed > 0 && st.due >= today && st.due < a.payday) events.push({ date: st.due, name: `${c.name} bill`, amount: -st.billed });
  }
  for (const e of extra) if (e.date > today) events.push({ date: e.date, name: e.merchant, amount: -e.amount });
  const points: { date: string; value: Paise; events: typeof events }[] = [];
  let v = a.spendable - a.borrowed; // your own cash: borrowed money is set aside to go back
  for (let d = today; d <= a.payday; d = addDays(d, 1)) {
    const ev = events.filter((e) => e.date === d);
    if (d > today) v -= a.perDay; // planned daily spending
    for (const e of ev) v += e.amount;
    if (d === a.payday) v += a.paydayAmount;
    points.push({ date: d, value: v, events: ev });
  }
  const low = points.slice(0, -1).reduce((m, p) => (p.value < m.value ? p : m), points[0]);
  return { points, low, allowance: a };
}

/** Net worth leaves borrowing and lending out: borrowed money in your accounts is not yours,
    and money you lent is still yours while it is away. */
export function netWorth(accounts: Account[], txns: Txn[]) {
  let assets = 0;
  let debts = 0;
  const live = accounts.filter((a) => !a.archived && a.includeInNetWorth);
  for (const a of live) {
    const b = balance(a, txns);
    if (b >= 0) assets += b;
    else debts += -b;
  }
  const adj = debtAdjust(live, txns);
  assets += adj.lent - adj.borrowed;
  return { assets, debts, net: assets - debts };
}

/* ---------- Spending queries ---------- */

/** What counts as spending: expenses, plus EMI interest; minus refunds. */
export function spendingIn(txns: Txn[], from: string, to: string, filter: (t: Txn) => boolean = () => true): Paise {
  let s = 0;
  for (const t of txns) {
    if (t.status !== 'confirmed' || t.date < from || t.date > to || !filter(t)) continue;
    if (t.kind === 'expense') s += t.amount;
    if (t.kind === 'refund') s -= t.amount;
    if ((t.kind === 'transfer' || (t.kind === 'debtOut' && t.debt?.dir === 'borrowed')) && t.interest) s += t.interest;
  }
  return s;
}

export function byCategory(txns: Txn[], from: string, to: string) {
  const map = new Map<string, Paise>();
  for (const t of txns) {
    if (t.status !== 'confirmed' || t.date < from || t.date > to) continue;
    if (t.kind === 'expense') map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
    if (t.kind === 'refund') map.set(t.category, (map.get(t.category) ?? 0) - t.amount);
  }
  return [...map.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
}

export function monthRange(month: string): [string, string] {
  const first = month.slice(0, 7) + '-01';
  return [first, addDays(addMonths(first, 1), -1)];
}

/** Find a txn that likely matches a draft: same amount, account (if known), date within 3 days. */
export function findMatch(txns: Txn[], amount: Paise, date: string, accountId?: string): Txn[] {
  return txns.filter((t) => t.amount === amount && Math.abs(diffDays(t.date, date)) <= 3 && (!accountId || t.accountId === accountId));
}

export function startOfWeek(d: string): string {
  const w = (weekday(d) + 6) % 7; // Monday first
  return addDays(d, -w);
}

export const toISO = iso;
