import { useState } from 'react';
import { motion } from 'motion/react';
import type { AccountKind } from '../lib/types';
import { parseRupees, fmt } from '../lib/money';
import { nice, todayIST } from '../lib/dates';
import { nextPayday } from '../lib/ledger';
import { useStore } from '../store';
import { AccountEditor } from '../screens/Accounts';
import { MoneyInput, Icon, Sheet, haptic, stagger } from './ui';

/** First run: three steps to a real "safe to spend" number. */
export function Setup() {
  const s = useStore();
  const [adding, setAdding] = useState<AccountKind | null>(null);
  const [salary, setSalary] = useState(false);
  const banks = s.accounts.filter((a) => a.kind === 'bank' && !a.archived);
  const cards = s.accounts.filter((a) => a.kind === 'credit' && !a.archived);
  const hasSalary = s.rules.some((r) => r.category === 'salary' && !r.paused);
  const steps = [
    { done: banks.length > 0, icon: 'Landmark', title: 'Add your bank account', body: banks.length ? banks.map((b) => b.name).join(', ') : 'Balance, debit card and UPI apps', cta: banks.length ? 'Add another' : 'Add bank', go: () => setAdding('bank') },
    { done: cards.length > 0, icon: 'CreditCard', title: 'Add your credit cards', body: cards.length ? cards.map((c) => c.name).join(', ') : 'Limit, bill date, due date and a reminder. Skip if you have none.', cta: cards.length ? 'Add another' : 'Add card', go: () => setAdding('credit') },
    { done: hasSalary, icon: 'BadgeIndianRupee', title: 'Tell it about your salary', body: hasSalary ? 'Arrives on the last working day' : 'So it knows how many days the money must last', cta: hasSalary ? 'Change' : 'Add salary', go: () => setSalary(true), off: !banks.length },
  ];
  const left = steps.filter((x) => !x.done).length;
  return (
    <div className="mx-auto w-full max-w-[640px]">
      <motion.header {...stagger(0)} className="pt-6">
        <p className="text-[15px] font-medium text-ink-2">Welcome{s.settings.userName ? `, ${s.settings.userName}` : ''}</p>
        <h1 className="silk-text mt-1 text-[44px] font-bold leading-[1.02] tracking-[-0.045em]">Let's set up<br />your money.</h1>
        <p className="mt-3 text-[15.5px] text-ink-2">Three quick steps and Today shows what you can safely spend each day until payday.</p>
      </motion.header>
      <div className="mt-8 flex flex-col gap-3">
        {steps.map((x, i) => (
          <motion.div key={x.title} {...stagger(i + 1)} className={`card flex items-center gap-4 p-4 ${x.off ? 'opacity-50' : ''}`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full" style={{ background: x.done ? 'color-mix(in srgb, var(--success) 22%, transparent)' : 'var(--fill-1)', color: x.done ? 'var(--success)' : 'var(--ink)' }}>
              <Icon name={x.done ? 'Check' : x.icon} size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="t-label">Step {i + 1}</div>
              <div className="text-[16px] font-semibold">{x.title}</div>
              <div className="t-caption truncate">{x.body}</div>
            </div>
            <button className={`btn btn-sm ${x.done ? 'btn-quiet' : 'btn-primary'}`} disabled={x.off} onClick={() => { haptic(); x.go(); }}>{x.cta}</button>
          </motion.div>
        ))}
      </div>
      {banks.length > 0 && (
        <motion.button {...stagger(5)} className="btn btn-accent mt-6 h-[52px] w-full text-[16px]" onClick={() => s.setSettings({ setupDone: true })}>
          {left ? 'Skip the rest for now' : 'Show my day'} <Icon name="ArrowRight" size={17} />
        </motion.button>
      )}
      <AccountEditor open={!!adding} kind={adding ?? 'bank'} onClose={() => setAdding(null)} />
      <SalarySheet open={salary} onClose={() => setSalary(false)} />
    </div>
  );
}

export function SalarySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore();
  const banks = s.accounts.filter((a) => a.kind === 'bank' && !a.archived);
  const current = s.rules.find((r) => r.category === 'salary');
  const [amount, setAmount] = useState(current ? String(current.amount / 100) : '');
  const [bank, setBank] = useState(current?.accountId ?? banks[0]?.id ?? '');
  const [seen, setSeen] = useState(open);
  if (open !== seen) { setSeen(open); if (open) { setAmount(current ? String(current.amount / 100) : ''); setBank(current?.accountId ?? banks[0]?.id ?? ''); } }
  const value = parseRupees(amount) ?? 0;
  const save = () => {
    if (!value || !bank) return;
    s.upsertRule({ id: current?.id ?? 'salary', name: 'Salary', kind: 'income', amount: value, accountId: bank, category: 'salary', merchant: 'Salary', cadence: { type: 'lastWorkingDay' }, startDate: todayIST(), autoConfirm: true, remindDaysBefore: 0, done: current?.done ?? [] });
    s.showToast('Salary saved');
    onClose();
  };
  const preview = nextPayday([{ id: 'p', name: 'Salary', kind: 'income', amount: value, accountId: bank, category: 'salary', merchant: 'Salary', cadence: { type: 'lastWorkingDay' }, startDate: todayIST(), autoConfirm: true, remindDaysBefore: 0, done: [] }], todayIST(), s.settings.holidayCalendar);
  return (
    <Sheet open={open} onClose={onClose} title="Salary">
      <div className="flex flex-col gap-3">
        <label><span className="t-label">Take-home pay each month (₹)</span><MoneyInput aria-label="Salary amount" className="field mt-1" placeholder="e.g. 85,000" value={amount} onValue={setAmount} /></label>
        <label><span className="t-label">Arrives in</span>
          <select aria-label="Salary account" className="field mt-1" value={bank} onChange={(e) => setBank(e.target.value)}>
            {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <p className="t-caption">Arrives on the last working day of each month (weekends and {s.settings.holidayCalendar === 'india' ? 'Indian' : 'Swiss'} holidays skipped). Next: {nice(preview.date)}{value ? `, ${fmt(value)}` : ''}. You can move a single month in Bills.</p>
        <button className="btn btn-accent h-[50px]" disabled={!value || !bank} onClick={save}>Save salary</button>
      </div>
    </Sheet>
  );
}
