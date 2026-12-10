import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Rule } from '../lib/types';
import { CATEGORIES, categoryOf } from '../lib/types';
import { addDays, addMonths, daysInMonth, iso, monthLabel, nice, parse, todayIST, weekday } from '../lib/dates';
import { fmt, parseRupees } from '../lib/money';
import { nextPayday, occurrences, statement } from '../lib/ledger';
import { useStore } from '../store';
import { MoneyInput, CategoryBadge, Icon, Segmented, Sheet, Switch, SectionHead, spring, stagger, useIsDesktop, haptic } from '../components/ui';
import { Ring } from '../components/charts';
import { calendarDues } from '../lib/debts';

const DEBT = '#ff8a3d';
const dot = (e: Ev, on = false) => (e.tone === 'in' ? '#30d158' : e.tone === 'card' ? 'var(--warning)' : e.tone === 'debt' ? DEBT : on ? 'var(--canvas)' : 'var(--g1)');
/** Money in shows as +; lent money coming back counts as in. */
const signed = (e: Ev) => (e.tone === 'in' || e.lent ? e.amount : -e.amount);

interface Ev { date: string; name: string; amount: number; tone: 'in' | 'out' | 'card' | 'debt'; rule?: Rule; cardId?: string; debtId?: string; lent?: boolean; done?: boolean }

