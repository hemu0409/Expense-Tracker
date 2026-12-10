// All money is integer paise. ₹1,254.50 is stored as 125450.
export type Paise = number;

export type AccountKind = 'bank' | 'cash' | 'wallet' | 'credit' | 'loan' | 'investment';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  institution?: string;
  last4?: string;
  /** Opening balance. For credit and loan: amount owed at opening. */
  opening: Paise;
  openingDate: string; // YYYY-MM-DD
  creditLimit?: Paise;
  statementDay?: number; // 1-28, credit cards
  dueDay?: number; // 1-28, credit cards
  /** Debit cards and UPI handles that draw from this bank account (derived from debit/upi on save). */
  paymentMethods?: string[];
  /** Bank accounts: the debit card linked to it. */
  debit?: { on: boolean; last4?: string; network?: string };
  /** Bank accounts: UPI apps and UPI ID linked to it. */
  upi?: { on: boolean; apps: string[]; id?: string };
  /** Credit cards: monthly due-date reminder. */
  reminder?: { on: boolean; daysBefore: number };
  includeInNetWorth: boolean;
  includeInAllowance: boolean;
  lastReconciled?: string;
  archived?: boolean;
  art: CardArt;
}

export type CardArt = 'theme' | 'graphite' | 'pearl' | 'emerald' | 'sunset' | 'violet' | 'gold';

/** debtIn / debtOut: money moving because of borrowing or lending (see lib/debts.ts). Never income or spending. */
export type TxnKind = 'expense' | 'income' | 'transfer' | 'refund' | 'debtIn' | 'debtOut';
export type TxnStatus = 'confirmed' | 'expected';
export type TxnSource = 'manual' | 'ai' | 'rule' | 'import' | 'sms' | 'receipt';

export interface Txn {
  id: string;
  kind: TxnKind;
  amount: Paise; // always positive
  accountId: string; // funding account (from account for transfers)
  toAccountId?: string; // transfers
  category: string;
  merchant: string;
  note?: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  time?: string; // HH:mm
  status: TxnStatus;
  source: TxnSource;
  ruleId?: string;
  refundOf?: string;
  /** For EMIs: portion of the amount that is interest (an expense). The rest reduces the loan. */
  interest?: Paise;
  refs?: string[]; // linked alert / statement references
  /** Entries written by a borrow/lend record. Edited from the Borrow screen only. */
  debt?: { id: string; role: 'principal' | 'payment'; dir: 'borrowed' | 'lent'; closed?: boolean };
  createdAt: number;
}

export type Cadence =
  | { type: 'monthly'; day: number } // 1-31, clamps to month end
  | { type: 'lastWorkingDay' }
  | { type: 'weekly'; weekday: number }
  | { type: 'yearly'; month: number; day: number };

export interface Rule {
  id: string;
  name: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: Paise;
  accountId: string;
  toAccountId?: string;
  category: string;
  merchant: string;
  cadence: Cadence;
  startDate: string;
  endDate?: string;
  autoConfirm: boolean;
  remindDaysBefore: number;
  paused?: boolean;
  /** Dates already turned into entries (catch-up runs once per date). */
  done: string[];
  /** One-month overrides: YYYY-MM -> YYYY-MM-DD */
  overrides?: Record<string, string>;
}

export interface Budget {
  id: string;
  category: string;
  limit: Paise;
}

export interface Shortcut {
  id: string;
  label: string;
  category: string;
  accountId: string;
  amount?: Paise;
}

export type DraftSource = 'text' | 'sms' | 'receipt' | 'csv' | 'integration';

export interface Draft {
  id: string;
  source: DraftSource;
  raw: string;
  createdAt: number;
  kind: TxnKind;
  amount?: Paise;
  accountId?: string;
  category?: string;
  merchant?: string;
  date?: string;
  uncertain: string[]; // field names the parser was unsure about
  matchId?: string; // suggested existing txn
  question?: string; // e.g. "GPay: which account paid?"
}

export interface MerchantRule {
  pattern: string; // lowercase alias
  merchant: string;
  category: string;
  accountId?: string;
}

export type Appearance = 'dark' | 'light' | 'system';

export interface ThemeGradient {
  id: string;
  name: string;
  stops: [string, string, string];
  angle: number;
}

export interface Settings {
  appearance: Appearance;
  gradient: ThemeGradient;
  motion: 'full' | 'reduced';
  holidayCalendar: 'weekends' | 'india' | 'switzerland';
  bufferPaise: Paise;
  cardReserve: 'all' | 'billed';
  geminiKey: string;
  geminiModel: string;
  aiText: boolean;
  aiReceipts: boolean;
  aiDailyCap: number;
  aiUsedToday: { date: string; count: number };
  dashboardCards: string[];
  haptics: boolean;
  userName: string;
  /** First-run setup finished or skipped. */
  setupDone?: boolean;
}

export const CATEGORIES: { id: string; label: string; icon: string; hue: number }[] = [
  { id: 'food', label: 'Food', icon: 'UtensilsCrossed', hue: 25 },
  { id: 'groceries', label: 'Groceries', icon: 'ShoppingCart', hue: 140 },
  { id: 'transport', label: 'Transport', icon: 'TrainFront', hue: 265 },
  { id: 'fuel', label: 'Fuel', icon: 'Fuel', hue: 45 },
  { id: 'shopping', label: 'Shopping', icon: 'ShoppingBag', hue: 320 },
  { id: 'bills', label: 'Bills', icon: 'Zap', hue: 55 },
  { id: 'rent', label: 'Rent', icon: 'House', hue: 200 },
  { id: 'health', label: 'Health', icon: 'HeartPulse', hue: 350 },
  { id: 'entertainment', label: 'Entertainment', icon: 'Film', hue: 290 },
  { id: 'subscriptions', label: 'Subscriptions', icon: 'Tv', hue: 230 },
  { id: 'insurance', label: 'Insurance', icon: 'Shield', hue: 180 },
  { id: 'emi', label: 'EMI', icon: 'Landmark', hue: 10 },
  { id: 'investment', label: 'Investment', icon: 'TrendingUp', hue: 160 },
  { id: 'travel', label: 'Travel', icon: 'Plane', hue: 210 },
  { id: 'education', label: 'Education', icon: 'GraduationCap', hue: 100 },
  { id: 'gift', label: 'Gift', icon: 'Gift', hue: 0 },
  { id: 'salary', label: 'Salary', icon: 'Briefcase', hue: 150 },
  { id: 'transfer', label: 'Transfer', icon: 'ArrowLeftRight', hue: 220 },
  { id: 'debt', label: 'Borrow & lend', icon: 'HandCoins', hue: 30 },
  { id: 'other', label: 'Other', icon: 'Coins', hue: 240 },
];

export const categoryOf = (id: string) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
