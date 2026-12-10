import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useStore } from '../store';
import { fmt } from '../lib/money';
import { nice, todayIST } from '../lib/dates';
import { debtReminders, isOpen, nextDue, outstanding, paidOf, totals, whenText, type Debt, type DebtDirection } from '../lib/debts';
import { DebtAvatar, DebtDetail, DebtEditor, RepaySheet, planText } from '../components/debt';
import { Empty, Icon, Segmented, haptic, stagger, useIsDesktop } from '../components/ui';

/* Borrow and lend: what you owe people and apps (Slice, a friend), and what people owe you.
   Dues show on Today and in the Bills calendar. Borrowed money never counts as yours in
   Safe to spend or net worth. */

export default function Borrow() {
  const s = useStore();
  const desktop = useIsDesktop();
  const today = todayIST();
  const [side, setSide] = useState<DebtDirection>(() => (s.debts.some((d) => d.direction === 'borrowed' && isOpen(d)) || !s.debts.some((d) => d.direction === 'lent' && isOpen(d)) ? 'borrowed' : 'lent'));
  const [adding, setAdding] = useState<DebtDirection | null>(null);
  const [editing, setEditing] = useState<Debt | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);

  // Opened from Today, Bills or an entry: show that record straight away.
  useEffect(() => {
    if (!s.focusDebt) return;
    const d = s.debts.find((x) => x.id === s.focusDebt);
    if (d) { setSide(d.direction); setViewing(d.id); }
    s.openDebt(null);
  }, [s.focusDebt]); // eslint-disable-line react-hooks/exhaustive-deps

  const t = useMemo(() => totals(s.debts), [s.debts]);
  const reminders = useMemo(() => debtReminders(s.debts, today), [s.debts, today]);
  const list = s.debts.filter((d) => d.direction === side);
  const open = list.filter(isOpen).sort((a, b) => (nextDate(a) ?? '9999').localeCompare(nextDate(b) ?? '9999') || b.createdAt - a.createdAt);
  const settled = list.filter((d) => !isOpen(d)).sort((a, b) => b.createdAt - a.createdAt);
  const count = (dir: DebtDirection) => s.debts.filter((d) => d.direction === dir && isOpen(d)).length;

  const summary = (
    <motion.section {...stagger(1)} className="card p-5">
      <div className="grid grid-cols-2 gap-4">
        <button className="text-left" onClick={() => { haptic(); setSide('borrowed'); }}>
          <div className="t-label">You owe</div>
          <div className="tnum text-[32px] font-bold leading-tight tracking-[-0.04em]" style={{ color: t.owe ? 'var(--error)' : undefined }} data-testid="total-owe">{fmt(t.owe)}</div>
          <div className="t-caption">{count('borrowed')} open</div>
        </button>
        <button className="text-left" onClick={() => { haptic(); setSide('lent'); }}>
          <div className="t-label">Owed to you</div>
          <div className="tnum text-[32px] font-bold leading-tight tracking-[-0.04em]" style={{ color: t.owed ? 'var(--success)' : undefined }} data-testid="total-owed">{fmt(t.owed)}</div>
          <div className="t-caption">{count('lent')} open</div>
        </button>
      </div>
      <p className="t-caption mt-4 flex gap-2 rounded-[12px] bg-fill-1 px-3 py-2"><Icon name="Info" size={14} className="mt-0.5 shrink-0" />Kept apart from your own money: borrowed cash is not counted in Safe to spend or net worth, and repaying it does not lower Safe to spend.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn btn-accent h-[48px]" onClick={() => { haptic(); setAdding('borrowed'); }}><Icon name="ArrowDownLeft" size={17} /> I borrowed</button>
        <button className="btn btn-quiet h-[48px]" onClick={() => { haptic(); setAdding('lent'); }}><Icon name="ArrowUpRight" size={17} /> I lent</button>
      </div>
    </motion.section>
  );

  const nudges = reminders.length > 0 && (
    <motion.section {...stagger(2)} className="flex flex-col gap-2">
      {reminders.map((r) => (
        <div key={r.debt.id} className="card flex items-center gap-3 p-3 pl-4" style={{ outlineColor: `color-mix(in srgb, var(${r.days < 0 ? '--error' : '--warning'}) 45%, transparent)` }}>
          <Icon name={r.days < 0 ? 'CircleAlert' : 'BellRing'} size={18} className={r.days < 0 ? 'text-error' : 'text-[var(--warning)]'} />
          <button className="min-w-0 flex-1 text-left" onClick={() => setViewing(r.debt.id)}>
            <div className="truncate text-[14.5px] font-semibold">{r.label} {whenText(r.date, today)}</div>
            <div className="t-caption">{fmt(r.amount)} · {nice(r.date, today)}</div>
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => { haptic(); setPaying(r.debt.id); }}>{r.debt.direction === 'borrowed' ? 'Pay' : 'Got it'}</button>
        </div>
      ))}
    </motion.section>
  );

  const listBlock = (
    <motion.section {...stagger(3)}>
      <Segmented id="borrow-side" value={side} onChange={setSide} options={[{ value: 'borrowed', label: `I owe${count('borrowed') ? ` (${count('borrowed')})` : ''}` }, { value: 'lent', label: `Owed to me${count('lent') ? ` (${count('lent')})` : ''}` }]} />
      <div className="mt-3 flex flex-col gap-2">
        {open.length === 0 && (
          <Empty
            icon={side === 'borrowed' ? 'HandCoins' : 'Handshake'}
            title={side === 'borrowed' ? 'You owe nobody' : 'Nobody owes you'}
            body={side === 'borrowed' ? 'Borrowed from a friend or an app like Slice? Add it to get reminders before each due date.' : 'Lent money to someone? Add it so you remember, and send a friendly reminder when it is due.'}
            action={<button className="btn btn-quiet" onClick={() => setAdding(side)}><Icon name="Plus" size={16} /> {side === 'borrowed' ? 'Add borrowing' : 'Add lending'}</button>}
          />
        )}
        {open.map((d) => <DebtRow key={d.id} d={d} today={today} onOpen={() => { haptic(); setViewing(d.id); }} />)}
      </div>
      {settled.length > 0 && (
        <div className="mt-5">
          <button className="mb-2 flex items-center gap-1 px-1 text-[14px] font-medium text-ink-2" onClick={() => setShowSettled((v) => !v)}>
            <Icon name="ChevronRight" size={15} className={`transition-transform ${showSettled ? 'rotate-90' : ''}`} /> Settled ({settled.length})
          </button>
          {showSettled && <div className="flex flex-col gap-2">{settled.map((d) => <DebtRow key={d.id} d={d} today={today} onOpen={() => setViewing(d.id)} />)}</div>}
        </div>
      )}
    </motion.section>
  );

  return (
    <div className="mx-auto w-full max-w-[1080px]">
      <motion.header {...stagger(0)} className="mb-5">
        <h1 className="t-display">Borrow</h1>
        <p className="mt-1 text-[15px] text-ink-2">Money you borrowed or lent, with every due date on your calendar.</p>
      </motion.header>
      {desktop ? (
        <div className="grid grid-cols-[minmax(0,400px)_minmax(0,1fr)] gap-8">
          <div className="flex flex-col gap-5">{summary}{nudges}</div>
          <div>{listBlock}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">{summary}{nudges}{listBlock}</div>
      )}
      <DebtEditor debt={editing} direction={editing ? null : adding} onClose={() => { setAdding(null); setEditing(null); }} onSaved={(d) => setSide(d.direction)} />
      <DebtDetail id={viewing} onClose={() => setViewing(null)} onEdit={(d) => { setViewing(null); setEditing(d); }} onPay={(id) => { setViewing(null); setPaying(id); }} />
      <RepaySheet id={paying} onClose={() => setPaying(null)} />
    </div>
  );
}

