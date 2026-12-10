import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Txn } from '../lib/types';
import { CATEGORIES, categoryOf } from '../lib/types';
import { addDays, addMonths, MONTH_LOOKUP, monthDay, monthLabel, nice, parse, todayIST, ym } from '../lib/dates';
import { fmt, parseRupees } from '../lib/money';
import { allowance, byCategory, forecast, monthRange, nextPayday, spendingIn, statement } from '../lib/ledger';
import { aiPlanQuestion, AiUnavailable, aiOn, type QueryPlan } from '../lib/ai';
import { useStore } from '../store';
import { Donut, FlowBars, RunwayChart } from '../components/charts';
import { TxnList } from '../components/activity';
import { MoneyInput, CategoryBadge, Icon, Money, Segmented, SectionHead, Sheet, spring, stagger, useIsDesktop, haptic } from '../components/ui';

type Period = 'salary' | 'month' | 'statement';

export default function Insights() {
  const s = useStore();
  const desktop = useIsDesktop();
  const today = todayIST();
  const cal = s.settings.holidayCalendar;
  const [period, setPeriod] = useState<Period>('salary');
  const [offset, setOffset] = useState(0);
  const [budgetEdit, setBudgetEdit] = useState(false);

  const [from, to] = useMemo(() => {
    if (period === 'month') return monthRange(addMonths(today, offset));
    if (period === 'statement') {
      const card = s.accounts.find((a) => a.kind === 'credit');
      const st = card ? statement(card, s.txns, addMonths(today, offset)) : null;
      return st ? [addDays(st.lastStatement, 1), st.nextStatement] as [string, string] : monthRange(today);
    }
    // Salary cycle: from the last payday up to the day before the next one.
    const ref = addMonths(today, offset);
    const next = nextPayday(s.rules, ref, cal).date;
    const prev = nextPayday(s.rules, addDays(addMonths(next, -1), -3), cal).date;
    return [prev, addDays(next, -1)] as [string, string];
  }, [period, offset, s.accounts, s.txns, s.rules, cal, today]);

  const cats = useMemo(() => byCategory(s.txns, from, to), [s.txns, from, to]);
  const total = cats.reduce((n, [, v]) => n + v, 0);
  const prevLen = Math.max(1, Math.round((parse(to).getTime() - parse(from).getTime()) / 86400000) + 1);
  const prevCats = useMemo(() => new Map(byCategory(s.txns, addDays(from, -prevLen), addDays(from, -1))), [s.txns, from, prevLen]);
  const income = s.txns.filter((t) => t.status === 'confirmed' && t.kind === 'income' && t.date >= from && t.date <= to).reduce((n, t) => n + t.amount, 0);

  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const m = addMonths(today, i - 5);
    const [a, b] = monthRange(m);
    return { label: parse(m).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }), inflow: s.txns.filter((t) => t.status === 'confirmed' && t.kind === 'income' && t.date >= a && t.date <= b).reduce((n, t) => n + t.amount, 0), outflow: spendingIn(s.txns, a, b) };
  }), [s.txns, today]);

  // Monthly report: each observation shows its numbers and the comparison period.
  const notes = useMemo(() => {
    const out: { icon: string; tone: string; text: string }[] = [];
    for (const [k, v] of cats.slice(0, 6)) {
      const p = prevCats.get(k) ?? 0;
      if (p > 0 && v > p * 1.3 && v - p > 50000) out.push({ icon: 'TrendingUp', tone: 'var(--warning)', text: `${categoryOf(k).label} is ${fmt(v)}, up ${Math.round((v / p - 1) * 100)}% from ${fmt(p)} in the ${prevLen} days before.` });
      if (p > 0 && v < p * 0.7 && p - v > 50000) out.push({ icon: 'TrendingUp', tone: 'var(--success)', text: `${categoryOf(k).label} is down to ${fmt(v)} from ${fmt(p)}. Nice.` });
    }
    const subs = s.rules.filter((r) => r.category === 'subscriptions' && !r.paused);
    if (subs.length) out.push({ icon: 'Repeat', tone: 'var(--info)', text: `${subs.length} subscription${subs.length > 1 ? 's' : ''} cost ${fmt(subs.reduce((n, r) => n + r.amount, 0))} a month: ${subs.map((r) => r.name).join(', ')}. Still using them?` });
    const fc = forecast(s.accounts, s.txns, s.rules, s.settings, today);
    out.push({ icon: 'Wallet', tone: fc.low.value < 0 ? 'var(--error)' : 'var(--g1)', text: `Cash is projected to bottom out at ${fmt(fc.low.value)} on ${nice(fc.low.date)}, before payday on ${nice(fc.allowance.payday)}.` });
    const big = s.txns.filter((t) => t.kind === 'expense' && t.status === 'confirmed' && t.date >= from && t.date <= to).sort((a, b) => b.amount - a.amount)[0];
    if (big) out.push({ icon: 'Receipt', tone: 'var(--ink-2)', text: `Biggest single spend: ${big.merchant}, ${fmt(big.amount)} on ${nice(big.date)}.` });
    return out;
  }, [cats, prevCats, prevLen, s.rules, s.accounts, s.txns, s.settings, today, from, to]);

  const [exporting, setExporting] = useState(false);
  const exportPdf = async () => {
    setExporting(true);
    try {
      const { exportLedgerPdf } = await import('../lib/pdf');
      await exportLedgerPdf({ accounts: s.accounts, txns: s.txns, name: s.user?.name, today, from, to });
    } catch { s.showToast('Could not make the PDF. Try again.'); }
    setExporting(false);
  };

  const label = period === 'month' ? monthLabel(ym(from)) : `${nice(from)} – ${nice(to)}`;
  const cards = s.accounts.filter((a) => a.kind === 'credit' && !a.archived);

  const head = (
    <motion.div {...stagger(1)} className="mb-6 flex flex-col gap-3 md:flex-row md:items-center">
      <div className="md:w-[360px]"><Segmented id="period" value={period} onChange={(p) => { setPeriod(p); setOffset(0); }} options={[{ value: 'salary', label: 'Salary cycle' }, { value: 'month', label: 'Month' }, { value: 'statement', label: 'Card cycle' }]} /></div>
      <div className="flex items-center gap-2">
        <button className="btn btn-quiet btn-icon !h-9 !w-9" onClick={() => setOffset((o) => o - 1)} aria-label="Earlier"><Icon name="ChevronRight" size={16} className="rotate-180" /></button>
        <span className="min-w-[150px] text-center text-[14px] font-semibold">{label}</span>
        <button className="btn btn-quiet btn-icon !h-9 !w-9" disabled={offset >= 0} onClick={() => setOffset((o) => o + 1)} aria-label="Later"><Icon name="ChevronRight" size={16} /></button>
      </div>
      <span className="flex-1" />
      <div className="no-print flex gap-2">
        <button className="btn btn-quiet btn-sm" disabled={exporting} onClick={exportPdf}><Icon name="FileDown" size={14} /> {exporting ? 'Making…' : 'PDF'}</button>
        <button className="btn btn-quiet btn-sm" onClick={() => window.print()}><Icon name="FileText" size={14} /> PDF summary</button>
      </div>
    </motion.div>
  );

  const left = (
    <>
      <motion.section {...stagger(2)} className="card p-5">
        <div className="mb-4 grid grid-cols-3 gap-3">
          <div><div className="t-label">Spent</div><Money value={total} className="t-stat block truncate !text-[22px] md:!text-[28px]" /></div>
          <div><div className="t-label">Came in</div><Money value={income} className="t-stat block truncate !text-[22px] md:!text-[28px] text-success" /></div>
          <div><div className="t-label">Kept</div><Money value={income - total} className="t-stat block truncate !text-[22px] md:!text-[28px]" /></div>
        </div>
        {cats.length ? <Donut data={cats} total={total} /> : <p className="t-caption py-8 text-center">No spending in this period.</p>}
      </motion.section>
      <motion.section {...stagger(3)}>
        <SectionHead title="Budgets" action="Edit" onAction={() => setBudgetEdit(true)} />
        <div className="card flex flex-col gap-4 p-4">
          {s.budgets.map((b) => {
            const spent = cats.find(([k]) => k === b.category)?.[1] ?? 0;
            const r = spent / b.limit;
            return (
              <div key={b.id} className="flex items-center gap-3">
                <CategoryBadge id={b.category} size={36} />
                <div className="flex-1">
                  <div className="mb-1 flex justify-between text-[14px]"><span className="font-medium">{categoryOf(b.category).label}</span><span className="tnum text-ink-2"><span className="font-semibold text-ink">{fmt(spent)}</span> / {fmt(b.limit)}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-fill-1"><motion.div className="h-full rounded-full" style={{ background: r > 1 ? 'var(--error)' : r > 0.85 ? 'var(--warning)' : 'var(--grad)' }} initial={{ width: 0 }} animate={{ width: `${Math.min(100, r * 100)}%` }} transition={{ ...spring, duration: 0.8 }} /></div>
                </div>
              </div>
            );
          })}
          {!s.budgets.length && <p className="t-caption">No budgets yet.</p>}
        </div>
      </motion.section>
    </>
  );

  const right = (
    <>
      <motion.section {...stagger(4)}><Ask /></motion.section>
      <motion.section {...stagger(5)}>
        <SectionHead title="What stands out" />
        <div className="card flex flex-col gap-3 p-4">
          {notes.map((n, i) => (
            <div key={i} className="flex gap-3 text-[14.5px]"><span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${n.tone} 18%, transparent)`, color: n.tone }}><Icon name={n.icon} size={14} /></span><span className="leading-snug">{n.text}</span></div>
          ))}
        </div>
      </motion.section>
      <motion.section {...stagger(6)} className="card p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="t-section">In and out, 6 months</h2><span className="t-caption flex items-center gap-3"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#22c55e]" />In</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: 'var(--g2)' }} />Spent</span></span></div>
        <FlowBars months={months} />
      </motion.section>
      {cards.length > 0 && (
        <motion.section {...stagger(7)} className="card p-4">
          <h2 className="t-section mb-3">Credit used</h2>
          {cards.map((c) => { const st = statement(c, s.txns, today); return (
            <div key={c.id} className="mb-3 last:mb-0">
              <div className="mb-1 flex justify-between text-[14px]"><span>{c.name}</span><span className="tnum text-ink-2">{fmt(st.outstanding)} of {fmt(st.limit)}</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-fill-1"><motion.div className="h-full rounded-full" style={{ background: st.utilization > 0.3 ? 'var(--warning)' : 'var(--grad)' }} initial={{ width: 0 }} animate={{ width: `${st.utilization * 100}%` }} transition={{ ...spring, duration: 0.8 }} /></div>
            </div>
          ); })}
          <p className="t-caption mt-2">Keeping use under 30% of the limit helps your credit score.</p>
        </motion.section>
      )}
    </>
  );

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <motion.header {...stagger(0)} className="mb-5"><h1 className="t-display">Insights</h1></motion.header>
      {head}
      {desktop ? (
        <div className="grid grid-cols-2 gap-8"><div className="flex flex-col gap-6">{left}</div><div className="flex flex-col gap-6">{right}</div></div>
      ) : <div className="flex flex-col gap-6">{left}{right}</div>}
      <BudgetEditor open={budgetEdit} onClose={() => setBudgetEdit(false)} />
    </div>
  );
}

/* ---------------- Ask: questions + affordability simulator ---------------- */

function localPlan(q: string, today: string): QueryPlan {
  const t = q.toLowerCase();
  const amount = t.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?\s*(?:k|l)?)/i);
  if (/can i (buy|afford|spend)|afford/.test(t)) return { type: 'afford', amountRupees: amount ? (parseRupees(amount[1]) ?? 0) / 100 : undefined, label: q.replace(/^.*?(buy|afford)\s*/i, '').replace(/\?$/, '') };
  const cat = CATEGORIES.find((c) => t.includes(c.label.toLowerCase()) || t.includes(c.id));
  let month: string | undefined;
  if (/last month/.test(t)) month = ym(addMonths(today, -1));
  else if (/this month/.test(t)) month = ym(today);
  else for (const [name, m] of Object.entries(MONTH_LOOKUP)) if (new RegExp(`\\b${name}\\b`).test(t)) { const y = +today.slice(0, 4); month = `${m + 1 > +today.slice(5, 7) ? y - 1 : y}-${String(m + 1).padStart(2, '0')}`; break; }
  const accountKind = /credit|card/.test(t) ? 'credit' : /cash/.test(t) ? 'cash' : /bank|upi|debit/.test(t) ? 'bank' : 'any';
  return { type: 'spend', category: cat?.id, accountKind, month: month ?? ym(today) };
}

function Ask() {
  const s = useStore();
  const today = todayIST();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [ans, setAns] = useState<{ title: string; value?: number; txns?: Txn[]; plan?: QueryPlan; note?: string } | null>(null);
  const [sim, setSim] = useState<{ name: string; amount: string; date: string; account: string } | null>(null);

  const run = async (question = q) => {
    if (!question.trim()) return;
    setBusy(true); setAns(null); setSim(null);
    let plan = localPlan(question, today);
    let note: string | undefined;
    if (aiOn(s.settings)) {
      try { plan = await aiPlanQuestion(question, s.accounts, s.settings); s.countAi(); }
      catch (e) { note = e instanceof AiUnavailable ? e.message : 'AI did not answer, so this was read on the device.'; }
    }
    setBusy(false);
    if (plan.type === 'afford') {
      setSim({ name: plan.label || 'Purchase', amount: plan.amountRupees ? String(plan.amountRupees) : '', date: today, account: s.accounts.find((a) => a.kind === 'bank')?.id ?? '' });
      return;
    }
    const [f, t] = plan.from && plan.to ? [plan.from, plan.to] : monthRange((plan.month ?? ym(today)) + '-01');
    const kindOk = (id: string) => { const a = s.accounts.find((x) => x.id === id); return !plan.accountKind || plan.accountKind === 'any' || (plan.accountKind === 'bank' ? a?.kind === 'bank' : a?.kind === plan.accountKind); };
    const match = (x: Txn) => (!plan.category || x.category === plan.category) && kindOk(x.accountId) && (!plan.accountId || x.accountId === plan.accountId);
    const value = spendingIn(s.txns, f, t, match);
    const txns = s.txns.filter((x) => x.status === 'confirmed' && (x.kind === 'expense' || x.kind === 'refund') && x.date >= f && x.date <= t && match(x));
    const what = [plan.category ? categoryOf(plan.category).label.toLowerCase() : 'everything', plan.accountKind && plan.accountKind !== 'any' ? `on ${plan.accountKind === 'credit' ? 'credit cards' : plan.accountKind}` : ''].filter(Boolean).join(' ');
    setAns({ title: `Spent on ${what}, ${plan.month ? monthLabel(plan.month) : `${nice(f)} – ${nice(t)}`}`, value, txns, plan, note });
  };

  const examples = ['What did I spend on food on credit in November?', 'Can I buy ₹3,000 shoes before payday?', 'Transport this month'];
  return (
    <div className="card overflow-hidden p-4">
      <div className="mb-3 flex items-center gap-2"><span className="grad grid h-7 w-7 place-items-center rounded-full"><Icon name="Sparkles" size={14} /></span><h2 className="t-section">Ask about your money</h2></div>
      <form onSubmit={(e) => { e.preventDefault(); run(); }} className="relative">
        <input className="field !pr-12" placeholder="Ask anything, or “can I afford…”" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" disabled={busy || !q.trim()} className="btn btn-accent btn-icon absolute right-1.5 top-1.5 !h-[34px] !w-[34px]" aria-label="Ask">
          {busy ? <motion.span animate={{ opacity: [1, 0.35, 1] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}><Icon name="Sparkles" size={15} /></motion.span> : <Icon name="Send" size={15} />}
        </button>
      </form>
      {!ans && !sim && <div className="mt-3 flex flex-wrap gap-2">{examples.map((x) => <button key={x} className="chip" onClick={() => { setQ(x); run(x); }}>{x}</button>)}</div>}
      <AnimatePresence mode="wait">
        {ans && (
          <motion.div key="a" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring} className="mt-4">
            <div className="t-caption">{ans.title}</div>
            <Money value={ans.value ?? 0} className="t-display block" />
            <div className="t-caption mb-2">{ans.txns?.length ?? 0} entries · worked out from your ledger{ans.note ? ` · ${ans.note}` : ''}</div>
            <div className="max-h-[280px] overflow-y-auto"><TxnList txns={ans.txns ?? []} limit={40} /></div>
          </motion.div>
        )}
        {sim && <Simulator key="s" sim={sim} setSim={setSim} />}
      </AnimatePresence>
    </div>
  );
}

function Simulator({ sim, setSim }: { sim: { name: string; amount: string; date: string; account: string }; setSim: (s: { name: string; amount: string; date: string; account: string } | null) => void }) {
  const s = useStore();
  const today = todayIST();
  const p = parseRupees(sim.amount) ?? 0;
  const before = useMemo(() => allowance(s.accounts, s.txns, s.rules, s.settings, today), [s.accounts, s.txns, s.rules, s.settings, today]);
  const extra: Txn[] = p ? [{ id: 'sim', kind: 'expense', amount: p, accountId: sim.account, category: 'shopping', merchant: sim.name, date: sim.date, status: sim.date > today ? 'expected' : 'confirmed', source: 'manual', createdAt: 0 }] : [];
  const after = useMemo(() => allowance(s.accounts, s.txns, s.rules, s.settings, today, extra), [s.accounts, s.txns, s.rules, s.settings, today, p, sim.account, sim.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const fc = useMemo(() => forecast(s.accounts, s.txns, s.rules, s.settings, today, extra), [s.accounts, s.txns, s.rules, s.settings, today, p, sim.account, sim.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const verdict = !p ? null : after.shortfall > 0 ? { t: `Not before payday. You would be short by ${fmt(after.shortfall)}.`, c: 'var(--error)' } : after.perDay < before.perDay * 0.5 ? { t: 'You can, but it squeezes the rest of the month.', c: 'var(--warning)' } : { t: 'Yes, comfortably.', c: 'var(--success)' };
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring} className="mt-4 flex flex-col gap-3">
      <div className="t-label">What-if (nothing is saved)</div>
      <div className="grid grid-cols-2 gap-2">
        <input className="field" value={sim.name} onChange={(e) => setSim({ ...sim, name: e.target.value })} aria-label="What" />
        <MoneyInput className="field" placeholder="₹" value={sim.amount} onValue={(v) => setSim({ ...sim, amount: v })} aria-label="Price" />
        <input type="date" className="field" value={sim.date} min={today} onChange={(e) => setSim({ ...sim, date: e.target.value })} aria-label="When" />
        <select className="field" value={sim.account} onChange={(e) => setSim({ ...sim, account: e.target.value })} aria-label="Paid with">{s.accounts.filter((a) => ['bank', 'cash', 'wallet', 'credit'].includes(a.kind)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[14px] bg-fill-1 p-3"><div className="t-label">Per day now</div><div className="tnum text-[22px] font-bold">{fmt(before.perDay)}</div></div>
        <div className="rounded-[14px] p-3" style={{ background: 'color-mix(in srgb, var(--g2) 18%, transparent)' }}><div className="t-label">Per day after</div><Money value={after.perDay} className="text-[22px] font-bold" /></div>
      </div>
      {verdict && <p className="rounded-[12px] px-3 py-2 text-[14px] font-medium" style={{ background: `color-mix(in srgb, ${verdict.c} 14%, transparent)`, color: verdict.c }}>{verdict.t}</p>}
      <RunwayChart points={fc.points} low={fc.low} height={120} />
      <p className="t-caption">Assumes you keep spending {fmt(after.perDay)} a day, bills land on their dates and salary arrives {nice(after.payday)}. Card purchases are set aside from cash straight away.</p>
      <div className="flex gap-2">
        <button className="btn btn-quiet btn-sm" onClick={() => setSim(null)}>Close</button>
        <span className="flex-1" />
        <button className="btn btn-accent btn-sm" disabled={!p} onClick={() => { haptic(12); s.addTxn({ ...extra[0], id: crypto.randomUUID(), createdAt: Date.now() }, sim.date > today ? 'Planned purchase added' : 'Purchase added'); setSim(null); }}>I bought it</button>
      </div>
    </motion.div>
  );
}

function BudgetEditor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore();
  const [cat, setCat] = useState('food');
  const [amt, setAmt] = useState('');
  return (
    <Sheet open={open} onClose={onClose} title="Budgets">
      <div className="flex flex-col gap-3">
        {s.budgets.map((b) => (
          <div key={b.id} className="flex items-center gap-3">
            <CategoryBadge id={b.category} size={34} />
            <span className="flex-1">{categoryOf(b.category).label}</span>
            <MoneyInput className="field !h-10 !w-28 text-right" defaultValue={b.limit / 100} onBlur={(e) => { const v = parseRupees(e.target.value); if (v) s.setBudget({ ...b, limit: v }); }} />
            <button className="btn btn-quiet btn-icon !h-9 !w-9" onClick={() => s.deleteBudget(b.id)} aria-label="Remove"><Icon name="X" size={14} /></button>
          </div>
        ))}
        <div className="mt-2 flex gap-2">
          <select className="field flex-1" value={cat} onChange={(e) => setCat(e.target.value)}>{CATEGORIES.filter((c) => !s.budgets.some((b) => b.category === c.id) && !['salary', 'transfer', 'debt'].includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          <MoneyInput className="field !w-28" placeholder="₹ / cycle" value={amt} onValue={setAmt} />
          <button className="btn btn-primary" disabled={!parseRupees(amt)} onClick={() => { s.setBudget({ id: crypto.randomUUID(), category: cat, limit: parseRupees(amt)! }); setAmt(''); }}>Add</button>
        </div>
        <p className="t-caption">Budgets follow the period chosen on Insights: salary cycle, calendar month or card cycle.</p>
      </div>
    </Sheet>
  );
}
