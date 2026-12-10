import type { Account, Draft, MerchantRule, Txn, TxnKind } from './types';
import { addDays, MONTH_LOOKUP, parse as pd, iso, todayIST } from './dates';
import { parseRupees } from './money';

/** Known merchants -> category. Saved user rules win over these. */
const MERCHANTS: [RegExp, string, string][] = [
  [/swiggy/, 'Swiggy', 'food'], [/zomato/, 'Zomato', 'food'], [/domino|pizza/, "Domino's", 'food'],
  [/starbucks|chai|coffee|cafe|tea/, 'Café', 'food'], [/lunch|dinner|breakfast|biryani|food|meal/, 'Food', 'food'],
  [/blinkit|zepto|instamart|bigbasket|dmart|grocer|kirana|vegetables|milk/, 'Groceries', 'groceries'],
  [/uber|ola|rapido|auto|cab/, 'Cab', 'transport'], [/metro|bus|train|irctc/, 'Metro', 'transport'],
  [/bpcl|bharat petroleum|hpcl|hp petrol|indian oil|iocl|shell|petrol|diesel|fuel/, 'Fuel', 'fuel'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|shopping|shoes|clothes/, 'Shopping', 'shopping'],
  [/netflix|hotstar|prime video|spotify|youtube premium|subscription/, 'Subscription', 'subscriptions'],
  [/jio|airtel|vi |vodafone|electricity|tsspdcl|bescom|water bill|gas bill|broadband|recharge/, 'Bill', 'bills'],
  [/apollo|medplus|pharmacy|hospital|doctor|clinic|medicine/, 'Health', 'health'],
  [/pvr|inox|movie|bookmyshow|concert/, 'Movies', 'entertainment'],
  [/rent/, 'Rent', 'rent'], [/insurance|lic|policy/, 'Insurance', 'insurance'],
  [/emi|loan/, 'EMI', 'emi'], [/sip|mutual fund|groww|zerodha|stocks/, 'Investment', 'investment'],
  [/flight|hotel|indigo|makemytrip|goibibo|travel|trip/, 'Travel', 'travel'],
  [/course|udemy|school|college|fees|tuition/, 'Education', 'education'],
  [/gift/, 'Gift', 'gift'], [/salary|payroll/, 'Salary', 'salary'],
];

const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function guessMerchant(text: string, rules: MerchantRule[]): { merchant?: string; category?: string; accountId?: string } {
  const t = text.toLowerCase();
  for (const r of rules) if (t.includes(r.pattern)) return { merchant: r.merchant, category: r.category, accountId: r.accountId };
  for (const [re, name, cat] of MERCHANTS) {
    const m = t.match(re);
    if (m) {
      const word = m[0].trim();
      const generic = ['food', 'meal', 'shopping', 'fuel', 'bill', 'rent', 'gift', 'travel'].includes(word);
      return { merchant: generic ? name : cap(word), category: cat };
    }
  }
  return {};
}