const nextDate = (d: Debt) => nextDue(d)?.date;

function DebtRow({ d, today, onOpen }: { d: Debt; today: string; onOpen: () => void }) {
  const open = isOpen(d);
  const paid = paidOf(d);
  const caption = planText(d, today);
  const late = /overdue/.test(caption);
  return (
    <button className="card flex w-full flex-col gap-2.5 p-3.5 text-left" onClick={onOpen} aria-label={`${d.who}, ${fmt(open ? outstanding(d) : d.total)}`}>
      <span className="flex w-full items-center gap-3">
        <DebtAvatar d={d} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{d.who}{d.note ? <span className="font-normal text-ink-3"> · {d.note}</span> : null}</span>
          <span className={`t-caption block truncate ${late && open ? '!text-error' : ''}`}>{caption}</span>
        </span>
        <span className="text-right">
          <span className={`tnum block font-semibold ${open ? '' : 'text-ink-3'}`}>{fmt(open ? outstanding(d) : d.total)}</span>
          <span className="t-caption block">{open ? 'left' : 'total'}</span>
        </span>
      </span>
      {open && paid > 0 && <span className="block h-1.5 w-full overflow-hidden rounded-full bg-fill-1"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, (paid / d.total) * 100)}%`, background: 'var(--grad)' }} /></span>}
    </button>
  );
}
