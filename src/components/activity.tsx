import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Txn } from '../lib/types';
import { categoryOf } from '../lib/types';
import { fmt } from '../lib/money';
import { longDate, nice, todayIST } from '../lib/dates';
import { useStore } from '../store';
import { CategoryBadge, Icon, Sheet, haptic, spring } from './ui';
import { QuickEntry } from './entry';

export function signedAmount(t: Txn, perspective?: string): { value: number; tone: 'in' | 'out' | 'move' } {
  if (t.kind === 'income' || t.kind === 'refund') return { value: t.amount, tone: 'in' };
  // Borrowing and lending move money but are not income or spending.
  if (t.kind === 'debtIn') return { value: t.amount, tone: 'move' };
  if (t.kind === 'debtOut') return { value: -t.amount, tone: 'move' };
  if (t.kind === 'transfer') {
    if (perspective && t.toAccountId === perspective) return { value: t.amount, tone: 'in' };
    return { value: -t.amount, tone: 'move' };
  }
  return { value: -t.amount, tone: 'out' };
}

export function TxnRow({ t, perspective, onOpen }: { t: Txn; perspective?: string; onOpen?: (t: Txn) => void }) {
  const accounts = useStore((s) => s.accounts);
  const a = accounts.find((x) => x.id === t.accountId);
  const to = accounts.find((x) => x.id === t.toAccountId);
  const s = signedAmount(t, perspective);
  const sub = [t.time, t.kind === 'transfer' ? `${a?.name ?? '?'} → ${to?.name ?? '?'}` : a?.name, t.debt ? (t.debt.dir === 'borrowed' ? 'Borrowed money' : 'Lent money') : null, t.status === 'expected' ? 'Expected' : null].filter(Boolean).join(' · ');
  return (
    <button onClick={() => { haptic(); onOpen?.(t); }} className="row-hover flex w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.99]">
      <CategoryBadge id={t.kind === 'transfer' ? (to?.kind === 'loan' ? 'emi' : 'transfer') : t.category} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold tracking-[-0.01em]">{t.merchant}</span>
        <span className="t-caption block truncate">{sub}</span>
      </span>
      <span className={`tnum text-[15px] font-semibold ${s.tone === 'in' ? 'text-success' : s.tone === 'move' ? 'text-ink-2' : ''} ${t.status === 'expected' ? 'opacity-50' : ''}`}>
        {fmt(s.value, { sign: s.value > 0, exact: true })}
      </span>
    </button>
  );
}

