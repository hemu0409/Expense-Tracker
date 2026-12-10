import type { Account, Paise, Rule, Settings, Txn } from './types';
import { addDays, addMonths, monthDay, todayIST } from './dates';
import { balance, debtAdjust, isLiability, nextPayday, spendingIn, statement } from './ledger';
import { debtReminders, interestOf, isOpen, outstanding, totals, whenText, type Debt } from './debts';
import { fmt, fmtMonths } from './money';

/* A rule-based advisor that reads only this ledger. It explains the habits that move a
   credit score (CIBIL and similar weight payment history and utilisation most) and the
   cash habits that keep those payments safe. It does not see your real bureau score. */

export type Tone = 'good' | 'watch' | 'act';
export interface Advice {
  id: string;
  tone: Tone;
  area: 'Payments' | 'Utilisation' | 'Cash' | 'Debt' | 'Habits';
  title: string;
  detail: string;
  action?: { label: string; kind: 'pay' | 'reminder' | 'tab'; accountId?: string; amount?: Paise; tab?: string };
  impact: number; // points this costs on the habit score
}

export interface CardHistory { statement: string; due: string; billed: Paise; paid: Paise; onTime: boolean; fullyPaid: boolean }

/** How each of the last few closed statements was paid. */
export function cardHistory(a: Account, txns: Txn[], today = todayIST(), months = 4): CardHistory[] {
  const sd = a.statementDay ?? 1, dd = a.dueDay ?? 20;
  const out: CardHistory[] = [];
  for (let k = 0; k <= months; k++) {
    const s = monthDay(addMonths(today, -k), sd);
    if (s > today || s < a.openingDate) continue;
    let due = monthDay(s, dd);
    if (due <= s) due = monthDay(addMonths(s, 1), dd);
    if (due >= today) continue; // still open, not judged yet
    const billed = Math.max(0, -balance(a, txns, { upTo: s }));
    if (!billed) continue;
    let paid = 0;
    for (const t of txns) {
      if (t.status !== 'confirmed' || t.date <= s || t.date > due) continue;
      if ((t.kind === 'transfer' && t.toAccountId === a.id) || (t.kind === 'refund' && t.accountId === a.id)) paid += t.amount;
    }
    const minDue = Math.min(billed, Math.max(20000, Math.round(billed * 0.05)));
    out.push({ statement: s, due, billed, paid, onTime: paid >= minDue, fullyPaid: paid >= billed });
  }
  return out.sort((x, y) => y.statement.localeCompare(x.statement));
}

export interface Health {
  score: number; // 0–100 habit score
  grade: 'Excellent' | 'Good' | 'Fair' | 'Needs work';
  utilisation: number; // across all cards
  limit: Paise;
  owed: Paise;
  onTimeRate: number; // 0–1 over judged statements
  judged: number;
  emergencyMonths: number | null; // null until there are about two weeks of spending
  liquid: Paise;
  monthlySpend: Paise | null;
  emiShare: number; // EMIs as a share of monthly income
  savingsRate: number;
  advice: Advice[];
}

