import { useState } from 'react';
import type { Account } from '../lib/types';
import { fmt, parseRupees } from '../lib/money';
import { longDate, nice, todayIST, addDays, addMonths } from '../lib/dates';
import {
  LENDER_APPS, interestOf, interestPart, isOpen, nextDue, outstanding, paidOf, planTotal, schedule, suggestedPayment, whenText,
  type Debt, type DebtDirection, type DebtPlan, type DebtSource,
} from '../lib/debts';
import { useStore } from '../store';
import { Icon, MoneyInput, Segmented, Sheet, haptic } from './ui';

/* Sheets for borrowing and lending, shared by the Borrow tab, Today and Bills. */

const SPENDABLE = ['bank', 'cash', 'wallet'];
const moneyAccounts = (accounts: Account[]) => accounts.filter((a) => !a.archived && SPENDABLE.includes(a.kind));
const rs = (p: number) => (p ? String(p / 100) : '');

export function DebtAvatar({ d, size = 40 }: { d: Pick<Debt, 'who' | 'source' | 'direction'>; size?: number }) {
  const hue = [...(d.who.trim().toLowerCase() || '?')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-bold" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hue} 70% 55% / 0.2)`, color: `hsl(${hue} 80% 68%)` }}>
      {d.source === 'app' ? <Icon name="Smartphone" size={Math.round(size * 0.45)} /> : d.who.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

export function planText(d: Debt, today = todayIST()): string {
  if (!isOpen(d)) return d.closedAt && outstanding(d) > 0 ? 'Marked settled' : 'Settled';
  const n = nextDue(d);
  if (d.plan.type === 'emi') return n ? `EMI ${n.n} of ${n.of} · ${fmt(n.amount)} ${whenText(n.date, today)}` : 'All EMIs paid';
  if (d.plan.type === 'once' && n) return `${d.direction === 'lent' ? 'Back' : 'Pay back'} by ${nice(n.date, today)} · ${whenText(n.date, today)}`;
  return 'No fixed date';
}

/* ---------------- Add or edit ---------------- */

export function DebtEditor({ debt, direction, onClose, onSaved }: { debt: Debt | null; direction: DebtDirection | null; onClose: () => void; onSaved?: (d: Debt) => void }) {
  const s = useStore();
  const today = todayIST();
  const open = !!debt || !!direction;
  const accounts = moneyAccounts(s.accounts);
  const [dir, setDir] = useState<DebtDirection>('borrowed');
  const [who, setWho] = useState('');
  const [source, setSource] = useState<DebtSource>('person');
  const [amt, setAmt] = useState('');
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [planType, setPlanType] = useState<DebtPlan['type']>('once');
  const [due, setDue] = useState(addDays(today, 30));
  const [total, setTotal] = useState('');
  const [count, setCount] = useState('6');
  const [emi, setEmi] = useState('');
  const [first, setFirst] = useState(addMonths(today, 1));
  const [remind, setRemind] = useState(2);
  const [note, setNote] = useState('');
  const [seen, setSeen] = useState<string | null>(null);
  const key = debt ? debt.id : direction ?? null;
  if (key !== seen) {
    setSeen(key);
    if (debt) {
      setDir(debt.direction); setWho(debt.who); setSource(debt.source); setAmt(rs(debt.amount)); setDate(debt.date); setAccountId(debt.accountId ?? '');
      setPlanType(debt.plan.type); setDue(debt.plan.type === 'once' ? debt.plan.due : addDays(debt.date, 30)); setTotal(debt.total > debt.amount && debt.plan.type !== 'emi' ? rs(debt.total) : '');
      setCount(debt.plan.type === 'emi' ? String(debt.plan.count) : '6'); setEmi(debt.plan.type === 'emi' ? rs(debt.plan.emi) : ''); setFirst(debt.plan.type === 'emi' ? debt.plan.first : addMonths(debt.date, 1));
      setRemind(debt.remindDaysBefore); setNote(debt.note ?? '');
    } else if (direction) {
      setDir(direction); setWho(''); setSource('person'); setAmt(''); setDate(today); setAccountId((accounts.find((a) => a.kind === 'bank') ?? accounts[0])?.id ?? '');
      setPlanType('once'); setDue(addDays(today, 30)); setTotal(''); setCount('6'); setEmi(''); setFirst(addMonths(today, 1)); setRemind(2); setNote('');
    }
  }
  const borrowed = dir === 'borrowed';
  const amount = parseRupees(amt) ?? 0;
  const plan: DebtPlan = planType === 'once' ? { type: 'once', due } : planType === 'emi' ? { type: 'emi', count: Math.max(1, Math.min(120, parseInt(count) || 0)), emi: parseRupees(emi) ?? 0, first } : { type: 'none' };
  const sum = planTotal(amount, plan, parseRupees(total));
  const emiShort = plan.type === 'emi' && plan.emi > 0 && plan.emi * plan.count < amount;
  const valid = who.trim() && amount > 0 && (plan.type !== 'emi' || (plan.emi > 0 && parseInt(count) > 0 && first)) && (plan.type !== 'once' || due) && date;
  const paidAlready = debt ? paidOf(debt) : 0;

  const save = () => {
    if (!valid) return;
    haptic(12);
    const d: Debt = {
      id: debt?.id ?? crypto.randomUUID(), direction: dir, who: who.trim(), source, amount, total: sum, date, accountId: accountId || undefined,
      plan, remindDaysBefore: remind, payments: debt?.payments ?? [], note: note.trim() || undefined, closedAt: debt?.closedAt, createdAt: debt?.createdAt ?? Date.now(),
    };
    s.saveDebt(d, debt ? 'Updated' : borrowed ? `Borrowed from ${d.who}` : `Lent to ${d.who}`);
    onSaved?.(d);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={debt ? `Edit ${debt.who}` : borrowed ? 'I borrowed money' : 'I lent money'}>
      <div className="flex flex-col gap-3">
        {!debt && <Segmented id="debt-dir" value={dir} onChange={(v) => { setDir(v); if (v === 'lent' && planType === 'emi') setPlanType('once'); if (v === 'lent') setSource('person'); }} options={[{ value: 'borrowed', label: 'I borrowed' }, { value: 'lent', label: 'I lent' }]} />}
        <label><span className="t-label">{borrowed ? 'From whom' : 'To whom'}</span>
          <input className="field mt-1" aria-label={borrowed ? 'Borrowed from' : 'Lent to'} placeholder={borrowed ? 'A friend, family, or an app like Slice' : 'Friend or family'} value={who} onChange={(e) => setWho(e.target.value)} autoFocus={!debt} /></label>
        {borrowed && (
          <>
            <Segmented id="debt-src" value={source} onChange={setSource} options={[{ value: 'person', label: 'Friend or family' }, { value: 'app', label: 'App or lender' }]} />
            {source === 'app' && (
              <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
                {LENDER_APPS.map((n) => (
                  <button key={n} type="button" className="chip shrink-0" data-on={who === n} onClick={() => { haptic(); setWho(n); }}>{n}</button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">Amount</span><MoneyInput className="field mt-1" aria-label="Amount" placeholder="₹" value={amt} onValue={setAmt} /></label>
          <label><span className="t-label">{borrowed ? 'Borrowed on' : 'Lent on'}</span><input type="date" className="field mt-1" aria-label="Date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <label><span className="t-label">{borrowed ? 'Money landed in' : 'Paid from'}</span>
          <select className="field mt-1" aria-label={borrowed ? 'Money landed in' : 'Paid from'} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="">{borrowed ? 'Not in my accounts (they paid for me)' : 'Not from my accounts'}</option>
          </select></label>

        <div className="t-label mt-1">{borrowed ? 'Paying it back' : 'Getting it back'}</div>
        <Segmented id="debt-plan" value={planType} onChange={setPlanType} options={[{ value: 'once', label: 'By a date' }, ...(borrowed ? [{ value: 'emi' as const, label: 'EMIs' }] : []), { value: 'none', label: 'No date' }]} />
        {planType === 'once' && (
          <div className="grid grid-cols-2 gap-2">
            <label><span className="t-label">{borrowed ? 'Pay back by' : 'Back by'}</span><input type="date" className="field mt-1" aria-label="Due date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            <label><span className="t-label">{borrowed ? 'Total to repay' : 'Total to get back'}</span><MoneyInput className="field mt-1" aria-label="Total with interest" placeholder={amount ? fmt(amount) : 'Same'} value={total} onValue={setTotal} /></label>
          </div>
        )}
        {planType === 'none' && (
          <label><span className="t-label">{borrowed ? 'Total to repay, with any interest (optional)' : 'Total to get back (optional)'}</span><MoneyInput className="field mt-1" aria-label="Total with interest" placeholder={amount ? fmt(amount) : 'Same as the amount'} value={total} onValue={setTotal} /></label>
        )}
        {planType === 'emi' && (
          <>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              <label><span className="t-label">EMI</span><MoneyInput className="field mt-1" aria-label="EMI amount" placeholder="₹" value={emi} onValue={setEmi} /></label>
              <label><span className="t-label">Months</span><input className="field mt-1" aria-label="Number of EMIs" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
              <label className="col-span-2 md:col-span-1"><span className="t-label">First EMI</span><input type="date" className="field mt-1" aria-label="First EMI date" value={first} onChange={(e) => setFirst(e.target.value)} /></label>
            </div>
            {emiShort && <p className="text-[13px] text-warning">The EMIs add up to less than {fmt(amount)}. The last EMI will cover the rest.</p>}
          </>
        )}
        {amount > 0 && (
          <div className="rounded-[14px] bg-fill-1 px-4 py-3 text-[14px]">
            <div className="flex justify-between"><span className="text-ink-2">{borrowed ? 'You pay back' : 'You get back'}</span><span className="tnum font-semibold">{fmt(sum)}</span></div>
            <div className="flex justify-between"><span className="text-ink-2">Interest and fees</span><span className="tnum font-semibold">{fmt(sum - amount)}</span></div>
            {paidAlready > 0 && <div className="flex justify-between"><span className="text-ink-2">Already paid</span><span className="tnum font-semibold">{fmt(paidAlready)}</span></div>}
          </div>
        )}
        {planType !== 'none' && (
          <label className="flex items-center justify-between gap-3"><span className="text-[14.5px]">Remind me days before</span>
            <input className="field !h-9 !w-16 text-center" aria-label="Remind days before" inputMode="numeric" value={remind} onChange={(e) => setRemind(Math.min(30, Number(e.target.value.replace(/\D/g, '')) || 0))} /></label>
        )}
        <input className="field" aria-label="Note" placeholder="Note (what it was for)" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="t-caption flex gap-2"><Icon name="Info" size={14} className="mt-0.5 shrink-0" />
          {borrowed
            ? 'Borrowed money is not yours, so Safe to spend and net worth leave it out. Paying it back does not lower Safe to spend either; only interest and fees count as spending.'
            : 'Lent money is still yours, so net worth keeps it. It is not in your account, so Safe to spend leaves it out until it comes back.'}
        </p>
        <button className="btn btn-accent h-[50px]" disabled={!valid} onClick={save}>{debt ? 'Save changes' : borrowed ? 'Save borrowing' : 'Save lending'}</button>
      </div>
    </Sheet>
  );
}

/* ---------------- Record a repayment (or money back) ---------------- */

export function RepaySheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useStore();
  const today = todayIST();
  const d = s.debts.find((x) => x.id === id);
  const accounts = moneyAccounts(s.accounts);
  const [amt, setAmt] = useState('');
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [seen, setSeen] = useState<string | null>(null);
  if (id !== seen) {
    setSeen(id);
    if (d) { setAmt(rs(suggestedPayment(d))); setDate(today); setAccountId(d.accountId && accounts.some((a) => a.id === d.accountId) ? d.accountId : (accounts.find((a) => a.kind === 'bank') ?? accounts[0])?.id ?? ''); }
  }
  if (!d) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const borrowed = d.direction === 'borrowed';
  const left = outstanding(d);
  const next = nextDue(d);
  const value = parseRupees(amt) ?? 0;
  const interest = interestPart(d, value);
  const valid = value > 0 && value <= left && date;
  const save = () => {
    if (!valid) return;
    haptic(12);
    s.addDebtPayment(d.id, { id: crypto.randomUUID(), amount: value, date, accountId: accountId || undefined, createdAt: Date.now() });
    onClose();
  };
  return (
    <Sheet open={!!id} onClose={onClose} title={borrowed ? `Pay back ${d.who}` : `${d.who} paid you back`}>
      <div className="flex flex-col gap-3">
        <p className="text-[14.5px] text-ink-2">{fmt(left)} still {borrowed ? 'to pay' : 'to come back'}{next ? ` · ${next.n ? `EMI ${next.n} of ${next.of} ` : ''}${whenText(next.date, today)}` : ''}</p>
        <div className="flex flex-wrap gap-2">
          {next && next.amount !== left && <button type="button" className="chip" onClick={() => setAmt(rs(next.amount))}>{next.n ? 'This EMI' : 'Due now'} {fmt(next.amount)}</button>}
          <button type="button" className="chip" onClick={() => setAmt(rs(left))}>All {fmt(left)}</button>
        </div>
        <MoneyInput className="field !h-14 text-center !text-[22px] font-semibold" aria-label="Payment amount" placeholder="₹" value={amt} onValue={setAmt} />
        {value > left && <p className="text-[13px] text-error">That is more than the {fmt(left)} left.</p>}
        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">Date</span><input type="date" className="field mt-1" aria-label="Payment date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
          <label><span className="t-label">{borrowed ? 'Paid from' : 'Landed in'}</span>
            <select className="field mt-1" aria-label={borrowed ? 'Paid from' : 'Landed in'} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="">Not through my accounts</option>
            </select></label>
        </div>
        <p className="t-caption">
          {borrowed
            ? interest > 0 ? `${fmt(value - interest)} goes back to ${d.who} and ${fmt(interest)} is interest and fees. Only the interest counts as spending.` : `Paying back what you borrowed does not lower Safe to spend: that money was never yours.`
            : `Money coming back is yours again, so it is spendable once it lands.`}
        </p>
        <button className="btn btn-accent h-[50px]" disabled={!valid} onClick={save}>{borrowed ? 'Record repayment' : 'Record money back'}</button>
      </div>
    </Sheet>
  );
}

/* ---------------- One record ---------------- */

export function DebtDetail({ id, onClose, onEdit, onPay }: { id: string | null; onClose: () => void; onEdit: (d: Debt) => void; onPay: (id: string) => void }) {
  const s = useStore();
  const today = todayIST();
  const d = s.debts.find((x) => x.id === id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!d) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const borrowed = d.direction === 'borrowed';
  const left = outstanding(d);
  const paid = paidOf(d);
  const openNow = isOpen(d);
  const acct = (aid?: string) => s.accounts.find((a) => a.id === aid)?.name;
  const rows = schedule(d);
  const remind = async () => {
    haptic();
    const n = nextDue(d);
    const text = `Hi ${d.who}, a gentle reminder about the ${fmt(left)} from ${nice(d.date, today)}${d.note ? ` (${d.note})` : ''}${n ? `, due ${nice(n.date, today)}` : ''}. Thanks!`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); s.showToast('Reminder copied'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') s.showToast('Could not share'); }
  };
  return (
    <Sheet open={!!id} onClose={() => { setConfirmDelete(false); onClose(); }} title={d.who}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <DebtAvatar d={d} size={52} />
          <div>
            <div className="t-label">{openNow ? (borrowed ? 'You owe' : 'Owes you') : 'Settled'}</div>
            <div className="tnum text-[32px] font-bold leading-tight tracking-[-0.03em]">{fmt(openNow ? left : d.total)}</div>
            <div className="t-caption">{fmt(paid)} {borrowed ? 'paid' : 'back'} of {fmt(d.total)}</div>
          </div>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-fill-1"><div className="h-full rounded-full" style={{ width: `${d.total ? Math.min(100, (paid / d.total) * 100) : 0}%`, background: 'var(--grad)' }} /></div>
        <dl className="card divide-y divide-[var(--hairline)] text-[14.5px]">
          {[
            [borrowed ? 'Borrowed' : 'Lent', `${fmt(d.amount)} · ${longDate(d.date)}`],
            [borrowed ? 'Landed in' : 'Paid from', acct(d.accountId) ?? 'Not through your accounts'],
            ...(interestOf(d) ? [['Interest and fees', fmt(interestOf(d))]] : []),
            ['Plan', planText(d, today)],
            ...(d.note ? [['Note', d.note]] : []),
          ].map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-3"><dt className="text-ink-2">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
        </dl>
        {rows.length > 1 && (
          <section>
            <div className="t-label mb-1 px-1">Schedule</div>
            <div className="card p-1.5">
              {rows.map((r) => {
                const late = !r.paid && r.date < today;
                return (
                  <div key={r.n} className="flex items-center gap-3 px-2.5 py-2 text-[14px]">
                    <Icon name={r.paid ? 'CircleCheckBig' : late ? 'CircleAlert' : 'Circle'} size={17} className={r.paid ? 'text-success' : late ? 'text-error' : 'text-ink-3'} />
                    <span className="flex-1">EMI {r.n} · {nice(r.date, today)}</span>
                    <span className={`tnum font-semibold ${r.paid ? 'text-ink-3' : ''}`}>{fmt(r.amount)}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {d.payments.length > 0 && (
          <section>
            <div className="t-label mb-1 px-1">{borrowed ? 'Repayments' : 'Money back'}</div>
            <div className="card p-1.5">
              {[...d.payments].sort((a, b) => b.date.localeCompare(a.date)).map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-2.5 py-2 text-[14px]">
                  <span className="min-w-0 flex-1"><span className="block">{nice(p.date, today)}</span><span className="t-caption block truncate">{acct(p.accountId) ?? 'Not through your accounts'}</span></span>
                  <span className="tnum font-semibold">{fmt(p.amount)}</span>
                  <button className="btn btn-quiet btn-icon !h-8 !w-8" aria-label={`Remove payment of ${fmt(p.amount)}`} onClick={() => s.deleteDebtPayment(d.id, p.id)}><Icon name="X" size={14} /></button>
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="grid grid-cols-2 gap-2">
          {openNow && <button className="btn btn-accent col-span-2 h-[50px]" onClick={() => { haptic(); onPay(d.id); }}><Icon name="HandCoins" size={17} /> {borrowed ? 'Record repayment' : 'Record money back'}</button>}
          <button className="btn btn-quiet" onClick={() => onEdit(d)}><Icon name="Pencil" size={15} /> Edit</button>
          {!borrowed && openNow ? <button className="btn btn-quiet" onClick={remind}><Icon name="Send" size={15} /> Remind</button>
            : openNow ? <button className="btn btn-quiet" onClick={() => s.saveDebt({ ...d, closedAt: Date.now() }, 'Marked settled')}><Icon name="Check" size={15} /> Mark settled</button>
            : d.closedAt ? <button className="btn btn-quiet" onClick={() => s.saveDebt({ ...d, closedAt: undefined }, 'Reopened')}><Icon name="RotateCcw" size={15} /> Reopen</button> : <span />}
          {!borrowed && openNow && <button className="btn btn-quiet col-span-2" onClick={() => s.saveDebt({ ...d, closedAt: Date.now() }, 'Marked settled')}><Icon name="Check" size={15} /> Mark settled (forgive the rest)</button>}
          {confirmDelete
            ? <button className="btn btn-danger col-span-2" onClick={() => { setConfirmDelete(false); s.deleteDebt(d.id); onClose(); }}><Icon name="Trash" size={15} /> Delete it and its entries</button>
            : <button className="btn btn-ghost btn-sm col-span-2" onClick={() => setConfirmDelete(true)}>Delete</button>}
        </div>
      </div>
    </Sheet>
  );
}