/** Match an account from free text: name words, institution, last 4 digits, "card"/"cash" hints. */
export function guessAccount(text: string, accounts: Account[]): { id?: string; ambiguous?: string[] } {
  const t = ` ${text.toLowerCase()} `;
  const last4 = t.match(/(?:x{2,}|\*{2,}|ending|card|a\/c|ac)\s*(?:no\.?\s*)?(\d{4})\b/i)?.[1];
  if (last4) {
    const hit = accounts.find((a) => a.last4 === last4 || a.paymentMethods?.some((p) => p.includes(last4)));
    if (hit) return { id: hit.id };
  }
  if (/\bcash\b/.test(t)) {
    const c = accounts.find((a) => a.kind === 'cash');
    if (c) return { id: c.id };
  }
  const wantsCard = /\b(card|credit|cc)\b/.test(t) && !/debit/.test(t);
  const scored = accounts
    .filter((a) => !a.archived)
    .map((a) => {
      const words = [a.name, a.institution ?? '', ...(a.paymentMethods ?? [])].join(' ').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['bank', 'card', 'debit', 'salary', 'savings'].includes(w));
      let s = words.reduce((n, w) => n + (t.includes(` ${w} `) || t.includes(` ${w}`) ? 2 : 0), 0);
      if (wantsCard && a.kind === 'credit') s += 1;
      if (wantsCard && a.kind !== 'credit') s -= 1;
      return { a, s };
    })
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s);
  if (scored.length && (scored.length === 1 || scored[0].s > scored[1].s)) return { id: scored[0].a.id };
  if (/\b(gpay|google pay|phonepe|paytm|upi|bhim)\b/.test(t)) {
    const users = accounts.filter((a) => a.paymentMethods?.some((p) => /gpay|phonepe|paytm|upi/i.test(p)) || a.kind === 'credit');
    const named = accounts.filter((a) => a.paymentMethods?.some((p) => t.includes(p.toLowerCase())));
    if (named.length === 1) return { id: named[0].id, ambiguous: users.map((a) => a.id) };
    return { ambiguous: users.map((a) => a.id) };
  }
  if (scored.length > 1) return { ambiguous: scored.map((x) => x.a.id) };
  return {};
}

/** English, Telugu-English and Hindi-English day words. */
export function guessDate(text: string, today = todayIST()): string | undefined {
  const t = text.toLowerCase();
  if (/\b(today|ivala|ee ?roju|aaj)\b/.test(t)) return today;
  if (/\b(yesterday|ninna|nenna|kal)\b/.test(t)) return addDays(today, -1);
  if (/\b(day before yesterday|monna|parso)\b/.test(t)) return addDays(today, -2);
  const ago = t.match(/(\d+)\s*days?\s*(ago|back|kritham)/);
  if (ago) return addDays(today, -Number(ago[1]));
  const dmy = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmy) {
    const y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return iso(new Date(Date.UTC(y, Number(dmy[2]) - 1, Number(dmy[1]))));
  }
  const dm = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/) ?? t.match(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (dm) {
    const [a, b] = /^\d/.test(dm[1]) ? [dm[1], dm[2]] : [dm[2], dm[1]];
    const m = MONTH_LOOKUP[b];
    if (m !== undefined) {
      const y = pd(today).getUTCFullYear();
      let d = iso(new Date(Date.UTC(y, m, Number(a))));
      if (d > today) d = iso(new Date(Date.UTC(y - 1, m, Number(a))));
      return d;
    }
  }
  return undefined;
}

export function guessAmount(text: string): number | undefined {
  const t = text.replace(/(\d),(\d)/g, '$1$2');
  const tagged = t.match(/(?:rs\.?|inr|₹)\s*(\d+(?:\.\d{1,2})?)/i) ?? t.match(/(\d+(?:\.\d{1,2})?)\s*(?:rs|rupees|\/-)/i);
  if (tagged) return parseRupees(tagged[1]);
  const words = t.split(/\s+/).filter((w) => !/^\d{4}$/.test(w) || Number(w) < 1900);
  for (const w of words) {
    const v = parseRupees(w.replace(/[^\d.kKlL]/g, ''));
    if (v && !/[-/]/.test(w)) return v;
  }
  return undefined;
}

export function guessKind(text: string): TxnKind {
  const t = text.toLowerCase();
  if (/refund|reversal|reversed|cashback/.test(t)) return 'refund';
  if (/credited|received|salary|got paid|income/.test(t) && !/debited|spent/.test(t)) return 'income';
  if (/transfer(red)? to my|moved to|withdraw|atm|paid .*card bill|card payment/.test(t)) return 'transfer';
  return 'expense';
}

const isSms = (t: string) => /(debited|credited|spent|a\/c|txn|upi ref|avl bal|available balance)/i.test(t);

