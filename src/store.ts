import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Account, Budget, Draft, MerchantRule, Rule, Settings, Shortcut, Txn } from './lib/types';
import { GRADIENTS } from './lib/themes';
import { catchUp } from './lib/ledger';
import { todayIST } from './lib/dates';
import { sampleData } from './lib/seed';
import { rupees } from './lib/money';
import type { Trip, TripExpense, TripSettlement } from './lib/trips';
import { debtTxns, type Debt, type DebtPayment } from './lib/debts';

export type Tab = 'today' | 'accounts' | 'bills' | 'trips' | 'borrow' | 'insights' | 'advisor' | 'settings';

interface Undo { label: string; txns: Txn[]; rules: Rule[]; drafts: Draft[]; accounts: Account[]; trips: Trip[]; debts: Debt[] }

export interface State {
  user: { name: string; email?: string; photo?: string; mode: 'google' | 'demo' } | null;
  accounts: Account[];
  txns: Txn[];
  rules: Rule[];
  budgets: Budget[];
  shortcuts: Shortcut[];
  merchantRules: MerchantRule[];
  drafts: Draft[];
  trips: Trip[];
  debts: Debt[];
  settings: Settings;
  tab: Tab;
  /** A borrow/lend record to open when the Borrow tab shows next (not saved). */
  focusDebt: string | null;
  undo: Undo | null;
  toast: { id: number; text: string; undo?: boolean } | null;

  signIn: (u: State['user']) => void;
  signOut: () => void;
  setTab: (t: Tab) => void;
  openDebt: (id: string | null) => void;
  addTxn: (t: Txn | Txn[], label?: string) => void;
  updateTxn: (id: string, patch: Partial<Txn>) => void;
  deleteTxn: (id: string) => void;
  confirmTxn: (id: string) => void;
  upsertAccount: (a: Account) => void;
  upsertRule: (r: Rule) => void;
  deleteRule: (id: string) => void;
  setBudget: (b: Budget) => void;
  deleteBudget: (id: string) => void;
  setShortcuts: (s: Shortcut[]) => void;
  addMerchantRule: (r: MerchantRule) => void;
  removeMerchantRule: (pattern: string) => void;
  addDrafts: (d: Draft[]) => void;
  updateDraft: (id: string, patch: Partial<Draft>) => void;
  removeDraft: (id: string) => void;
  setSettings: (patch: Partial<Settings>) => void;
  saveTrip: (t: Trip) => void;
  deleteTrip: (id: string) => void;
  saveTripExpense: (tripId: string, e: TripExpense) => void;
  deleteTripExpense: (tripId: string, id: string) => void;
  addSettlement: (tripId: string, x: TripSettlement) => void;
  deleteSettlement: (tripId: string, id: string) => void;
  endTrip: (id: string) => void;
  reopenTrip: (id: string) => void;
  saveDebt: (d: Debt, label?: string) => void;
  deleteDebt: (id: string) => void;
  addDebtPayment: (debtId: string, p: DebtPayment) => void;
  deleteDebtPayment: (debtId: string, paymentId: string) => void;
  countAi: () => void;
  runCatchUp: () => number;
  loadSample: () => void;
  clearAll: () => void;
  showToast: (text: string, undo?: boolean) => void;
  doUndo: () => void;
}

const defaultSettings: Settings = {
  appearance: 'dark',
  gradient: GRADIENTS[0],
  motion: 'full',
  holidayCalendar: 'india',
  bufferPaise: rupees(2000),
  cardReserve: 'all',
  geminiKey: '', // no longer used: AI runs through Firebase AI Logic
  geminiModel: 'gemini-3.5-flash',
  aiText: true,
  aiReceipts: true,
  aiDailyCap: 60,
  aiUsedToday: { date: '', count: 0 },
  dashboardCards: ['runway', 'shortcuts', 'wallet', 'budgets', 'activity'],
  haptics: true,
  userName: '',
};