/** Day-grouped list with a sticky day header and the day's net. */
export function TxnList({ txns, perspective, limit, empty }: { txns: Txn[]; perspective?: string; limit?: number; empty?: React.ReactNode }) {
  const [open, setOpen] = useState<Txn | null>(null);
  const sorted = [...txns].sort((a, b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')) || b.createdAt - a.createdAt).slice(0, limit ?? 400);
  if (!sorted.length) return <>{empty}</>;
  const groups: [string, Txn[]][] = [];
  for (const t of sorted) {
    const g = groups[groups.length - 1];
    if (g && g[0] === t.date) g[1].push(t);
    else groups.push([t.date, [t]]);
  }
  const today = todayIST();
  return (
    <div className="flex flex-col gap-4">
      {groups.map(([d, ts], gi) => {
        const out = ts.filter((t) => t.kind === 'expense' && t.status === 'confirmed').reduce((s, t) => s + t.amount, 0);
        return (
          <motion.section key={d} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ ...spring, delay: Math.min(gi, 6) * 0.04 }}>
            <div className="mb-1 flex items-baseline justify-between px-2">
              <span className="t-label">{nice(d, today)}</span>
              {out > 0 && <span className="tnum t-label">{fmt(-out)}</span>}
            </div>
            <div className="flex flex-col">
              <AnimatePresence initial={false}>
                {ts.map((t) => (
                  <motion.div key={t.id} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={spring}>
                    <TxnRow t={t} perspective={perspective} onOpen={setOpen} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.section>
        );
      })}
      <TxnDetail t={open} onClose={() => setOpen(null)} />
    </div>
  );
}

export function TxnDetail({ t, onClose }: { t: Txn | null; onClose: () => void }) {
  const s = useStore();
  const [editing, setEditing] = useState(false);
  const live = t ? s.txns.find((x) => x.id === t.id) ?? t : null;
  const a = s.accounts.find((x) => x.id === live?.accountId);
  const to = s.accounts.find((x) => x.id === live?.toAccountId);
  const refundOf = live?.refundOf ? s.txns.find((x) => x.id === live.refundOf) : undefined;
  const refunds = live ? s.txns.filter((x) => x.refundOf === live.id) : [];
  const refund = () => {
    if (!live) return;
    const left = live.amount - refunds.reduce((n, r) => n + r.amount, 0);
    const v = prompt(`Refund how much? Up to ${fmt(left, { exact: true })}`, String(left / 100));
    const p = v ? Math.round(parseFloat(v) * 100) : 0;
    if (!p || p > left) return;
    s.addTxn({ id: crypto.randomUUID(), kind: 'refund', amount: p, accountId: live.accountId, category: live.category, merchant: `${live.merchant} refund`, date: todayIST(), status: 'confirmed', source: 'manual', refundOf: live.id, createdAt: Date.now() }, 'Refund recorded');
    onClose();
  };
  return (
    <>
      <Sheet open={!!live && !editing} onClose={onClose} title={live?.merchant}>
        {live && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <CategoryBadge id={live.category} size={52} />
              <div>
                <div className="tnum text-[32px] font-bold tracking-[-0.03em]">{fmt(signedAmount(live).value, { exact: true, sign: signedAmount(live).value > 0 })}</div>
                <div className="t-caption">{longDate(live.date)}{live.time ? ` · ${live.time}` : ''}</div>
              </div>
            </div>
            <dl className="card divide-y divide-[var(--hairline)] text-[14.5px]">
              {[
                ['Type', live.debt ? (live.debt.dir === 'borrowed' ? (live.debt.role === 'principal' ? 'Borrowed' : 'Repayment') : (live.debt.role === 'principal' ? 'Lent' : 'Money back')) : live.kind[0].toUpperCase() + live.kind.slice(1)],
                [live.kind === 'transfer' ? 'From' : 'Account', a?.name ?? 'Unknown'],
                ...(to ? [['To', to.name]] : []),
                ['Category', categoryOf(live.category).label],
                ['Status', live.status === 'expected' ? 'Expected, not confirmed yet' : 'Confirmed'],
                ['Source', { manual: 'Typed', ai: 'AI entry', rule: 'Repeating rule', import: 'CSV import', sms: 'Bank alert', receipt: 'Receipt' }[live.source]],
                ...(live.interest && live.debt ? [['Interest and fees', fmt(live.interest, { exact: true })]] : []),
                ...(refundOf ? [['Refund of', `${refundOf.merchant} · ${nice(refundOf.date)}`]] : []),
                ...(refunds.length ? [['Refunded', fmt(refunds.reduce((n, r) => n + r.amount, 0), { exact: true })]] : []),
                ...(live.note ? [['Note', live.note]] : []),
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-3"><dt className="text-ink-2">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
              ))}
            </dl>
            {live.refs?.length ? <p className="t-caption rounded-[12px] bg-fill-1 px-3 py-2 font-mono text-[11.5px]">{live.refs[0]}</p> : null}
            {live.debt ? (
              <div className="flex flex-col gap-2">
                <p className="t-caption">{live.debt.dir === 'borrowed' ? 'Borrowed money is not counted in Safe to spend or net worth.' : 'Lent money still counts in your net worth until it comes back.'} Change it from Borrow.</p>
                <button className="btn btn-accent" onClick={() => { onClose(); s.openDebt(live.debt!.id); }}><Icon name="HandCoins" size={16} /> Open in Borrow</button>
              </div>
            ) : (
            <div className="grid grid-cols-2 gap-2">
              {live.status === 'expected' && <button className="btn btn-accent col-span-2" onClick={() => { s.confirmTxn(live.id); onClose(); }}><Icon name="Check" size={16} /> Confirm it cleared</button>}
              <button className="btn btn-quiet" onClick={() => setEditing(true)}><Icon name="Pencil" size={15} /> Edit</button>
              {live.kind === 'expense' ? <button className="btn btn-quiet" onClick={refund}><Icon name="Undo2" size={15} /> Refund</button> : <span />}
              <button className="btn btn-danger col-span-2" onClick={() => { s.deleteTxn(live.id); onClose(); }}><Icon name="Trash" size={15} /> Delete</button>
            </div>
            )}
          </div>
        )}
      </Sheet>
      <QuickEntry open={editing} edit={live ?? undefined} onClose={() => { setEditing(false); onClose(); }} />
    </>
  );
}