/** Turn free text, an SMS or an email alert into a draft. Rules apply before any AI call. */
export function parseLocal(raw: string, accounts: Account[], rules: MerchantRule[], today = todayIST()): Draft {
  const text = raw.trim();
  const sms = isSms(text);
  const amount = guessAmount(text);
  const kind = guessKind(text);
  const m = guessMerchant(sms ? (text.match(/(?:at|to|towards|info:?)\s+([A-Za-z0-9 &.'*-]{3,40}?)(?:\s+on|\.|,|\s+ref|\s+upi|$)/i)?.[1] ?? text) : text, rules);
  let merchant = m.merchant;
  if (sms && !merchant) merchant = cap((text.match(/(?:at|to)\s+([A-Za-z][A-Za-z0-9 &.'-]{2,30})/i)?.[1] ?? '').toLowerCase()) || undefined;
  if (!sms && !merchant) {
    const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['ninna', 'monna', 'today', 'yesterday', 'card', 'cash', 'paid', 'spent', 'for', 'with', 'the', 'via', 'from', 'upi', 'gpay'].includes(w));
    const acctWords = accounts.flatMap((a) => [a.name, a.institution ?? ''].join(' ').toLowerCase().split(/\s+/));
    const w = words.find((x) => !acctWords.includes(x));
    if (w) merchant = cap(w);
  }
  const acct = m.accountId ? { id: m.accountId } : guessAccount(text, accounts);
  const date = guessDate(text, today) ?? today;
  const uncertain: string[] = [];
  if (!amount) uncertain.push('amount');
  if (!acct.id) uncertain.push('account');
  if (!m.category) uncertain.push('category');
  if (!guessDate(text, today)) uncertain.push('date');
  const question = !acct.id && acct.ambiguous?.length ? 'Which account paid for this?' : undefined;
  return {
    id: crypto.randomUUID(), source: sms ? 'sms' : 'text', raw: text, createdAt: Date.now(), kind,
    amount, accountId: acct.id, category: m.category ?? (kind === 'income' ? 'salary' : 'other'),
    merchant: merchant ?? (kind === 'income' ? 'Income' : 'Expense'), date, uncertain, question,
  };
}

/** Parse CSV rows (date, description, amount[, type]) from a bank statement export. */
export function parseCsv(csv: string, accountId: string | undefined, accounts: Account[], rules: MerchantRule[]): Draft[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const split = (l: string) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const di = col('date'), de = col('desc', 'narration', 'particular', 'details', 'merchant'), am = col('amount'), dr = col('debit', 'withdrawal'), cr = col('credit', 'deposit'), ty = col('type');
  return lines.slice(1).map((l) => {
    const c = split(l);
    const desc = c[de] ?? '';
    let amount = am >= 0 ? parseRupees(String(c[am]).replace('-', '')) : undefined;
    let kind: TxnKind = 'expense';
    if (dr >= 0 && c[dr]) amount = parseRupees(c[dr]);
    else if (cr >= 0 && c[cr]) { amount = parseRupees(c[cr]); kind = 'income'; }
    if (am >= 0 && String(c[am]).trim().startsWith('-') === false && ty >= 0 && /cr|credit|income/i.test(c[ty])) kind = 'income';
    const m = guessMerchant(desc, rules);
    const date = guessDate(c[di] ?? '') ?? todayIST();
    return {
      id: crypto.randomUUID(), source: 'csv' as const, raw: l, createdAt: Date.now(), kind, amount,
      accountId: accountId ?? guessAccount(desc, accounts).id, category: m.category ?? (kind === 'income' ? 'salary' : 'other'),
      merchant: m.merchant ?? cap(desc.toLowerCase().slice(0, 28)), date, uncertain: m.category ? [] : ['category'],
    };
  });
}

export function draftToTxn(d: Draft): Txn {
  return {
    id: crypto.randomUUID(), kind: d.kind, amount: d.amount ?? 0, accountId: d.accountId!, category: d.category ?? 'other',
    merchant: d.merchant ?? 'Expense', date: d.date ?? todayIST(), status: 'confirmed',
    source: d.source === 'text' ? 'ai' : d.source === 'csv' ? 'import' : d.source === 'receipt' ? 'receipt' : 'sms',
    refs: [d.raw.slice(0, 200)], createdAt: Date.now(),
  };
}