export default function Bills() {
  const s = useStore();
  const desktop = useIsDesktop();
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7) + '-01');
  const [sel, setSel] = useState<string | null>(today);
  const [ruleOpen, setRuleOpen] = useState<Rule | 'new' | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const cal = s.settings.holidayCalendar;

  const events = useMemo(() => {
    const from = month, to = iso(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)));
    const out: Ev[] = [];
    for (const r of s.rules) for (const d of occurrences(r, from, to, cal)) out.push({ date: d, name: r.name, amount: r.amount, tone: r.kind === 'income' ? 'in' : 'out', rule: r, done: r.done.includes(d) });
    for (const c of s.accounts.filter((a) => a.kind === 'credit' && !a.archived)) {
      const st = statement(c, s.txns, today);
      for (const due of [st.due, addMonths(st.due, 1)]) if (due >= from && due <= to) out.push({ date: due, name: `${c.name} due`, amount: due === st.due ? st.billed : st.unbilled, tone: 'card', cardId: c.id, done: due === st.due && st.billed === 0 });
      for (const sd of [st.lastStatement, st.nextStatement]) if (sd >= from && sd <= to) out.push({ date: sd, name: `${c.name} statement`, amount: 0, tone: 'card', cardId: c.id, done: sd <= today });
    }
    // Borrowed money to pay back, and lent money due to come back.
    for (const d of calendarDues(s.debts, from, to)) out.push({ date: d.date, name: d.label, amount: d.amount, tone: 'debt', debtId: d.debt.id, lent: d.debt.direction === 'lent', done: d.done });
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [s.rules, s.accounts, s.txns, s.debts, month, cal, today]);

  const payday = nextPayday(s.rules, today, cal);
  const cards = s.accounts.filter((a) => a.kind === 'credit' && !a.archived);
  const y = +month.slice(0, 4), m0 = +month.slice(5, 7) - 1;
  const lead = (weekday(month) + 6) % 7;
  const days = daysInMonth(y, m0);
  const selEvents = events.filter((e) => e.date === sel);
  // Overdue borrow/lend dates stay in the list until they are paid.
  const overdue = useMemo(() => calendarDues(s.debts, '0000-01-01', addDays(today, -1)).filter((d) => !d.done).map((d): Ev => ({ date: d.date, name: d.label, amount: d.amount, tone: 'debt', debtId: d.debt.id, lent: d.debt.direction === 'lent' })), [s.debts, today]);
  const upcoming = [...overdue, ...events.filter((e) => e.date >= today && !e.done && e.amount > 0)].slice(0, 8);

  const calendar = (
    <motion.section {...stagger(1)} className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <button className="btn btn-quiet btn-icon !h-9 !w-9" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><Icon name="ChevronRight" size={16} className="rotate-180" /></button>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={month} className="t-section" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring}>{monthLabel(month.slice(0, 7))}</motion.span>
        </AnimatePresence>
        <button className="btn btn-quiet btn-icon !h-9 !w-9" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><Icon name="ChevronRight" size={16} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="t-label pb-1">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = iso(new Date(Date.UTC(y, m0, i + 1)));
          const ev = events.filter((e) => e.date === d);
          const isPay = ev.some((e) => e.tone === 'in');
          const on = sel === d;
          return (
            <button key={d} onClick={() => { haptic(); setSel(d); }} className="relative flex aspect-square flex-col items-center justify-center rounded-[12px] text-[14px] transition-colors duration-150"
              style={{ background: on ? 'var(--ink)' : isPay ? 'color-mix(in srgb, #30d158 16%, transparent)' : undefined, color: on ? 'var(--canvas)' : d === today ? 'var(--g1)' : undefined, fontWeight: d === today || on ? 700 : 500 }}>
              {i + 1}
              <span className="absolute bottom-1.5 flex gap-0.5">
                {ev.slice(0, 3).map((e, k) => <span key={k} className="h-1 w-1 rounded-full" style={{ background: dot(e, on), opacity: e.done ? 0.4 : 1 }} />)}
              </span>
            </button>
          );
        })}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={sel ?? 'none'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="mt-3 min-h-[44px]">
          {sel && (selEvents.length ? selEvents.map((e, i) => (
            <div key={i} className={`flex items-center justify-between py-1.5 text-[14px] ${e.debtId ? 'cursor-pointer' : ''}`} onClick={e.debtId ? () => { haptic(); s.openDebt(e.debtId!); } : undefined}>
              <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: dot(e) }} />{e.name}{e.done ? <span className="text-ink-3"> · {e.debtId ? 'paid' : 'done'}</span> : null}</span>
              {e.amount > 0 && <span className="tnum font-semibold">{fmt(signed(e), { sign: signed(e) > 0 })}</span>}
            </div>
          )) : <p className="t-caption py-2">{nice(sel)}: nothing scheduled.</p>)}
        </motion.div>
      </AnimatePresence>
    </motion.section>
  );

  const cardBlock = cards.length > 0 && (
    <motion.section {...stagger(2)}>
      <SectionHead title="Credit cards" />
      <div className="flex flex-col gap-3">
        {cards.map((c) => {
          const st = statement(c, s.txns, today);
          const daysLeft = Math.round((parse(st.due).getTime() - parse(today).getTime()) / 86400000);
          return (
            <div key={c.id} className="card p-4">
              <div className="flex items-center gap-3">
                <Ring value={st.utilization} size={54} stroke={6} color={st.utilization > 0.6 ? 'var(--warning)' : undefined}><span className="text-[11px] font-bold">{Math.round(st.utilization * 100)}%</span></Ring>
                <div className="min-w-0 flex-1">
                  <div className="t-section">{c.name} <span className="font-mono text-[12px] text-ink-3">••{c.last4}</span></div>
                  <div className="t-caption">{st.billed > 0 ? `${fmt(st.billed)} due ${daysLeft >= 0 ? `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}` : `${-daysLeft} days ago`} · ${nice(st.due)}` : 'Statement paid'}</div>
                </div>
                <button className="btn btn-primary btn-sm" disabled={st.outstanding === 0} onClick={() => setPay(c.id)}>Pay</button>
              </div>
              <div className="tnum mt-3 grid grid-cols-3 gap-y-2 text-[13px] sm:grid-cols-6">
                {[['Billed', st.billed], ['Unbilled', st.unbilled], ['Outstanding', st.outstanding], ['Minimum', st.minDue], ['Limit', st.limit], ['Available', st.available]].map(([k, v]) => (
                  <div key={k as string}><div className="text-ink-3">{k}</div><div className="font-semibold">{fmt(v as number)}</div></div>
                ))}
              </div>
              <div className="t-caption mt-2">Statement closes on the {c.statementDay}th · next {nice(st.nextStatement)}</div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );

  const rulesBlock = (
    <motion.section {...stagger(3)}>
      <SectionHead title="Repeating" action="Add rule" onAction={() => setRuleOpen('new')} />
      <div className="card p-2">
        {s.rules.map((r) => {
          const next = occurrences(r, today, addMonths(today, 13), cal).find((d) => !r.done.includes(d));
          return (
            <button key={r.id} onClick={() => setRuleOpen(r)} className="row-hover flex w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left">
              <CategoryBadge id={r.category} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{r.name}{r.paused ? ' · paused' : ''}</span>
                <span className="t-caption block truncate">{cadenceText(r)} · {s.accounts.find((a) => a.id === r.accountId)?.name}{next ? ` · next ${nice(next)}` : ''}</span>
              </span>
              <span className={`tnum font-semibold ${r.kind === 'income' ? 'text-success' : ''}`}>{fmt(r.kind === 'income' ? r.amount : -r.amount, { sign: r.kind === 'income' })}</span>
            </button>
          );
        })}
      </div>
    </motion.section>
  );

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <motion.header {...stagger(0)} className="mb-5">
        <h1 className="t-display">Bills</h1>
        <p className="mt-1 text-[15px] text-ink-2">Payday {nice(payday.date)} · {fmt(payday.amount)} lands in {s.accounts.find((a) => a.id === payday.rule?.accountId)?.name ?? 'your salary account'}</p>
      </motion.header>
      {desktop ? (
        <div className="grid grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-8">
          <div className="flex flex-col gap-6">{calendar}<UpcomingList list={upcoming} /></div>
          <div className="flex flex-col gap-6">{cardBlock}{rulesBlock}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">{calendar}<UpcomingList list={upcoming} />{cardBlock}{rulesBlock}</div>
      )}
      <RuleEditor rule={ruleOpen} onClose={() => setRuleOpen(null)} />
      <PayCard id={pay} onClose={() => setPay(null)} />
    </div>
  );
}

function UpcomingList({ list }: { list: Ev[] }) {
  const openDebt = useStore((s) => s.openDebt);
  const today = todayIST();
  if (!list.length) return null;
  return (
    <motion.section {...stagger(2)}>
      <SectionHead title="Coming up" />
      <div className="card p-2">
        {list.map((e, i) => (
          <div key={i} className={`flex items-center gap-3 px-2 py-2 ${e.debtId ? 'row-hover cursor-pointer rounded-[14px]' : ''}`} onClick={e.debtId ? () => { haptic(); openDebt(e.debtId!); } : undefined}>
            <div className="w-12 shrink-0 text-center"><div className="text-[11px] font-semibold uppercase text-ink-3">{parse(e.date).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' })}</div><div className="text-[20px] font-bold leading-none">{+e.date.slice(8)}</div></div>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{e.name}</span>
              {e.debtId && <span className={`t-caption flex items-center gap-1 ${e.date < today ? '!text-error' : ''}`}><span style={{ color: DEBT }}><Icon name="HandCoins" size={12} /></span>{e.date < today ? 'Overdue · ' : ''}{e.lent ? 'Lent' : 'Borrowed'}</span>}
            </span>
            <span className={`tnum font-semibold ${signed(e) > 0 ? 'text-success' : ''}`}>{fmt(signed(e), { sign: signed(e) > 0 })}</span>
          </div>
        ))}
      </div>
    </motion.section>
  );
}

export function cadenceText(r: Rule): string {
  const c = r.cadence;
  if (c.type === 'lastWorkingDay') return 'Last working day';
  if (c.type === 'monthly') return `Every month on the ${c.day}${['th', 'st', 'nd', 'rd'][c.day % 10 > 3 || [11, 12, 13].includes(c.day) ? 0 : c.day % 10]}`;
  if (c.type === 'weekly') return `Every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][c.weekday]}`;
  return `Every year`;
}

export function PayCard({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useStore();
  const c = s.accounts.find((a) => a.id === id);
  const st = c ? statement(c, s.txns, todayIST()) : null;
  const banks = s.accounts.filter((a) => a.kind === 'bank' && !a.archived);
  const [from, setFrom] = useState('');
  const [amt, setAmt] = useState('');
  const [mode, setMode] = useState<'billed' | 'min' | 'all' | 'other'>('billed');
  const [seen, setSeen] = useState<string | null>(null);
  if (id !== seen) { setSeen(id); if (id) { setFrom(banks[0]?.id ?? ''); setMode('billed'); setAmt(''); } }
  if (!c || !st) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const value = mode === 'billed' ? st.billed : mode === 'min' ? st.minDue : mode === 'all' ? st.outstanding : parseRupees(amt) ?? 0;
  return (
    <Sheet open={!!id} onClose={onClose} title={`Pay ${c.name}`}>
      <div className="flex flex-col gap-4">
        <Segmented id="pay" value={mode} onChange={setMode} options={[{ value: 'billed', label: 'Statement' }, { value: 'min', label: 'Minimum' }, { value: 'all', label: 'All' }, { value: 'other', label: 'Other' }]} />
        {mode === 'other' ? <MoneyInput className="field !text-[22px] !h-14 text-center font-semibold" placeholder="₹" value={amt} onValue={setAmt} autoFocus /> : <div className="tnum py-2 text-center text-[44px] font-bold tracking-[-0.04em]">{fmt(value, { exact: true })}</div>}
        <label><span className="t-label">From</span>
          <select className="field mt-1" value={from} onChange={(e) => setFrom(e.target.value)}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <p className="t-caption">Recorded as a transfer from bank to card, so it is not counted as spending again. The reminder then covers only what is still owed.</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-quiet" disabled={!value || !from} onClick={() => { s.addTxn({ id: crypto.randomUUID(), kind: 'transfer', amount: value, accountId: from, toAccountId: c.id, category: 'transfer', merchant: `${c.name} payment`, date: todayIST(), status: 'expected', source: 'manual', createdAt: Date.now() }, 'Payment prepared'); onClose(); }}>Prepare, confirm later</button>
          <button className="btn btn-accent" disabled={!value || !from} onClick={() => { s.addTxn({ id: crypto.randomUUID(), kind: 'transfer', amount: value, accountId: from, toAccountId: c.id, category: 'transfer', merchant: `${c.name} payment`, date: todayIST(), status: 'confirmed', source: 'manual', createdAt: Date.now() }, 'Card paid'); onClose(); }}>Paid</button>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => {
          const v = prompt('Statement correction (₹). Positive adds a charge the bank shows; negative removes one.');
          const p = v ? Math.round(parseFloat(v) * 100) : 0;
          if (!p) return;
          s.addTxn({ id: crypto.randomUUID(), kind: p > 0 ? 'expense' : 'refund', amount: Math.abs(p), accountId: c.id, category: 'other', merchant: 'Statement correction', date: todayIST(), status: 'confirmed', source: 'manual', createdAt: Date.now() }, 'Statement corrected');
          onClose();
        }}>Statement doesn't match? Correct it</button>
      </div>
    </Sheet>
  );
}

function RuleEditor({ rule, onClose }: { rule: Rule | 'new' | null; onClose: () => void }) {
  const s = useStore();
  const today = todayIST();
  const blank = (): Rule => ({ id: crypto.randomUUID(), name: '', kind: 'expense', amount: 0, accountId: s.accounts[0]?.id ?? '', category: 'bills', merchant: '', cadence: { type: 'monthly', day: 1 }, startDate: today, autoConfirm: false, remindDaysBefore: 2, done: [] });
  const [r, setR] = useState<Rule>(blank());
  const [amt, setAmt] = useState('');
  const [override, setOverride] = useState('');
  const [seen, setSeen] = useState<Rule | 'new' | null>(null);
  if (rule !== seen) { setSeen(rule); if (rule) { const v = rule === 'new' ? blank() : rule; setR(v); setAmt(v.amount ? String(v.amount / 100) : ''); setOverride(v.overrides?.[today.slice(0, 7)] ?? ''); } }
  const set = (p: Partial<Rule>) => setR((x) => ({ ...x, ...p }));
  const save = () => {
    const overrides = { ...(r.overrides ?? {}) };
    if (override) overrides[override.slice(0, 7)] = override; else delete overrides[today.slice(0, 7)];
    // A new rule starts today: past dates are not back-filled.
    const done = rule === 'new' ? occurrences({ ...r, done: [] }, r.startDate, addMonths(today, -0), s.settings.holidayCalendar).filter((d) => d < today) : r.done;
    s.upsertRule({ ...r, name: r.name.trim() || r.merchant || 'Rule', merchant: r.merchant || r.name, amount: parseRupees(amt) ?? 0, overrides, done });
    s.showToast('Rule saved');
    onClose();
  };
  const accounts = s.accounts.filter((a) => !a.archived);
  return (
    <Sheet open={!!rule} onClose={onClose} title={rule === 'new' ? 'New repeating entry' : 'Edit repeating entry'}>
      <div className="flex flex-col gap-3">
        <Segmented id="rk" value={r.kind} onChange={(kind) => set({ kind, category: kind === 'income' ? 'salary' : kind === 'transfer' ? 'investment' : r.category })} options={[{ value: 'expense', label: 'Bill' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }]} />
        <input className="field" placeholder="Name, e.g. Rent, Salary, SIP" value={r.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <MoneyInput className="field" placeholder="Amount ₹" value={amt} onValue={setAmt} />
          <select className="field" value={r.category} onChange={(e) => set({ category: e.target.value })}>{CATEGORIES.filter((c) => c.id !== 'debt').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        </div>
        <label><span className="t-label">{r.kind === 'income' ? 'Lands in' : 'Paid from'}</span>
          <select className="field mt-1" value={r.accountId} onChange={(e) => set({ accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        {r.kind === 'transfer' && <label><span className="t-label">To</span>
          <select className="field mt-1" value={r.toAccountId ?? ''} onChange={(e) => set({ toAccountId: e.target.value })}><option value="">Choose…</option>{accounts.filter((a) => a.id !== r.accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        <label><span className="t-label">When</span>
          <select className="field mt-1" value={r.cadence.type === 'monthly' ? `m${r.cadence.day}` : r.cadence.type === 'lastWorkingDay' ? 'lwd' : r.cadence.type === 'weekly' ? `w${r.cadence.weekday}` : 'y'} onChange={(e) => {
            const v = e.target.value;
            set({ cadence: v === 'lwd' ? { type: 'lastWorkingDay' } : v.startsWith('m') ? { type: 'monthly', day: +v.slice(1) } : v.startsWith('w') ? { type: 'weekly', weekday: +v.slice(1) } : { type: 'yearly', month: +today.slice(5, 7), day: +today.slice(8) } });
          }}>
            <option value="lwd">Last working day of the month</option>
            {Array.from({ length: 31 }, (_, i) => <option key={i} value={`m${i + 1}`}>Every month on day {i + 1}</option>)}
            {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={`w${i}`}>Every {d}</option>)}
            <option value="y">Every year (from today's date)</option>
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">Ends (optional)</span><input type="date" className="field mt-1" value={r.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || undefined })} /></label>
          <label><span className="t-label">This month only, move to</span><input type="date" className="field mt-1" value={override} onChange={(e) => setOverride(e.target.value)} /></label>
        </div>
        <div className="card divide-y divide-[var(--hairline)]">
          <div className="flex items-center justify-between gap-3 px-4 py-3"><span><span className="block">Add as confirmed</span><span className="t-caption">Off: shows as Expected until you tick it</span></span><Switch label="Auto confirm" on={r.autoConfirm} onChange={(v) => set({ autoConfirm: v })} /></div>
          <div className="flex items-center justify-between gap-3 px-4 py-3"><span>Paused</span><Switch label="Paused" on={!!r.paused} onChange={(v) => set({ paused: v })} /></div>
          <label className="flex items-center justify-between gap-3 px-4 py-3"><span>Remind days before</span><input className="field !h-9 !w-16 text-center" inputMode="numeric" value={r.remindDaysBefore} onChange={(e) => set({ remindDaysBefore: Number(e.target.value) || 0 })} /></label>
        </div>
        <p className="t-caption">Missed dates are added once when you open the app. Reminders while the app is closed need push notifications, which come later.</p>
        <div className="grid grid-cols-2 gap-2">
          {rule !== 'new' && rule ? <button className="btn btn-danger" onClick={() => { s.deleteRule(r.id); onClose(); }}>Delete</button> : <span />}
          <button className="btn btn-accent" onClick={save} disabled={!amt || (r.kind === 'transfer' && !r.toAccountId)}>Save</button>
        </div>
        {r.category && <span className="sr-only">{categoryOf(r.category).label}</span>}
      </div>
    </Sheet>
  );
}
