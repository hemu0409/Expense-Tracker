import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type { Account, AccountKind, CardArt } from '../lib/types';
import { balance, debtAdjust, netWorth, statement, isLiability } from '../lib/ledger';
import { fmt, parseRupees } from '../lib/money';
import { nice, todayIST } from '../lib/dates';
import { artCss } from '../lib/themes';
import { useStore } from '../store';
import { MoneyInput, CardFace, Icon, Money, Sheet, Switch, stagger, useIsDesktop, haptic } from '../components/ui';
import { TxnList } from '../components/activity';
import { bankMethods, downloadIcs } from '../lib/advisor';

const GROUPS: { kinds: AccountKind[]; title: string }[] = [
  { kinds: ['bank'], title: 'Bank accounts' },
  { kinds: ['credit'], title: 'Credit cards' },
  { kinds: ['cash', 'wallet'], title: 'Cash and wallets' },
  { kinds: ['investment'], title: 'Investments' },
  { kinds: ['loan'], title: 'Loans' },
];

export default function Accounts() {
  const s = useStore();
  const desktop = useIsDesktop();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<AccountKind | null>(null);
  const [remind, setRemind] = useState<string | null>(null);
  useEffect(() => { const f = (e: Event) => setRemind((e as CustomEvent<string>).detail); window.addEventListener('card-reminder', f); return () => window.removeEventListener('card-reminder', f); }, []);
  const [q, setQ] = useState('');
  const nw = useMemo(() => netWorth(s.accounts, s.txns), [s.accounts, s.txns]);
  const adj = useMemo(() => debtAdjust(s.accounts.filter((a) => !a.archived && a.includeInNetWorth), s.txns), [s.accounts, s.txns]);
  const live = s.accounts.filter((a) => !a.archived);
  const today = todayIST();
  const label = (a: Account) => (a.kind === 'credit' ? 'Owed' : a.kind === 'loan' ? 'Remaining' : 'Balance');
  const shown = (a: Account) => (isLiability(a) ? -balance(a, s.txns) : balance(a, s.txns));
  const search = q.trim().toLowerCase();
  const found = search ? s.txns.filter((t) => `${t.merchant} ${t.category} ${t.note ?? ''}`.toLowerCase().includes(search) || String(t.amount / 100).includes(search)) : [];

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <motion.header {...stagger(0)} className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="t-display">Accounts</h1>
          <p className="mt-1 text-[15px] text-ink-2">Net worth <Money value={nw.net} className="font-semibold text-ink" /></p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-quiet btn-sm" onClick={() => setAdding('bank')}><Icon name="Landmark" size={15} /> Bank</button>
          <button className="btn btn-quiet btn-sm" onClick={() => setAdding('credit')}><Icon name="CreditCard" size={15} /> Card</button>
        </div>
      </motion.header>

      <motion.div {...stagger(1)} className="card mb-6 grid grid-cols-3 divide-x divide-[var(--hairline)] p-0">
        {[['Owned', nw.assets], ['Owed', nw.debts], ['Net', nw.net]].map(([k, v]) => (
          <div key={k as string} className="px-4 py-3"><div className="t-label">{k}</div><Money value={v as number} className="t-stat !text-[20px]" /></div>
        ))}
      </motion.div>
      {(adj.borrowed > 0 || adj.lent > 0) && (
        <button className="t-caption -mt-4 mb-6 flex items-center gap-1.5 px-1 text-left" onClick={() => s.setTab('borrow')}>
          <Icon name="HandCoins" size={13} className="shrink-0" />
          {[adj.borrowed ? `Leaves out ${fmt(adj.borrowed)} you borrowed` : '', adj.lent ? `keeps ${fmt(adj.lent)} you lent` : ''].filter(Boolean).join(' · ')}. See Borrow.
        </button>
      )}

      <motion.label {...stagger(2)} className="relative mb-6 block">
        <Icon name="Search" size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
        <input className="field !pl-10" placeholder="Search every entry: merchant, category, amount" value={q} onChange={(e) => setQ(e.target.value)} />
      </motion.label>

      {search ? (
        <div className="card p-2"><TxnList txns={found} limit={100} empty={<p className="t-caption px-3 py-8 text-center">No entries match “{q}”.</p>} /></div>
      ) : (
        <div className="flex flex-col gap-7">
          {GROUPS.map((g, gi) => {
            const list = live.filter((a) => g.kinds.includes(a.kind));
            const core = g.kinds[0] === 'bank' || g.kinds[0] === 'credit';
            if (!list.length && !core) return null;
            return (
              <motion.section key={g.title} {...stagger(gi + 3)}>
                <div className="mb-3 flex items-center justify-between px-1">
                  <h2 className="t-section">{g.title}</h2>
                  {core && <button className="text-[14px] font-medium text-[var(--g1)]" onClick={() => setAdding(g.kinds[0])}>Add</button>}
                </div>
                {!list.length && <button onClick={() => setAdding(g.kinds[0])} className="card flex w-full items-center gap-3 p-4 text-left"><Icon name={g.kinds[0] === 'bank' ? 'Landmark' : 'CreditCard'} size={20} /><span><span className="block font-medium">{g.kinds[0] === 'bank' ? 'Add your bank account' : 'Add a credit card'}</span><span className="t-caption block">{g.kinds[0] === 'bank' ? 'Link its debit card and UPI apps' : 'Bill date, due date and a monthly reminder'}</span></span></button>}
                <div className={desktop ? 'grid grid-cols-3 gap-4' : 'no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2'}>
                  {list.map((a) => {
                    const st = a.kind === 'credit' ? statement(a, s.txns, today) : null;
                    return (
                      <div key={a.id} className={`${desktop ? '' : 'w-[78%] max-w-[330px] shrink-0 snap-center'} text-left`}>
                        <button onClick={() => { haptic(); setOpen(a.id); }} aria-label={`Open ${a.name}`} className="block w-full text-left transition-transform duration-150 active:scale-[0.98]"><CardFace a={a} balance={shown(a)} label={label(a)} compact /></button>
                        {a.kind === 'bank' && (
                          <div className="mt-2 flex flex-wrap gap-1.5 px-1">
                            {a.debit?.on && <span className="pill"><Icon name="CreditCard" size={12} /> Debit{a.debit.last4 ? ` ••${a.debit.last4}` : ''}</span>}
                            {a.upi?.on && <span className="pill"><Icon name="Smartphone" size={12} /> UPI{a.upi.apps.length ? ` · ${a.upi.apps.slice(0, 2).join(', ')}${a.upi.apps.length > 2 ? ` +${a.upi.apps.length - 2}` : ''}` : ''}</span>}
                            {!a.debit?.on && !a.upi?.on && <span className="pill">Open to link a debit card or UPI</span>}
                          </div>
                        )}
                        {st && (
                          <div className="mt-2 px-1">
                            <div className="h-1.5 overflow-hidden rounded-full bg-fill-1"><motion.div className="h-full rounded-full" style={{ background: st.utilization > 0.6 ? 'var(--warning)' : 'var(--grad)' }} initial={{ width: 0 }} animate={{ width: `${Math.min(100, st.utilization * 100)}%` }} transition={{ type: 'spring', bounce: 0, duration: 0.8 }} /></div>
                            <div className="t-caption mt-1 flex justify-between"><span>{fmt(st.available)} available</span><span>{Math.round(st.utilization * 100)}% used</span></div>
                            <div className="t-caption mt-0.5 flex items-center justify-between"><span>Due {nice(st.due, today)}{st.billed ? ` · ${fmt(st.billed)}` : ' · nothing billed'}</span><button aria-label={`Reminder for ${a.name}`} onClick={() => setRemind(a.id)} className="-my-1 flex items-center gap-1 rounded-full px-2 py-1 font-medium" style={{ color: a.reminder?.on ? 'var(--g1)' : undefined }}><Icon name={a.reminder?.on ? 'BellRing' : 'BellOff'} size={12} />{a.reminder?.on ? `${a.reminder.daysBefore}d` : 'Off'}</button></div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.section>
            );
          })}
        </div>
      )}
      <AccountSheet id={open} onClose={() => setOpen(null)} />
      <AccountEditor open={!!adding} kind={adding ?? 'bank'} onClose={() => setAdding(null)} />
      <CardReminder id={remind} onClose={() => setRemind(null)} />
    </div>
  );
}

function AccountSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useStore();
  const [edit, setEdit] = useState(false);
  const [reconcile, setReconcile] = useState('');
  const a = s.accounts.find((x) => x.id === id);
  if (!a) return <><Sheet open={false} onClose={onClose}>{null}</Sheet></>;
  const txns = s.txns.filter((t) => t.accountId === a.id || t.toAccountId === a.id);
  const bal = balance(a, s.txns);
  const shownBal = isLiability(a) ? -bal : bal;
  const doReconcile = () => {
    const actual = parseRupees(reconcile);
    if (actual === undefined) return;
    const target = isLiability(a) ? -actual : actual;
    const diff = target - bal;
    if (diff !== 0) {
      s.addTxn({ id: crypto.randomUUID(), kind: diff > 0 ? 'income' : 'expense', amount: Math.abs(diff), accountId: a.id, category: 'other', merchant: 'Balance correction', note: 'Matched to the bank', date: todayIST(), status: 'confirmed', source: 'manual', createdAt: Date.now() }, 'Balance matched');
    }
    s.upsertAccount({ ...a, lastReconciled: todayIST() });
    setReconcile('');
  };
  return (
    <>
      <Sheet open={!!id && !edit} onClose={onClose} title={a.name} wide>
        <div className="flex flex-col gap-5">
          <div className="mx-auto w-full max-w-[360px]"><CardFace a={a} balance={shownBal} label={isLiability(a) ? 'Owed' : 'Balance'} /></div>
          <div className="card grid grid-cols-3 divide-x divide-[var(--hairline)] text-center">
            <div className="p-3"><div className="t-label">Opening</div><div className="tnum font-semibold">{fmt(a.opening)}</div></div>
            <div className="p-3"><div className="t-label">Entries</div><div className="tnum font-semibold">{txns.filter((t) => t.status === 'confirmed').length}</div></div>
            <div className="p-3"><div className="t-label">Last matched</div><div className="font-semibold">{a.lastReconciled ? nice(a.lastReconciled) : 'Never'}</div></div>
          </div>
          {a.kind === 'bank' && (
            <div className="card divide-y divide-[var(--hairline)]">
              <div className="flex items-center justify-between px-4 py-3"><span className="flex items-center gap-2"><Icon name="CreditCard" size={16} /> Debit card</span><span className="text-ink-2">{a.debit?.on ? `${a.debit.network ?? ''} ••${a.debit.last4 ?? '—'}` : 'Not linked'}</span></div>
              <div className="flex items-center justify-between px-4 py-3"><span className="flex items-center gap-2"><Icon name="Smartphone" size={16} /> UPI</span><span className="text-right text-ink-2">{a.upi?.on ? [...a.upi.apps, a.upi.id].filter(Boolean).join(', ') || 'On' : 'Not linked'}</span></div>
            </div>
          )}
          {a.kind === 'credit' && <button className="btn btn-quiet" onClick={() => { onClose(); setTimeout(() => window.dispatchEvent(new CustomEvent('card-reminder', { detail: a.id })), 250); }}><Icon name="BellRing" size={15} /> Reminder: {a.reminder?.on ? `${a.reminder.daysBefore} days before the ${a.dueDay ?? 20}th` : 'off'}</button>}
          <div className="card flex items-center gap-2 p-3">
            <MoneyInput className="field flex-1" placeholder={`Balance in your ${a.kind === 'credit' ? 'card app' : 'bank app'} (₹)`} value={reconcile} onValue={setReconcile} />
            <button className="btn btn-primary" disabled={!reconcile} onClick={doReconcile}>Match</button>
          </div>
          <div>
            <h3 className="t-section mb-2">Movements</h3>
            <TxnList txns={txns} perspective={a.id} limit={60} empty={<p className="t-caption py-6 text-center">No movements yet.</p>} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-quiet" onClick={() => setEdit(true)}><Icon name="Pencil" size={15} /> Edit</button>
            <button className="btn btn-danger" onClick={() => { s.upsertAccount({ ...a, archived: true }); onClose(); }}>Archive</button>
          </div>
        </div>
      </Sheet>
      <AccountEditor open={edit} account={a} onClose={() => setEdit(false)} />
    </>
  );
}

const ARTS: CardArt[] = ['theme', 'graphite', 'pearl', 'emerald', 'sunset', 'violet', 'gold'];
const UPI_APPS = ['GPay', 'PhonePe', 'Paytm', 'BHIM', 'Amazon Pay', 'CRED', 'Bank app'];
const NETWORKS = ['RuPay', 'Visa', 'Mastercard'];
const KIND_TITLE: Record<AccountKind, string> = { bank: 'bank account', credit: 'credit card', cash: 'cash', wallet: 'wallet', investment: 'investment', loan: 'loan' };
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

function Toggle({ label, sub, on, onChange, children }: { label: string; sub?: string; on: boolean; onChange: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <span><span className="block font-medium">{label}</span>{sub && <span className="t-caption block">{sub}</span>}</span>
        <Switch label={label} on={on} onChange={onChange} />
      </div>
      <motion.div initial={false} animate={{ height: on ? 'auto' : 0, opacity: on ? 1 : 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.35 }} className="overflow-hidden" aria-hidden={!on}>
        <div className="flex flex-col gap-2.5 border-t border-[var(--hairline)] px-4 py-3">{children}</div>
      </motion.div>
    </div>
  );
}

function freshAccount(kind: AccountKind, name = ''): Account {
  return {
    id: crypto.randomUUID(), name, kind, opening: 0, openingDate: todayIST(),
    includeInNetWorth: true, includeInAllowance: kind !== 'investment' && kind !== 'loan',
    art: kind === 'credit' ? 'graphite' : 'theme',
    ...(kind === 'bank' ? { debit: { on: true }, upi: { on: true, apps: ['GPay'] } } : {}),
    ...(kind === 'credit' ? { statementDay: 5, dueDay: 25, reminder: { on: true, daysBefore: 3 } } : {}),
  };
}

export function AccountEditor({ open, onClose, account, kind = 'bank' }: { open: boolean; onClose: () => void; account?: Account; kind?: AccountKind }) {
  const s = useStore();
  const [a, setA] = useState<Account>(account ?? freshAccount(kind));
  const [opening, setOpening] = useState(account ? String(account.opening / 100) : '');
  const [limit, setLimit] = useState(account?.creditLimit ? String(account.creditLimit / 100) : '');
  const [seen, setSeen] = useState(open);
  if (open !== seen) {
    setSeen(open);
    if (open) {
      // Older bank accounts kept methods as free text: turn them into debit / UPI settings.
      const base = account ?? freshAccount(kind);
      const pm = base.paymentMethods ?? [];
      const migrated: Account = base.kind === 'bank' && !base.debit && !base.upi
        ? { ...base, debit: { on: pm.some((m) => /debit/i.test(m)) || !pm.length, last4: base.last4 }, upi: { on: pm.some((m) => !/debit/i.test(m)), apps: pm.filter((m) => UPI_APPS.includes(m)) } }
        : base;
      setA(migrated);
      setOpening(account ? String(account.opening / 100) : '');
      setLimit(account?.creditLimit ? String(account.creditLimit / 100) : '');
    }
  }
  const set = (p: Partial<Account>) => setA((x) => ({ ...x, ...p }));
  const g = s.settings.gradient;
  const isBank = a.kind === 'bank', isCard = a.kind === 'credit';
  const valid = a.name.trim().length > 0 && (!isCard || (parseRupees(limit) ?? 0) > 0);
  const save = () => {
    if (!valid) return;
    const clean: Account = {
      ...a, name: a.name.trim(), opening: parseRupees(opening) ?? 0,
      creditLimit: isCard ? parseRupees(limit) : undefined,
      includeInAllowance: ['bank', 'cash', 'wallet', 'credit'].includes(a.kind) ? a.includeInAllowance : false,
    };
    if (isBank) clean.paymentMethods = bankMethods(clean);
    s.upsertAccount(clean);
    s.showToast(account ? 'Saved' : `${cap(KIND_TITLE[a.kind])} added`);
    onClose();
  };
  const preview: Account = { ...a, name: a.name || (isCard ? 'Credit card' : isBank ? 'Bank account' : cap(KIND_TITLE[a.kind])), last4: isBank ? a.debit?.last4 || a.last4 : a.last4 };
  return (
    <Sheet open={open} onClose={onClose} title={account ? `Edit ${KIND_TITLE[a.kind]}` : `New ${KIND_TITLE[a.kind]}`}>
      <div className="flex flex-col gap-3">
        <div className="mx-auto w-full max-w-[320px]"><CardFace a={preview} balance={parseRupees(opening) ?? 0} label={isCard ? 'Owed' : 'Balance'} compact tilt={false} /></div>
        {!account && (
          <select aria-label="Type" className="field" value={a.kind} onChange={(e) => setA(freshAccount(e.target.value as AccountKind, a.name))}>
            <option value="bank">Bank account (debit card, UPI)</option><option value="credit">Credit card</option><option value="cash">Cash</option>
            <option value="wallet">Prepaid wallet</option><option value="investment">Investment</option><option value="loan">Loan</option>
          </select>
        )}
        <input className="field" aria-label="Name" placeholder={isCard ? 'Card name, e.g. HDFC Millennia' : isBank ? 'Account name, e.g. HDFC Salary' : 'Name'} value={a.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className="field" aria-label="Bank" placeholder={isCard ? 'Issuing bank' : 'Bank'} value={a.institution ?? ''} onChange={(e) => set({ institution: e.target.value })} />
          <input className="field" aria-label={isBank ? 'Account last 4' : 'Last 4 digits'} placeholder={isBank ? 'A/c last 4 (optional)' : 'Last 4 digits'} maxLength={4} inputMode="numeric" value={a.last4 ?? ''} onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '') })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">{isCard || a.kind === 'loan' ? 'Owed now (₹)' : 'Balance now (₹)'}</span><MoneyInput aria-label="Opening amount" className="field mt-1" placeholder="0" value={opening} onValue={setOpening} /></label>
          <label><span className="t-label">As of</span><input type="date" aria-label="As of" className="field mt-1" value={a.openingDate} onChange={(e) => set({ openingDate: e.target.value })} /></label>
        </div>

        {isBank && (
          <>
            <Toggle label="Debit card" sub="Card payments and ATM withdrawals come from this account" on={!!a.debit?.on} onChange={(v) => set({ debit: { ...(a.debit ?? {}), on: v } })}>
              <div className="grid grid-cols-2 gap-2">
                <input className="field" aria-label="Debit card last 4" placeholder="Card last 4" maxLength={4} inputMode="numeric" value={a.debit?.last4 ?? ''} onChange={(e) => set({ debit: { ...(a.debit ?? { on: true }), last4: e.target.value.replace(/\D/g, '') } })} />
                <select className="field" aria-label="Card network" value={a.debit?.network ?? ''} onChange={(e) => set({ debit: { ...(a.debit ?? { on: true }), network: e.target.value || undefined } })}>
                  <option value="">Network</option>{NETWORKS.map((n) => <option key={n}>{n}</option>)}
                </select>
              </div>
            </Toggle>
            <Toggle label="UPI" sub="Apps linked to this account" on={!!a.upi?.on} onChange={(v) => set({ upi: { apps: a.upi?.apps ?? [], id: a.upi?.id, on: v } })}>
              <div className="flex flex-wrap gap-2">
                {UPI_APPS.map((app) => {
                  const on = !!a.upi?.apps.includes(app);
                  return <button key={app} className="chip" data-on={on} aria-pressed={on} onClick={() => set({ upi: { on: true, id: a.upi?.id, apps: on ? a.upi!.apps.filter((x) => x !== app) : [...(a.upi?.apps ?? []), app] } })}>{app}</button>;
                })}
              </div>
              <input className="field" aria-label="UPI ID" placeholder="UPI ID, e.g. name@okhdfcbank (optional)" value={a.upi?.id ?? ''} onChange={(e) => set({ upi: { on: true, apps: a.upi?.apps ?? [], id: e.target.value.trim() || undefined } })} />
            </Toggle>
          </>
        )}

        {isCard && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <label><span className="t-label">Limit (₹)</span><MoneyInput aria-label="Credit limit" className="field mt-1" value={limit} onValue={setLimit} /></label>
              <label><span className="t-label">Bill date</span><DaySelect value={a.statementDay ?? 5} onChange={(v) => set({ statementDay: v })} label="Statement day" /></label>
              <label><span className="t-label">Due date</span><DaySelect value={a.dueDay ?? 25} onChange={(v) => set({ dueDay: v })} label="Due day" /></label>
            </div>
            <Toggle label="Monthly reminder" sub="Shows on Today before the due date" on={!!a.reminder?.on} onChange={(v) => set({ reminder: { daysBefore: a.reminder?.daysBefore ?? 3, on: v } })}>
              <ReminderDays value={a.reminder?.daysBefore ?? 3} onChange={(d) => set({ reminder: { on: true, daysBefore: d } })} />
            </Toggle>
          </>
        )}

        <div>
          <div className="t-label mb-2">Card look</div>
          <div className="flex flex-wrap gap-2">
            {ARTS.map((art) => (
              <button key={art} aria-label={`Card look ${art}`} onClick={() => set({ art })} className="h-9 w-12 rounded-[8px] transition-transform active:scale-95" style={{ background: artCss(art, g), boxShadow: a.art === art ? '0 0 0 2px var(--canvas), 0 0 0 4px var(--ink)' : 'inset 0 1px 0 rgba(255,255,255,0.3)' }} />
            ))}
          </div>
        </div>
        <div className="card divide-y divide-[var(--hairline)]">
          <div className="flex items-center justify-between px-4 py-3"><span>Count in net worth</span><Switch label="Count in net worth" on={a.includeInNetWorth} onChange={(v) => set({ includeInNetWorth: v })} /></div>
          {['bank', 'cash', 'wallet', 'credit'].includes(a.kind) && <div className="flex items-center justify-between px-4 py-3"><span>Use for daily allowance</span><Switch label="Use for daily allowance" on={a.includeInAllowance} onChange={(v) => set({ includeInAllowance: v })} /></div>}
        </div>
        <button className="btn btn-accent mt-1 h-[50px]" disabled={!valid} onClick={save}>{account ? 'Save' : `Add ${KIND_TITLE[a.kind]}`}</button>
        {!valid && <p className="t-caption -mt-1 text-center">{isCard && a.name.trim() ? 'Enter the credit limit to continue.' : 'Give it a name to continue.'}</p>}
      </div>
    </Sheet>
  );
}

function DaySelect({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <select aria-label={label} className="field mt-1" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
    </select>
  );
}

function ReminderDays({ value, onChange }: { value: number; onChange: (d: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="t-caption mr-1">Remind me</span>
      {[1, 3, 5, 7].map((d) => <button key={d} className="chip" data-on={value === d} aria-pressed={value === d} onClick={() => onChange(d)}>{d} day{d > 1 ? 's' : ''} before</button>)}
    </div>
  );
}

/** Reminder settings for one credit card, plus a Calendar event that alerts every month. */
export function CardReminder({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useStore();
  const c = s.accounts.find((a) => a.id === id);
  const r = c?.reminder ?? { on: false, daysBefore: 3 };
  const save = (p: Partial<NonNullable<Account['reminder']>>) => { if (c) s.upsertAccount({ ...c, reminder: { ...r, ...p } }); };
  return (
    <Sheet open={!!c} onClose={onClose} title={c ? `${c.name} reminder` : ''}>
      {c && (
        <div className="flex flex-col gap-3">
          <p className="t-caption">Bill on the {c.statementDay ?? 1}th, due on the {c.dueDay ?? 20}th of every month.</p>
          <Toggle label="Remind me in the app" sub="Shows on Today until the bill is paid" on={r.on} onChange={(v) => save({ on: v })}>
            <ReminderDays value={r.daysBefore} onChange={(d) => save({ daysBefore: d, on: true })} />
          </Toggle>
          <button className="btn btn-quiet h-[48px]" onClick={() => { downloadIcs(c); s.showToast('Open the file to add it to Calendar'); }}><Icon name="CalendarPlus" size={17} /> Add monthly alert to Calendar</button>
          <p className="t-caption">Your phone's Calendar then alerts you {r.daysBefore} day{r.daysBefore > 1 ? 's' : ''} before and on the due date, even when this app is closed.</p>
          <button className="btn btn-accent h-[48px]" onClick={onClose}>Done</button>
        </div>
      )}
    </Sheet>
  );
}
