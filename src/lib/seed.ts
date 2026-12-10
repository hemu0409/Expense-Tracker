import type { Account, Budget, MerchantRule, Rule, Shortcut, Txn } from './types';
import { addDays, addMonths, todayIST } from './dates';
import { debtTxns, schedule, type Debt } from './debts';
import { occurrences, ruleToTxn, statement } from './ledger';
import { rupees } from './money';

/** Sample data for the pilot. Replaced by real accounts in Settings → Data. */
export function sampleData(cal = 'india') {
  const today = todayIST();
  const start = addDays(today, -75);

  const accounts: Account[] = [
    { id: 'hdfc', name: 'HDFC Salary', kind: 'bank', institution: 'HDFC Bank', last4: '4821', opening: rupees(14000), openingDate: start, paymentMethods: ['HDFC Debit ••4821', 'GPay', 'PhonePe'], includeInNetWorth: true, includeInAllowance: true, art: 'theme', debit: { on: true, last4: '4821', network: 'RuPay' }, upi: { on: true, apps: ['GPay', 'PhonePe'], id: 'you@okhdfcbank' }, lastReconciled: addDays(today, -6) },
    { id: 'sbi', name: 'SBI Savings', kind: 'bank', institution: 'State Bank of India', last4: '0937', opening: rupees(65000), openingDate: start, paymentMethods: ['SBI Debit ••0937'], includeInNetWorth: true, includeInAllowance: false, debit: { on: true, last4: '6604', network: 'Visa' }, upi: { on: false, apps: [] }, art: 'graphite' },
    { id: 'cash', name: 'Cash', kind: 'cash', opening: rupees(800), openingDate: start, includeInNetWorth: true, includeInAllowance: true, art: 'pearl' },
    { id: 'sbicard', name: 'SBI Card', kind: 'credit', institution: 'SBI Card', last4: '7712', opening: rupees(4200), openingDate: start, creditLimit: rupees(150000), reminder: { on: true, daysBefore: 3 }, statementDay: 5, dueDay: 25, includeInNetWorth: true, includeInAllowance: true, art: 'graphite' },
    { id: 'millennia', name: 'HDFC Millennia', kind: 'credit', institution: 'HDFC Bank', last4: '3390', opening: rupees(2600), openingDate: start, creditLimit: rupees(90000), reminder: { on: false, daysBefore: 3 }, statementDay: 18, dueDay: 8, includeInNetWorth: true, includeInAllowance: true, art: 'violet' },
    { id: 'carloan', name: 'Car loan', kind: 'loan', institution: 'HDFC Bank', opening: rupees(312000), openingDate: start, includeInNetWorth: true, includeInAllowance: false, art: 'gold' },
    { id: 'mf', name: 'Mutual funds', kind: 'investment', institution: 'Groww', opening: rupees(148000), openingDate: start, includeInNetWorth: true, includeInAllowance: false, art: 'emerald' },
  ];

  const rules: Rule[] = [
    { id: 'salary', name: 'Salary', kind: 'income', amount: rupees(85000), accountId: 'hdfc', category: 'salary', merchant: 'Salary', cadence: { type: 'lastWorkingDay' }, startDate: start, autoConfirm: true, remindDaysBefore: 0, done: [] },
    { id: 'rent', name: 'Rent', kind: 'expense', amount: rupees(18000), accountId: 'hdfc', category: 'rent', merchant: 'Rent', cadence: { type: 'monthly', day: 5 }, startDate: start, autoConfirm: true, remindDaysBefore: 3, done: [] },
    { id: 'sip', name: 'SIP · Nifty 50', kind: 'transfer', amount: rupees(5000), accountId: 'hdfc', toAccountId: 'mf', category: 'investment', merchant: 'Groww SIP', cadence: { type: 'monthly', day: 10 }, startDate: start, autoConfirm: true, remindDaysBefore: 1, done: [] },
    { id: 'sweep', name: 'Move to savings', kind: 'transfer', amount: rupees(22000), accountId: 'hdfc', toAccountId: 'sbi', category: 'transfer', merchant: 'To SBI Savings', cadence: { type: 'monthly', day: 2 }, startDate: start, autoConfirm: true, remindDaysBefore: 0, done: [] },
    { id: 'emi', name: 'Car EMI', kind: 'transfer', amount: rupees(9800), accountId: 'hdfc', toAccountId: 'carloan', category: 'emi', merchant: 'HDFC car loan', cadence: { type: 'monthly', day: 15 }, startDate: start, autoConfirm: true, remindDaysBefore: 2, done: [] },
    { id: 'netflix', name: 'Netflix', kind: 'expense', amount: rupees(649), accountId: 'millennia', category: 'subscriptions', merchant: 'Netflix', cadence: { type: 'monthly', day: 18 }, startDate: start, autoConfirm: true, remindDaysBefore: 1, done: [] },
    { id: 'phone', name: 'Jio postpaid', kind: 'expense', amount: rupees(399), accountId: 'hdfc', category: 'bills', merchant: 'Jio', cadence: { type: 'monthly', day: 22 }, startDate: start, autoConfirm: false, remindDaysBefore: 2, done: [] },
    { id: 'power', name: 'Electricity', kind: 'expense', amount: rupees(1450), accountId: 'hdfc', category: 'bills', merchant: 'TSSPDCL', cadence: { type: 'monthly', day: 12 }, startDate: start, autoConfirm: false, remindDaysBefore: 3, done: [] },
  ];

  const txns: Txn[] = [];
  for (const r of rules) {
    for (const d of occurrences(r, start, today, cal)) {
      txns.push(ruleToTxn(r, d, 'confirmed'));
      r.done.push(d);
    }
  }

  // Daily life, deterministic so the pilot looks the same on every reset.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const daily: { merchant: string; category: string; acct: string[]; min: number; max: number; p: number; time: [number, number] }[] = [
    { merchant: 'Swiggy', category: 'food', acct: ['millennia', 'hdfc'], min: 180, max: 520, p: 0.45, time: [12, 14] },
    { merchant: 'Zomato', category: 'food', acct: ['millennia', 'hdfc'], min: 220, max: 640, p: 0.25, time: [20, 22] },
    { merchant: 'Hyderabad Metro', category: 'transport', acct: ['hdfc'], min: 40, max: 80, p: 0.55, time: [8, 9] },
    { merchant: 'Uber', category: 'transport', acct: ['sbicard', 'hdfc'], min: 120, max: 380, p: 0.18, time: [18, 21] },
    { merchant: 'Blinkit', category: 'groceries', acct: ['hdfc', 'millennia'], min: 160, max: 900, p: 0.28, time: [17, 21] },
    { merchant: 'Chai Point', category: 'food', acct: ['cash', 'hdfc'], min: 30, max: 120, p: 0.4, time: [16, 17] },
    { merchant: 'BPCL', category: 'fuel', acct: ['sbicard'], min: 500, max: 1500, p: 0.09, time: [9, 19] },
    { merchant: 'Amazon', category: 'shopping', acct: ['sbicard', 'millennia'], min: 299, max: 2400, p: 0.08, time: [11, 23] },
    { merchant: 'DMart', category: 'groceries', acct: ['sbicard'], min: 900, max: 3200, p: 0.06, time: [11, 19] },
    { merchant: 'PVR Cinemas', category: 'entertainment', acct: ['millennia'], min: 380, max: 900, p: 0.04, time: [19, 21] },
    { merchant: 'Apollo Pharmacy', category: 'health', acct: ['hdfc'], min: 120, max: 780, p: 0.05, time: [10, 20] },
  ];
  let n = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    for (const k of daily) {
      if (rnd() > k.p) continue;
      const hour = k.time[0] + Math.floor(rnd() * (k.time[1] - k.time[0] + 1));
      const time = `${String(Math.min(hour, 23)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`;
      if (d === today && hour > 13) continue;
      const amt = Math.round((k.min + rnd() * (k.max - k.min)) / 10) * 10;
      txns.push({ id: `s${n++}`, kind: 'expense', amount: rupees(amt), accountId: pick(k.acct), category: k.category, merchant: k.merchant, date: d, time, status: 'confirmed', source: 'manual', createdAt: Date.now() - n });
    }
  }

  // Card payments: pay each statement in full from HDFC a few days before it is due.
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const day = Number(d.slice(8));
    for (const [cardId, payDay, label] of [['sbicard', 22, 'SBI Card payment'], ['millennia', 5, 'Millennia payment']] as const) {
      if (day !== payDay) continue;
      const card = accounts.find((a) => a.id === cardId)!;
      const billed = statement(card, txns, d).billed;
      if (billed > 0) txns.push({ id: `p${n++}`, kind: 'transfer', amount: billed, accountId: 'hdfc', toAccountId: cardId, category: 'transfer', merchant: label, date: d, status: 'confirmed', source: 'manual', createdAt: Date.now() });
    }
    if (day === 2) txns.push({ id: `w${n++}`, kind: 'transfer', amount: rupees(2000), accountId: 'hdfc', toAccountId: 'cash', category: 'transfer', merchant: 'ATM withdrawal', date: d, status: 'confirmed', source: 'manual', createdAt: Date.now() });
  }
  // One refund, linked to its purchase.
  const amazon = txns.find((t) => t.merchant === 'Amazon');
  if (amazon) txns.push({ id: `rf${n++}`, kind: 'refund', amount: Math.round(amazon.amount / 2), accountId: amazon.accountId, category: amazon.category, merchant: 'Amazon refund', date: addDays(amazon.date, 4) > today ? today : addDays(amazon.date, 4), status: 'confirmed', source: 'manual', refundOf: amazon.id, createdAt: Date.now() });

  const budgets: Budget[] = [
    { id: 'b1', category: 'food', limit: rupees(9000) },
    { id: 'b2', category: 'groceries', limit: rupees(7000) },
    { id: 'b3', category: 'transport', limit: rupees(3500) },
    { id: 'b4', category: 'shopping', limit: rupees(5000) },
    { id: 'b5', category: 'entertainment', limit: rupees(2000) },
    { id: 'b6', category: 'fuel', limit: rupees(3000) },
  ];

  const shortcuts: Shortcut[] = [
    { id: 'k1', label: 'Lunch', category: 'food', accountId: 'hdfc' },
    { id: 'k2', label: 'Fuel', category: 'fuel', accountId: 'sbicard' },
    { id: 'k3', label: 'Metro', category: 'transport', accountId: 'hdfc', amount: rupees(60) },
    { id: 'k4', label: 'Groceries', category: 'groceries', accountId: 'millennia' },
    { id: 'k5', label: 'Chai', category: 'food', accountId: 'cash', amount: rupees(40) },
  ];

  const merchantRules: MerchantRule[] = [];

  // Borrowing and lending: a Slice EMI loan, cash from a friend, and money lent to another.
  const sliceDate = addDays(today, -50);
  const slice: Debt = {
    id: 'slice', direction: 'borrowed', who: 'Slice', source: 'app', amount: rupees(12000), total: rupees(12900), date: sliceDate, accountId: 'hdfc',
    plan: { type: 'emi', count: 6, emi: rupees(2150), first: addMonths(sliceDate, 1) }, remindDaysBefore: 3, payments: [], note: 'Laptop repair', createdAt: Date.now() - 3,
  };
  for (const r of schedule(slice)) if (r.date <= today) slice.payments.push({ id: `slice-${r.n}`, amount: r.amount, date: r.date, accountId: 'hdfc', createdAt: Date.now() - 2 });
  const debts: Debt[] = [
    slice,
    { id: 'rahul', direction: 'borrowed', who: 'Rahul', source: 'person', amount: rupees(3000), total: rupees(3000), date: addDays(today, -9), accountId: 'cash', plan: { type: 'once', due: addDays(today, 6) }, remindDaysBefore: 2, payments: [], createdAt: Date.now() - 1 },
    { id: 'priya', direction: 'lent', who: 'Priya', source: 'person', amount: rupees(2000), total: rupees(2000), date: addDays(today, -16), accountId: 'hdfc', plan: { type: 'once', due: addDays(today, 10) }, remindDaysBefore: 2, payments: [], note: 'Concert tickets', createdAt: Date.now() },
  ];
  for (const d of debts) txns.push(...debtTxns(d));

  return { accounts, rules, txns, budgets, shortcuts, merchantRules, debts };
}