const snapshot = (s: State, label: string): Undo => ({ label, txns: s.txns, rules: s.rules, drafts: s.drafts, accounts: s.accounts, trips: s.trips, debts: s.debts });
/** Store a debt and rewrite the ledger entries it stands for, so balances always match it. */
const withDebt = (s: State, d: Debt) => ({
  debts: s.debts.some((x) => x.id === d.id) ? s.debts.map((x) => (x.id === d.id ? d : x)) : [d, ...s.debts],
  txns: [...s.txns.filter((t) => t.debt?.id !== d.id), ...debtTxns(d)],
});
const mapTrip = (s: State, id: string, f: (t: Trip) => Trip) => s.trips.map((t) => (t.id === id ? f(t) : t));

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      user: null,
      accounts: [], txns: [], rules: [], budgets: [], shortcuts: [], merchantRules: [], drafts: [], trips: [], debts: [],
      settings: defaultSettings,
      tab: 'today',
      focusDebt: null,
      undo: null,
      toast: null,

      signIn: (user) => {
        set({ user });
        // Sample data is only for development; real sign-ins start empty.
        if (user?.mode === 'demo' && import.meta.env.DEV && !get().accounts.length) get().loadSample();
        if (user && !get().settings.userName) get().setSettings({ userName: user.name.split(' ')[0] });
        get().runCatchUp();
      },
      signOut: () => set({ user: null, tab: 'today' }),
      setTab: (tab) => set({ tab }),
      openDebt: (id) => set(id ? { tab: 'borrow', focusDebt: id } : { focusDebt: null }),

      addTxn: (t, label = 'Saved') => {
        const list = Array.isArray(t) ? t : [t];
        set((s) => ({ undo: snapshot(s, label), txns: [...s.txns, ...list] }));
        get().showToast(label, true);
      },
      updateTxn: (id, patch) => set((s) => ({ undo: snapshot(s, 'Edited'), txns: s.txns.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      deleteTxn: (id) => {
        set((s) => ({ undo: snapshot(s, 'Deleted'), txns: s.txns.filter((t) => t.id !== id) }));
        get().showToast('Deleted', true);
      },
      confirmTxn: (id) => {
        set((s) => ({ undo: snapshot(s, 'Confirmed'), txns: s.txns.map((t) => (t.id === id ? { ...t, status: 'confirmed' } : t)) }));
        get().showToast('Confirmed', true);
      },
      upsertAccount: (a) => set((s) => ({ undo: snapshot(s, 'Account saved'), accounts: s.accounts.some((x) => x.id === a.id) ? s.accounts.map((x) => (x.id === a.id ? a : x)) : [...s.accounts, a] })),
      upsertRule: (r) => {
        set((s) => ({ rules: s.rules.some((x) => x.id === r.id) ? s.rules.map((x) => (x.id === r.id ? r : x)) : [...s.rules, r] }));
        get().runCatchUp();
      },
      deleteRule: (id) => set((s) => ({ undo: snapshot(s, 'Rule removed'), rules: s.rules.filter((r) => r.id !== id) })),
      setBudget: (b) => set((s) => ({ budgets: s.budgets.some((x) => x.id === b.id) ? s.budgets.map((x) => (x.id === b.id ? b : x)) : [...s.budgets, b] })),
      deleteBudget: (id) => set((s) => ({ budgets: s.budgets.filter((b) => b.id !== id) })),
      setShortcuts: (shortcuts) => set({ shortcuts }),
      addMerchantRule: (r) => set((s) => ({ merchantRules: [r, ...s.merchantRules.filter((x) => x.pattern !== r.pattern)] })),
      removeMerchantRule: (p) => set((s) => ({ merchantRules: s.merchantRules.filter((x) => x.pattern !== p) })),
      addDrafts: (d) => set((s) => ({ drafts: [...d, ...s.drafts] })),
      updateDraft: (id, patch) => set((s) => ({ drafts: s.drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),
      removeDraft: (id) => set((s) => ({ undo: snapshot(s, 'Dismissed'), drafts: s.drafts.filter((d) => d.id !== id) })),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      saveTrip: (t) => set((s) => ({
        undo: snapshot(s, 'Trip saved'),
        // Only one trip is active at a time; starting a new one ends the old one.
        trips: s.trips.some((x) => x.id === t.id)
          ? s.trips.map((x) => (x.id === t.id ? t : x))
          : [t, ...s.trips.map((x) => (x.status === 'active' && t.status === 'active' ? { ...x, status: 'ended' as const, endedAt: Date.now() } : x))],
      })),
      deleteTrip: (id) => { set((s) => ({ undo: snapshot(s, 'Trip deleted'), trips: s.trips.filter((t) => t.id !== id) })); get().showToast('Trip deleted', true); },
      saveTripExpense: (tripId, e) => set((s) => ({ undo: snapshot(s, 'Trip expense saved'), trips: mapTrip(s, tripId, (t) => ({ ...t, expenses: t.expenses.some((x) => x.id === e.id) ? t.expenses.map((x) => (x.id === e.id ? e : x)) : [...t.expenses, e] })) })),
      deleteTripExpense: (tripId, id) => { set((s) => ({ undo: snapshot(s, 'Expense deleted'), trips: mapTrip(s, tripId, (t) => ({ ...t, expenses: t.expenses.filter((x) => x.id !== id) })) })); get().showToast('Expense deleted', true); },
      addSettlement: (tripId, x) => { set((s) => ({ undo: snapshot(s, 'Payment recorded'), trips: mapTrip(s, tripId, (t) => ({ ...t, settlements: [...t.settlements, x] })) })); get().showToast('Payment recorded', true); },
      deleteSettlement: (tripId, id) => { set((s) => ({ undo: snapshot(s, 'Payment removed'), trips: mapTrip(s, tripId, (t) => ({ ...t, settlements: t.settlements.filter((x) => x.id !== id) })) })); get().showToast('Payment removed', true); },
      endTrip: (id) => { set((s) => ({ undo: snapshot(s, 'Trip ended'), trips: mapTrip(s, id, (t) => ({ ...t, status: 'ended', endedAt: Date.now(), end: t.end && t.end < todayIST() ? t.end : todayIST() })) })); get().showToast('Trip ended', true); },
      reopenTrip: (id) => set((s) => ({ undo: snapshot(s, 'Trip reopened'), trips: s.trips.map((t) => (t.id === id ? { ...t, status: 'active', endedAt: undefined } : t.status === 'active' ? { ...t, status: 'ended', endedAt: Date.now() } : t)) })),
      saveDebt: (d, label = 'Saved') => { set((s) => ({ undo: snapshot(s, label), ...withDebt(s, d) })); get().showToast(label, true); },
      deleteDebt: (id) => {
        set((s) => ({ undo: snapshot(s, 'Deleted'), debts: s.debts.filter((d) => d.id !== id), txns: s.txns.filter((t) => t.debt?.id !== id) }));
        get().showToast('Deleted', true);
      },
      addDebtPayment: (debtId, p) => {
        const d = get().debts.find((x) => x.id === debtId);
        if (!d) return;
        get().saveDebt({ ...d, payments: [...d.payments, p] }, d.direction === 'borrowed' ? 'Repayment recorded' : 'Money back recorded');
      },
      deleteDebtPayment: (debtId, paymentId) => {
        const d = get().debts.find((x) => x.id === debtId);
        if (!d) return;
        get().saveDebt({ ...d, payments: d.payments.filter((p) => p.id !== paymentId) }, 'Payment removed');
      },
      countAi: () => set((s) => {
        const today = todayIST();
        const n = s.settings.aiUsedToday.date === today ? s.settings.aiUsedToday.count + 1 : 1;
        return { settings: { ...s.settings, aiUsedToday: { date: today, count: n } } };
      }),
      runCatchUp: () => {
        const s = get();
        const { add, rules } = catchUp(s.rules, s.txns, todayIST(), s.settings.holidayCalendar);
        if (add.length || rules !== s.rules) set({ txns: [...s.txns, ...add], rules });
        return add.length;
      },
      loadSample: () => {
        const d = sampleData(get().settings.holidayCalendar);
        set({ ...d, drafts: [] });
      },
      clearAll: () => set({ accounts: [], txns: [], rules: [], budgets: [], shortcuts: [], merchantRules: [], drafts: [], trips: [], debts: [], undo: null, tab: 'today', settings: { ...get().settings, setupDone: false } }),

      showToast: (text, undo = false) => set({ toast: { id: Date.now(), text, undo } }),
      doUndo: () => {
        const u = get().undo;
        if (!u) return;
        set({ txns: u.txns, rules: u.rules, drafts: u.drafts, accounts: u.accounts, trips: u.trips, debts: u.debts, undo: null, toast: { id: Date.now(), text: `Undid: ${u.label.toLowerCase()}` } });
      },
    }),
    {
      name: 'expense-tracker-v2',
      partialize: (s) => ({ user: s.user, accounts: s.accounts, txns: s.txns, rules: s.rules, budgets: s.budgets, shortcuts: s.shortcuts, merchantRules: s.merchantRules, trips: s.trips, debts: s.debts, settings: s.settings }),
      merge: (persisted, current) => {
        let p = persisted as Partial<State>;
        // Anything left from the old sample-data mode is fake: drop it so the real account starts clean.
        if (p.user?.mode === 'demo' && !import.meta.env.DEV) p = { settings: p.settings };
        const settings = { ...defaultSettings, ...(p.settings ?? {}) };
        settings.geminiKey = ''; // drop any key pasted on this device in older versions
        if (settings.gradient.id === 'cobalt') settings.gradient = GRADIENTS[0]; // old default → new silk default
        // While a trip is on, the app opens straight into it.
        const tab: Tab = p.trips?.some((t) => t.status === 'active') ? 'trips' : 'today';
        return { ...current, ...p, drafts: [], trips: p.trips ?? [], debts: p.debts ?? [], settings, tab };
      },
    },
  ),
);

export const acct = (id?: string) => useStore.getState().accounts.find((a) => a.id === id);
