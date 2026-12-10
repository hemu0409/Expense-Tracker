import { balances, dayLabel, fundLeft, tripTotal } from '../lib/trips';
import { useEffect, useMemo, useState } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import type { Shortcut } from '../lib/types';
import { categoryOf } from '../lib/types';
import { addDays, longDate, nice, todayIST } from '../lib/dates';
import { fmt } from '../lib/money';
import { allowance, balance, forecast, isLiability, netWorth, spendingIn, startOfWeek, monthRange } from '../lib/ledger';
import { useStore } from '../store';
import { CardDeck } from '../components/deck';
import { dueReminders } from '../lib/advisor';
import { PayCard } from './Bills';
import { Setup } from '../components/setup';
import { RunwayChart, WeekBars } from '../components/charts';
import { TxnList, TxnRow, TxnDetail } from '../components/activity';
import { AIEntry, QuickEntry } from '../components/entry';
import { debtReminders, duesBetween, isOpen, totals, whenText } from '../lib/debts';
import { DebtAvatar, RepaySheet } from '../components/debt';
import { CardFace, Icon, Money, SectionHead, Sheet, haptic, spring, stagger, useCalmMotion, useIsDesktop } from '../components/ui';

const DECK_H = 200;

export default function Today() {
  const s = useStore();
  const desktop = useIsDesktop();
  const wide = useMediaWide();
  const calm = useCalmMotion();
  const today = todayIST();
  const [entry, setEntry] = useState<{ open: boolean; preset?: Shortcut }>({ open: false });
  const [ai, setAi] = useState(false);
  const [how, setHow] = useState(false);
  const [openTxn, setOpenTxn] = useState<string | null>(null);
  const [payCard, setPayCard] = useState<string | null>(null);
  const [repay, setRepay] = useState<string | null>(null);
  const debtNudges = useMemo(() => debtReminders(s.debts, today), [s.debts, today]);
  const debtTotals = useMemo(() => totals(s.debts), [s.debts]);
  const dues = useMemo(() => dueReminders(s.accounts, s.txns, today), [s.accounts, s.txns, today]);
  const activeTrip = s.trips.find((t) => t.status === 'active');

  // The hero floats: it drifts up slower than the page and softens as you scroll.
  const { scrollY } = useScroll();
  const heroY = useTransform(scrollY, [0, 300], [0, calm ? 0 : 90]);
  const heroO = useTransform(scrollY, [0, 260], [1, 0.25]);
  const heroS = useTransform(scrollY, [0, 300], [1, calm ? 1 : 0.94]);

  const al = useMemo(() => allowance(s.accounts, s.txns, s.rules, s.settings, today), [s.accounts, s.txns, s.rules, s.settings, today]);
  const fc = useMemo(() => forecast(s.accounts, s.txns, s.rules, s.settings, today), [s.accounts, s.txns, s.rules, s.settings, today]);
  const nw = useMemo(() => netWorth(s.accounts, s.txns), [s.accounts, s.txns]);
  const week = useMemo(() => {
    const start = startOfWeek(today);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      return { date: d, value: spendingIn(s.txns, d, d, (t) => t.ruleId === undefined) };
    });
  }, [s.txns, today]);
  const [m0, m1] = monthRange(today);
  const monthSpend = spendingIn(s.txns, m0, m1);

  const upcoming = useMemo(() => {
    const out: { date: string; name: string; amount: number; card: boolean; debtId?: string }[] = al.commitmentList.map((c) => ({ date: c.date, name: c.name, amount: c.amount, card: false }));
    for (const p of fc.points) for (const e of p.events) if (e.name.endsWith(' bill')) out.push({ date: p.date, name: e.name, amount: -e.amount, card: true });
    // Borrowed money to pay back before payday (and anything already overdue).
    for (const d of duesBetween(s.debts.filter((x) => x.direction === 'borrowed'), '0000-01-01', addDays(al.payday, -1))) out.push({ date: d.date < today ? today : d.date, name: d.label, amount: d.amount, card: false, debtId: d.debt.id });
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  }, [al, fc, s.debts, today]);
  const expected = s.txns.filter((t) => t.status === 'expected').sort((a, b) => a.date.localeCompare(b.date));
  const recent = s.txns.filter((t) => t.date >= addDays(today, -2) && t.status === 'confirmed');
  const used = al.perDay > 0 ? Math.min(1, al.spentToday / al.perDay) : 0;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }).format(new Date()));
  const greet = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // The wallet: real account cards you can throw to the back of the stack.
  const wallet = s.accounts.filter((a) => !a.archived && ['bank', 'credit', 'cash', 'wallet'].includes(a.kind));
  const faces = wallet.map((a) => ({
    key: a.id,
    render: () => (
      <div className="float-card h-full" style={{ animationDelay: `${(a.id.length % 5) * -1.3}s` }}>
        <CardFace a={a} balance={isLiability(a) ? -balance(a, s.txns) : balance(a, s.txns)} label={a.kind === 'credit' ? 'Owed' : 'Balance'} style={{ height: DECK_H, aspectRatio: 'auto' }} />
      </div>
    ),
  }));

  const hero = (
    <motion.section style={{ y: heroY, opacity: heroO, scale: heroS }} className="relative flex flex-col items-start pb-2 pt-4 md:pt-10">
      <motion.button {...stagger(1)} onClick={() => s.setTab('bills')} className="glass-pill mb-6 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium">
        <span className="relative flex h-2 w-2"><span className="relative h-2 w-2 rounded-full bg-[var(--g1)]" /></span>
        {al.days} day{al.days === 1 ? '' : 's'} to payday · {nice(al.payday, today)}
      </motion.button>
      <motion.p {...stagger(2)} className="text-[15px] font-medium text-ink-2">Safe to spend today</motion.p>
      <motion.button {...stagger(3)} onClick={() => { haptic(); setHow(true); }} className="silk-text -ml-1 text-left" aria-label="How this is worked out">
        <Money value={Math.max(0, al.leftToday)} className="block text-[84px] font-bold leading-[0.95] tracking-[-0.055em] md:text-[112px]" />
      </motion.button>
      <motion.div {...stagger(4)} className="mt-4 w-full max-w-[420px]">
        <div className="h-[5px] overflow-hidden rounded-full bg-[var(--fill-1)]">
          <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg, var(--g1), var(--g2))', boxShadow: '0 0 16px var(--g1)' }} initial={{ width: 0 }} animate={{ width: `${Math.max(2, used * 100)}%` }} transition={{ ...spring, duration: 1 }} />
        </div>
        <div className="mt-2 flex justify-between text-[13.5px] text-ink-2">
          <span><span className="tnum font-semibold text-ink">{fmt(al.spentToday)}</span> spent of {fmt(al.perDay)}</span>
          <button onClick={() => setHow(true)} className="flex items-center gap-1 font-medium text-ink">How? <Icon name="ChevronRight" size={14} /></button>
        </div>
      </motion.div>
      {al.shortfall > 0 && <motion.p {...stagger(5)} className="mt-3 rounded-full bg-[var(--error-tint)] px-3 py-1 text-[13px] font-medium text-error">Short by {fmt(al.shortfall)} before payday</motion.p>}
    </motion.section>
  );

  const reminders = (dues.length > 0 || debtNudges.length > 0) && (
    <motion.div {...stagger(4)} className="flex flex-col gap-2">
      {debtNudges.map((r) => (
        <div key={`debt-${r.debt.id}`} className="card flex items-center gap-3 p-3 pl-4" style={{ outlineColor: `color-mix(in srgb, var(${r.days < 0 ? '--error' : '--warning'}) 45%, transparent)` }}>
          <Icon name={r.days < 0 ? 'CircleAlert' : r.debt.direction === 'lent' ? 'HandCoins' : 'BellRing'} size={18} className={r.days < 0 ? 'text-error' : 'text-[var(--warning)]'} />
          <button className="min-w-0 flex-1 text-left" onClick={() => { haptic(); s.openDebt(r.debt.id); }}>
            <div className="truncate text-[14.5px] font-semibold">{r.label} {whenText(r.date, today)}</div>
            <div className="t-caption">{fmt(r.amount)} · {r.debt.direction === 'borrowed' ? 'borrowed money, not counted in Safe to spend' : 'money you lent'}</div>
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => { haptic(); setRepay(r.debt.id); }}>{r.debt.direction === 'borrowed' ? 'Pay' : 'Got it'}</button>
        </div>
      ))}
      {dues.map((d) => {
        const days = Math.round((Date.parse(d.due) - Date.parse(today)) / 864e5);
        return (
          <div key={d.account.id} className="card flex items-center gap-3 p-3 pl-4" style={{ outlineColor: 'color-mix(in srgb, var(--warning) 45%, transparent)' }}>
            <Icon name="BellRing" size={18} className="text-[var(--warning)]" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] font-semibold">{d.account.name} due {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}</div>
              <div className="t-caption">{fmt(d.billed)} billed · minimum {fmt(d.minDue)}</div>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => { haptic(); setPayCard(d.account.id); }}>Pay</button>
          </div>
        );
      })}
    </motion.div>
  );

  const actions = (
    <motion.div {...stagger(5)} className="grid grid-cols-2 gap-3">
      <button className="btn h-[54px] bg-white text-[16px] text-black shadow-[0_10px_30px_-10px_rgba(255,255,255,0.35)]" onClick={() => { haptic(); setEntry({ open: true }); }}><Icon name="Plus" size={19} /> Add expense</button>
      <button className="btn glass-pill h-[54px] text-[16px]" onClick={() => { haptic(); setAi(true); }}><Icon name="Sparkles" size={18} className="text-[var(--g1)]" /> AI entry</button>
    </motion.div>
  );

  const shortcuts = s.shortcuts.length > 0 && (
    <motion.div {...stagger(6)} className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:flex-wrap md:px-0">
      {s.shortcuts.map((k) => {
        const c = categoryOf(k.category);
        return (
          <button key={k.id} className="glass-pill flex h-10 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13.5px] font-medium transition-transform duration-150 active:scale-95" onClick={() => { haptic(); setEntry({ open: true, preset: k }); }}>
            <span className="grid h-7 w-7 place-items-center rounded-full" style={{ background: `hsl(${c.hue} 80% 55% / 0.2)`, color: `hsl(${c.hue} 85% 66%)` }}><Icon name={c.icon} size={14} /></span>
            {k.label}<span className="text-ink-3">· {s.accounts.find((x) => x.id === k.accountId)?.name.split(' ')[0]}</span>
          </button>
        );
      })}
    </motion.div>
  );

  const deck = faces.length > 0 && (
    <motion.section {...stagger(7)}>
      <SectionHead title="Wallet" action={`Net worth ${fmt(nw.net)}`} onAction={() => s.setTab('accounts')} />
      <CardDeck faces={faces} height={DECK_H} />
      <p className="t-caption mt-1 text-center">Swipe the top card to flick through</p>
    </motion.section>
  );

  const nextUp = upcoming.length > 0 && (
    <motion.section {...stagger(8)}>
      <SectionHead title="Before payday" action="Bills" onAction={() => s.setTab('bills')} />
      <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:grid md:grid-cols-3 md:px-0">
        {upcoming.map((u, i) => (
          <div key={i} className="card w-[150px] shrink-0 p-3.5 md:w-auto" role={u.debtId ? 'button' : undefined} onClick={u.debtId ? () => { haptic(); s.openDebt(u.debtId!); } : undefined}>
            <div className="t-caption flex items-center gap-1">{nice(u.date, today)}{u.debtId && <Icon name="HandCoins" size={12} className="text-[var(--warning)]" />}</div>
            <div className="mt-0.5 truncate text-[14.5px] font-semibold">{u.name}</div>
            <div className="tnum mt-2 text-[20px] font-bold tracking-[-0.03em]">{fmt(u.amount)}</div>
          </div>
        ))}
      </div>
    </motion.section>
  );

  const borrowCard = (debtTotals.owe > 0 || debtTotals.owed > 0) && (
    <motion.button {...stagger(8)} onClick={() => { haptic(); s.setTab('borrow'); }} className="card flex w-full items-center gap-3 p-3.5 text-left" aria-label="Open Borrow">
      <span className="flex -space-x-2">
        {s.debts.filter(isOpen).slice(0, 3).map((d) => <span key={d.id} className="rounded-full ring-2 ring-[var(--canvas)]"><DebtAvatar d={d} size={30} /></span>)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold">{debtTotals.owe ? `You owe ${fmt(debtTotals.owe)}` : `Owed to you ${fmt(debtTotals.owed)}`}</span>
        <span className="t-caption block truncate">{debtTotals.owe && debtTotals.owed ? `${fmt(debtTotals.owed)} owed to you · ` : ''}not counted in Safe to spend</span>
      </span>
      <Icon name="ChevronRight" size={18} className="shrink-0 text-ink-3" />
    </motion.button>
  );

  const weekCard = (
    <motion.section {...stagger(9)} className="card p-4">
      <div className="mb-3 flex items-baseline justify-between"><h2 className="t-section">This week</h2><span className="t-caption">{fmt(monthSpend)} this month</span></div>
      <WeekBars days={week} today={today} perDay={al.perDay} />
    </motion.section>
  );

  const runway = (
    <motion.section {...stagger(10)} className="card p-4">
      <h2 className="t-section">Runway to payday</h2>
      <p className="t-caption mb-2">At {fmt(al.perDay)} a day, cash is lowest on {nice(fc.low.date, today)} at {fmt(fc.low.value)}, then {fmt(al.paydayAmount)} lands.</p>
      <RunwayChart points={fc.points} low={fc.low} />
    </motion.section>
  );

  const review = expected.length > 0 && (
    <motion.section {...stagger(11)}>
      <SectionHead title="Needs a look" />
      <div className="card p-2">
        {expected.slice(0, 4).map((t) => (
          <div key={t.id} className="flex items-center gap-1">
            <div className="min-w-0 flex-1"><TxnRow t={t} onOpen={() => setOpenTxn(t.id)} /></div>
            <button className="btn btn-quiet btn-sm mr-1" onClick={() => s.confirmTxn(t.id)}><Icon name="Check" size={14} /> Paid</button>
          </div>
        ))}
      </div>
    </motion.section>
  );

  const lately = (
    <motion.section {...stagger(12)}>
      <SectionHead title="Lately" action="All entries" onAction={() => s.setTab('accounts')} />
      <div className="card p-2">
        <TxnList txns={recent} limit={12} empty={<p className="t-caption px-3 py-6 text-center">Nothing in the last three days.</p>} />
      </div>
    </motion.section>
  );

  const hasSalary = s.rules.some((r) => r.category === 'salary' && !r.paused);
  if (!s.accounts.some((a) => !a.archived) || (!s.settings.setupDone && !hasSalary)) return <Setup />;

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <motion.header {...stagger(0)} className="flex items-center justify-between">
        <div>
          <p className="text-[14px] font-medium text-ink-2">{greet}{s.settings.userName ? `, ${s.settings.userName}` : ''}</p>
          <p className="text-[14px] text-ink-3">{longDate(today)}</p>
        </div>
        {!desktop && (
          <div className="flex gap-2">
          <button onClick={() => { haptic(); s.setTab('trips'); }} className="glass-pill relative grid h-11 w-11 place-items-center rounded-full" aria-label={activeTrip ? `Trips, ${activeTrip.name} is on` : 'Trips'}>
            <Icon name="TicketsPlane" size={19} />
            {activeTrip && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg)] bg-[var(--g1)]" />}
          </button>
          <button onClick={() => { haptic(); s.setTab('borrow'); }} className="glass-pill relative grid h-11 w-11 place-items-center rounded-full" aria-label={debtNudges.length ? `Borrow, ${debtNudges.length} due soon` : 'Borrow'}>
            <Icon name="HandCoins" size={19} />
            {debtNudges.length > 0 && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg)] bg-[var(--warning)]" />}
          </button>
          <button onClick={() => s.setTab('settings')} className="glass-pill grid h-11 w-11 place-items-center overflow-hidden rounded-full" aria-label="Settings">
            {s.user?.photo ? <img src={s.user.photo} alt="" className="h-full w-full object-cover" /> : <Icon name="Settings" size={19} />}
          </button>
          </div>
        )}
      </motion.header>

      {activeTrip && (() => {
        const me = activeTrip.members.find((m) => m.me);
        const net = balances(activeTrip).find((b) => b.id === me?.id)?.net ?? 0;
        return (
          <motion.button {...stagger(1)} onClick={() => { haptic(); s.setTab('trips'); }} className="card mt-5 flex w-full items-center gap-3 p-4 text-left" aria-label={`Open trip ${activeTrip.name}`}>
            <span className="grad grid h-11 w-11 shrink-0 place-items-center rounded-[14px]"><Icon name="TicketsPlane" size={21} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{activeTrip.name}</span>
              <span className="t-caption block truncate">{dayLabel(activeTrip, today)} · {activeTrip.fund ? `${fmt(fundLeft(activeTrip))} left in fund` : `${fmt(tripTotal(activeTrip))} spent`}{net ? ` · ${net > 0 ? 'you get back' : 'you owe'} ${fmt(Math.abs(net))}` : ''}</span>
            </span>
            <Icon name="ChevronRight" size={18} className="shrink-0 text-ink-3" />
          </motion.button>
        );
      })()}

      {wide ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,440px)] gap-10">
          <div className="flex flex-col gap-7">{hero}{reminders}{actions}{shortcuts}{weekCard}{runway}</div>
          <div className="flex flex-col gap-7 pt-10">{deck}{nextUp}{borrowCard}{review}{lately}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-7">{hero}{reminders}{actions}{shortcuts}{deck}{nextUp}{borrowCard}{weekCard}{runway}{review}{lately}</div>
      )}

      <Sheet open={how} onClose={() => setHow(false)} title="How today's amount is worked out">
        <div className="tnum flex flex-col gap-2 text-[15px]">
          {[
            ['Bank, cash and wallets', al.spendable, 'Accounts set to count for the allowance'],
            ...(al.borrowed ? [['Borrowed money, not yours', -al.borrowed, 'Set aside to pay back. Repaying it does not lower this amount.']] : []),
            ['Card spending set aside', -al.cardReserve, s.settings.cardReserve === 'all' ? 'Everything owed on cards' : 'Only billed statements'],
            [`Bills before payday (${al.commitmentList.length})`, -al.commitments, al.commitmentList.map((c) => c.name).join(', ') || 'None'],
            ['Safety buffer', -al.buffer, 'Change it in Settings'],
          ].map(([k, v, sub]) => (
            <div key={k as string} className="flex items-start justify-between gap-4 py-1">
              <span><span className="block">{k}</span><span className="t-caption">{sub}</span></span>
              <span className="font-semibold">{fmt(v as number)}</span>
            </div>
          ))}
          <div className="my-1 h-px bg-[var(--hairline)]" />
          <div className="flex justify-between font-semibold"><span>Free until payday</span><span>{fmt(al.available)}</span></div>
          <div className="flex justify-between text-ink-2"><span>÷ {al.days} days to {nice(al.payday, today)}</span><span className="font-semibold text-ink">{fmt(al.perDay)} a day</span></div>
          <div className="flex justify-between text-ink-2"><span>Spent today</span><span>{fmt(-al.spentToday)}</span></div>
          <p className="t-caption mt-2">A card purchase lowers today's amount straight away because the money is set aside for the bill. Paying the bill later does not lower it again.</p>
        </div>
      </Sheet>
      <QuickEntry open={entry.open} preset={entry.preset} onClose={() => setEntry({ open: false })} />
      <AIEntry open={ai} onClose={() => setAi(false)} />
      <PayCard id={payCard} onClose={() => setPayCard(null)} />
      <RepaySheet id={repay} onClose={() => setRepay(null)} />
      <TxnDetail t={openTxn ? s.txns.find((t) => t.id === openTxn) ?? null : null} onClose={() => setOpenTxn(null)} />
    </div>
  );
}

function useMediaWide() {
  const q = '(min-width: 1180px)';
  const [w, setW] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return w;
}