export function assess(accounts: Account[], txns: Txn[], rules: Rule[], settings: Settings, today = todayIST(), debts: Debt[] = []): Health {
  const live = accounts.filter((a) => !a.archived);
  const cards = live.filter((a) => a.kind === 'credit');
  const advice: Advice[] = [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const rs = (p: Paise) => fmt(p);

  // ---- Utilisation (about a third of most bureau models) ----
  let limit = 0, owed = 0;
  for (const c of cards) {
    const st = statement(c, txns, today);
    limit += st.limit; owed += st.outstanding;
    if (st.limit && st.utilization > 0.3) {
      const target = Math.round(st.limit * 0.3);
      const pay = st.outstanding - target;
      advice.push({
        id: `util-${c.id}`, tone: st.utilization > 0.5 ? 'act' : 'watch', area: 'Utilisation',
        title: `${c.name} is ${pct(st.utilization)} used`,
        detail: `Banks report the balance on your statement date (${st.nextStatement.slice(8)} of the month). Pay ${rs(pay)} before ${st.nextStatement} and the reported use drops to 30%. Under 10% scores best.`,
        action: { label: `Pay ${rs(pay)}`, kind: 'pay', accountId: c.id, amount: pay }, impact: st.utilization > 0.5 ? 12 : 6,
      });
    }
  }
  const utilisation = limit ? owed / limit : 0;
  if (cards.length && utilisation <= 0.3) {
    advice.push({ id: 'util-ok', tone: 'good', area: 'Utilisation', title: `Cards are ${pct(utilisation)} used overall`, detail: utilisation <= 0.1 ? 'Excellent. Keep total card use under 10% of your limits.' : 'Good. Below 30% is healthy; below 10% is ideal. Paying part of the bill before the statement date gets you there.', impact: 0 });
  } else if (utilisation > 0.3) {
    advice.push({ id: 'util-all', tone: 'act', area: 'Utilisation', title: `Overall card use is ${pct(utilisation)}`, detail: `You owe ${rs(owed)} on ${rs(limit)} of limits. Keep it under 30%: spread spending, pay mid-cycle, or ask your bank for a higher limit (without using it).`, impact: utilisation > 0.75 ? 20 : utilisation > 0.5 ? 12 : 6 });
  }

  // ---- Payment history (the biggest factor) ----
  let judged = 0, onTime = 0;
  for (const c of cards) {
    const h = cardHistory(c, txns, today);
    judged += h.length;
    onTime += h.filter((x) => x.onTime).length;
    const late = h.filter((x) => !x.onTime);
    const partial = h.filter((x) => x.onTime && !x.fullyPaid);
    if (late.length) advice.push({ id: `late-${c.id}`, tone: 'act', area: 'Payments', title: `${c.name}: ${late.length} bill${late.length > 1 ? 's' : ''} not paid by the due date`, detail: 'A payment 30+ days late stays on your report for years. Pay at least the minimum before the due date every month; set up auto-debit of the minimum from your bank as a safety net.', action: { label: 'Turn on reminder', kind: 'reminder', accountId: c.id }, impact: 15 * late.length });
    if (partial.length) advice.push({ id: `partial-${c.id}`, tone: 'watch', area: 'Payments', title: `${c.name}: paid only part of ${partial.length} bill${partial.length > 1 ? 's' : ''}`, detail: 'Paying less than the full statement keeps you on time, but interest of about 3.5% a month (over 40% a year) starts on everything, including new purchases. Clear the full statement when you can.', impact: 4 });
    const st = statement(c, txns, today);
    if (st.billed > 0) {
      const days = Math.round((Date.parse(st.due) - Date.parse(today)) / 864e5);
      if (days >= 0 && days <= 7) advice.push({ id: `due-${c.id}`, tone: days <= 2 ? 'act' : 'watch', area: 'Payments', title: `${c.name}: ${rs(st.billed)} due ${days === 0 ? 'today' : `in ${days} day${days > 1 ? 's' : ''}`}`, detail: `Minimum ${rs(st.minDue)}. Paying the full ${rs(st.billed)} avoids all interest.`, action: { label: 'Pay now', kind: 'pay', accountId: c.id, amount: st.billed }, impact: 0 });
    }
    if (!c.reminder?.on) advice.push({ id: `rem-${c.id}`, tone: 'watch', area: 'Habits', title: `No reminder for ${c.name}`, detail: `Turn on a monthly reminder a few days before the ${c.dueDay ?? 20}th and add it to your iPhone Calendar so a due date never slips.`, action: { label: 'Set reminder', kind: 'reminder', accountId: c.id }, impact: 2 });
  }
  const onTimeRate = judged ? onTime / judged : 1;
  if (judged && onTime === judged) advice.push({ id: 'ontime', tone: 'good', area: 'Payments', title: `Every card bill paid on time (${judged} of ${judged})`, detail: 'Payment history is the biggest part of your score. Keep this streak.', impact: 0 });

  // ---- Cash cushion ----
  // Monthly spend is measured only over the days that have entries, so a new ledger is not
  // divided by zero (that showed millions of "months") or by 90 days it does not have yet.
  // Your own cash only: borrowed money sitting in the bank is not a cushion.
  const cashAccts = live.filter((a) => ['bank', 'cash', 'wallet'].includes(a.kind));
  const liquid = Math.max(0, cashAccts.reduce((sum, a) => sum + Math.max(0, balance(a, txns)), 0) - debtAdjust(cashAccts, txns).borrowed);
  const firstEntry = txns.filter((t) => t.status === 'confirmed').reduce((m, t) => (t.date < m ? t.date : m), today);
  const days = Math.min(90, Math.round((Date.parse(today) - Date.parse(firstEntry)) / 864e5));
  const spent = days > 0 ? spendingIn(txns, addDays(today, -days), today) : 0;
  const monthlySpend = days >= 14 && spent >= 100_00 ? Math.round((spent / days) * 30) : null;
  const emergencyMonths = monthlySpend ? liquid / monthlySpend : null;
  if (emergencyMonths === null) {
    advice.push({ id: 'cushion-wait', tone: 'good', area: 'Cash', title: `${rs(liquid)} in bank and cash`, detail: 'After about two weeks of entries this shows how many months of spending that covers. A safe cushion is 3 to 6 months.', impact: 0 });
  } else if (emergencyMonths < 3) {
    advice.push({ id: 'cushion', tone: emergencyMonths < 1 ? 'act' : 'watch', area: 'Cash', title: `Your cash covers ${fmtMonths(emergencyMonths)} of spending`, detail: `You have ${rs(liquid)} in bank and cash and spend about ${rs(monthlySpend!)} a month. Build it up to ${rs(monthlySpend! * 3)}–${rs(monthlySpend! * 6)} (3 to 6 months) so a surprise never lands on a credit card.`, impact: emergencyMonths < 1 ? 8 : 4 });
  } else {
    advice.push({ id: 'cushion-ok', tone: 'good', area: 'Cash', title: `Your cash covers ${fmtMonths(emergencyMonths)} of spending`, detail: `${rs(liquid)} in bank and cash against about ${rs(monthlySpend!)} of spending a month. ${emergencyMonths > 6 ? 'Money beyond 6 months can work harder in investments.' : 'A solid emergency fund. Keep it there.'}`, impact: 0 });
  }

  // ---- Debt load ----
  const pay = nextPayday(rules, today, settings.holidayCalendar);
  const income = pay.amount || 0;
  const loans = new Set(live.filter((a) => a.kind === 'loan').map((a) => a.id));
  const emi = rules.filter((r) => !r.paused && (r.category === 'emi' || (r.toAccountId && loans.has(r.toAccountId)))).reduce((s, r) => s + r.amount, 0);
  const emiShare = income ? emi / income : 0;
  if (emi && income) advice.push({ id: 'emi', tone: emiShare > 0.4 ? 'act' : emiShare > 0.3 ? 'watch' : 'good', area: 'Debt', title: `EMIs take ${pct(emiShare)} of your salary`, detail: emiShare > 0.3 ? 'Lenders get cautious above 30–40%. Prepay the costliest loan first and avoid new EMIs (including no-cost EMI offers) for now.' : 'Comfortable. Keep EMIs under 30% of take-home pay before taking new loans.', impact: emiShare > 0.4 ? 8 : emiShare > 0.3 ? 4 : 0 });

  // ---- Borrowing and lending ----
  for (const r of debtReminders(debts, today)) {
    const borrowed = r.debt.direction === 'borrowed';
    if (borrowed) advice.push({
      id: `debt-${r.debt.id}`, tone: r.days < 0 || r.days <= 2 ? 'act' : 'watch', area: 'Debt',
      title: `${r.label}: ${rs(r.amount)} ${whenText(r.date, today)}`,
      detail: r.debt.source === 'app'
        ? `Apps like ${r.debt.who} report to credit bureaus. A missed EMI adds late fees and can show on your CIBIL report for years. Pay before the date, or set up auto-pay.`
        : `Paying friends and family back on time keeps the trust. If you can't make it, tell ${r.debt.who} before the date and agree a new one.`,
      action: { label: 'Open Borrow', kind: 'tab', tab: 'borrow' }, impact: r.days < 0 ? (r.debt.source === 'app' ? 12 : 4) : 0,
    });
    else advice.push({ id: `lent-${r.debt.id}`, tone: 'watch', area: 'Cash', title: `${r.debt.who} owes you ${rs(r.amount)} (${whenText(r.date, today)})`, detail: 'Send a friendly reminder from Borrow. Money you lend is not in your account, so it is left out of Safe to spend until it comes back.', action: { label: 'Open Borrow', kind: 'tab', tab: 'borrow' }, impact: 0 });
  }
  const appLoans = debts.filter((d) => isOpen(d) && d.direction === 'borrowed' && d.source === 'app');
  const appInterest = appLoans.reduce((n, d) => n + interestOf(d), 0);
  if (appLoans.length) advice.push({
    id: 'app-loans', tone: appLoans.length > 1 ? 'watch' : 'good', area: 'Debt',
    title: `${rs(appLoans.reduce((n, d) => n + outstanding(d), 0))} owed to ${appLoans.map((d) => d.who).join(', ')}`,
    detail: `${appInterest ? `These cost you ${rs(appInterest)} in interest and fees. ` : ''}Pay-later and app loans are easy to stack. Clear the costliest one first and avoid taking a new one until these are done.`,
    action: { label: 'Open Borrow', kind: 'tab', tab: 'borrow' }, impact: appLoans.length > 1 ? 4 : 0,
  });
  const owe = totals(debts).owe;
  if (owe && income && owe > income) advice.push({ id: 'owe-big', tone: 'act', area: 'Debt', title: `You owe ${rs(owe)}, more than a month's salary`, detail: 'Make a payback plan by date in Borrow, starting with whoever charges interest. Keep new spending to Safe to spend until it is down.', action: { label: 'Open Borrow', kind: 'tab', tab: 'borrow' }, impact: 6 });

  // ---- Savings rate ----
  const in30 = txns.filter((t) => t.status === 'confirmed' && t.kind === 'income' && t.date > addDays(today, -30)).reduce((sum, t) => sum + t.amount, 0);
  const out30 = spendingIn(txns, addDays(today, -30), today);
  const savingsRate = in30 ? (in30 - out30) / in30 : 0;
  if (in30) {
    const kept = in30 - out30;
    if (kept >= 0) advice.push({ id: 'save', tone: savingsRate >= 0.2 ? 'good' : 'watch', area: 'Habits', title: `You saved ${rs(kept)} in the last 30 days`, detail: `That is ${pct(savingsRate)} of the ${rs(in30)} that came in; you spent ${rs(out30)}. ${savingsRate >= 0.2 ? 'Above the 20% guide. Move savings out on payday so it stays saved.' : `The guide is 20%, about ${rs(Math.round(in30 * 0.2))}. A "Move to savings" rule on payday makes it happen first.`}`, impact: savingsRate < 0.1 ? 4 : 0 });
    else advice.push({ id: 'save', tone: 'act', area: 'Habits', title: `You spent ${rs(-kept)} more than came in`, detail: `In the last 30 days ${rs(in30)} came in and ${rs(out30)} went out. Look at Insights for the biggest categories and trim one this month.`, impact: 6 });
  } else {
    advice.push({ id: 'save-wait', tone: 'good', area: 'Habits', title: 'Savings show after your next salary', detail: 'Once a salary or other income is recorded, this shows how much of it you kept. The guide is to keep 20%.', impact: 0 });
  }

  // ---- Always-true habits worth knowing ----
  advice.push({ id: 'tips', tone: 'good', area: 'Habits', title: 'Quiet habits that protect your score', detail: 'Keep your oldest card open (age of credit counts). Space out new card or loan applications by 6 months; each one is a hard enquiry. Check your free CIBIL report once a year and dispute errors.', impact: 0 });

  const score = Math.max(0, Math.min(100, 100 - advice.reduce((s, a) => s + a.impact, 0)));
  const grade = score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Fair' : 'Needs work';
  const order: Record<Tone, number> = { act: 0, watch: 1, good: 2 };
  advice.sort((a, b) => order[a.tone] - order[b.tone] || b.impact - a.impact);
  return { score, grade, utilisation, limit, owed, onTimeRate, judged, emergencyMonths, liquid, monthlySpend, emiShare, savingsRate, advice };
}

/** Cards whose reminder window is open today (billed amount still unpaid). */
export function dueReminders(accounts: Account[], txns: Txn[], today = todayIST()) {
  return accounts
    .filter((a) => a.kind === 'credit' && !a.archived && a.reminder?.on)
    .map((a) => ({ a, st: statement(a, txns, today) }))
    .filter(({ a, st }) => st.billed > 0 && st.due >= today && st.due <= addDays(today, a.reminder!.daysBefore))
    .map(({ a, st }) => ({ account: a, due: st.due, billed: st.billed, minDue: st.minDue }));
}

/** A repeating monthly calendar event with an alert, for iPhone / Google Calendar. */
export function cardReminderIcs(a: Account, today = todayIST()): string {
  const st = statement(a, [], today);
  const d = st.due.replace(/-/g, '');
  const before = a.reminder?.daysBefore ?? 3;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Expense Tracker//Card reminders//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:card-${a.id}@expense-tracker`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d}`,
    `RRULE:FREQ=MONTHLY;BYMONTHDAY=${a.dueDay ?? 20}`,
    `SUMMARY:Pay ${a.name} bill`,
    `DESCRIPTION:Credit card due today. Pay the full statement to avoid interest. Open Expense Tracker to see the amount.`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${a.name} bill due in ${before} days`, `TRIGGER:-P${before}DT0H`, 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${a.name} bill due today`, 'TRIGGER:PT9H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}

export function downloadIcs(a: Account) {
  const blob = new Blob([cardReminderIcs(a)], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${a.name.replace(/[^\w]+/g, '-')}-reminder.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const isCard = (a: Account) => a.kind === 'credit';
export const bankMethods = (a: Account): string[] => [
  ...(a.debit?.on ? [`${a.debit.network ? a.debit.network + ' ' : ''}Debit${a.debit.last4 ? ' ••' + a.debit.last4 : ''}`] : []),
  ...(a.upi?.on ? [...a.upi.apps, ...(a.upi.id ? [a.upi.id] : [])] : []),
];
export { isLiability };
