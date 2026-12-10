import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { assess, cardHistory, type Advice, type Tone } from '../lib/advisor';
import { fmt, fmtMonths, fmtShort } from '../lib/money';
import { nice, todayIST } from '../lib/dates';
import { statement } from '../lib/ledger';
import { useStore, type Tab } from '../store';
import { Icon, SectionHead, haptic, spring, stagger } from '../components/ui';
import { PayCard } from './Bills';
import { CardReminder } from './Accounts';

const TONE: Record<Tone, { color: string; icon: string; label: string }> = {
  act: { color: 'var(--error)', icon: 'CircleAlert', label: 'Do this' },
  watch: { color: 'var(--warning)', icon: 'Eye', label: 'Keep an eye' },
  good: { color: 'var(--success)', icon: 'CircleCheck', label: 'Going well' },
};

export default function Advisor() {
  const s = useStore();
  const today = todayIST();
  const h = useMemo(() => assess(s.accounts, s.txns, s.rules, s.settings, today, s.debts), [s.accounts, s.txns, s.rules, s.settings, today, s.debts]);
  const [pay, setPay] = useState<string | null>(null);
  const [remind, setRemind] = useState<string | null>(null);
  const cards = s.accounts.filter((a) => a.kind === 'credit' && !a.archived);
  const act = (a: Advice) => {
    haptic();
    if (!a.action) return;
    if (a.action.kind === 'pay' && a.action.accountId) setPay(a.action.accountId);
    if (a.action.kind === 'reminder' && a.action.accountId) setRemind(a.action.accountId);
    if (a.action.kind === 'tab' && a.action.tab) s.setTab(a.action.tab as Tab);
  };
  const R = 54, C = 2 * Math.PI * R;
  const toneColor = h.score >= 85 ? 'var(--success)' : h.score >= 70 ? 'var(--g1)' : h.score >= 50 ? 'var(--warning)' : 'var(--error)';

  return (
    <div className="mx-auto w-full max-w-[980px]">
      <motion.header {...stagger(0)} className="mb-5">
        <h1 className="t-display">Advisor</h1>
        <p className="mt-1 text-[15px] text-ink-2">What to do next for a better credit score, from your own entries.</p>
      </motion.header>

      <motion.section {...stagger(1)} className="card mb-6 flex flex-col items-center gap-5 p-5 md:flex-row md:p-6">
        <div className="relative h-[136px] w-[136px] shrink-0">
          <svg viewBox="0 0 136 136" className="h-full w-full -rotate-90">
            <circle cx="68" cy="68" r={R} fill="none" stroke="var(--fill-1)" strokeWidth="11" />
            <motion.circle cx="68" cy="68" r={R} fill="none" stroke={toneColor} strokeWidth="11" strokeLinecap="round" strokeDasharray={C} initial={{ strokeDashoffset: C }} animate={{ strokeDashoffset: C * (1 - h.score / 100) }} transition={{ ...spring, duration: 1.2 }} style={{ filter: `drop-shadow(0 0 10px ${toneColor})` }} />
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div><div className="tnum text-[40px] font-bold leading-none tracking-[-0.04em]">{h.score}</div><div className="t-caption mt-1">{h.grade}</div></div>
          </div>
        </div>
        <div className="w-full flex-1">
          <h2 className="t-section">Credit habit score</h2>
          <p className="t-caption mb-3">Built from what drives CIBIL most: paying on time and how much of your card limits you use. Your real bureau score comes from CIBIL or your bank app.</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              ['On-time bills', h.judged ? `${Math.round(h.onTimeRate * 100)}%` : '—'],
              ['Card use', h.limit ? `${Math.round(h.utilisation * 100)}%` : '—'],
              ['Cash cushion', h.emergencyMonths === null ? fmtShort(h.liquid) : fmtMonths(h.emergencyMonths).replace(' months', ' mo').replace(' month', ' mo')],
              ['EMI load', h.emiShare ? `${Math.round(h.emiShare * 100)}%` : '0%'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-[14px] bg-fill-1 px-3 py-2"><div className="t-label">{k}</div><div className="tnum text-[19px] font-bold">{v}</div></div>
            ))}
          </div>
        </div>
      </motion.section>

      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_340px]">
        <motion.section {...stagger(2)}>
          <SectionHead title="Suggestions" />
          <div className="flex flex-col gap-2.5">
            {h.advice.map((a, i) => (
              <motion.div key={a.id} {...stagger(i + 3)} className="card flex gap-3 p-4">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${TONE[a.tone].color} 18%, transparent)`, color: TONE[a.tone].color }}><Icon name={TONE[a.tone].icon} size={17} /></span>
                <div className="min-w-0 flex-1">
                  <div className="t-label" style={{ color: TONE[a.tone].color }}>{a.area} · {TONE[a.tone].label}</div>
                  <div className="text-[15.5px] font-semibold leading-snug">{a.title}</div>
                  <p className="t-caption mt-1 !text-[13.5px] leading-relaxed">{a.detail}</p>
                  {a.action && <button className="btn btn-quiet btn-sm mt-2.5" onClick={() => act(a)}>{a.action.label} <Icon name="ChevronRight" size={14} /></button>}
                </div>
              </motion.div>
            ))}
          </div>
        </motion.section>

        <motion.aside {...stagger(3)} className="flex flex-col gap-4">
          <SectionHead title="Card bill history" />
          {cards.length === 0 && <p className="t-caption card p-4">Add a credit card in Accounts to track bills and reminders.</p>}
          {cards.map((c) => {
            const hist = cardHistory(c, s.txns, today);
            const st = statement(c, s.txns, today);
            return (
              <div key={c.id} className="card p-4">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{c.name}</div>
                  <button className="flex items-center gap-1 text-[12.5px] font-medium text-ink-2" onClick={() => setRemind(c.id)}><Icon name={c.reminder?.on ? 'BellRing' : 'BellOff'} size={14} className={c.reminder?.on ? 'text-[var(--g1)]' : ''} />{c.reminder?.on ? `${c.reminder.daysBefore}d before` : 'Off'}</button>
                </div>
                <div className="t-caption">Next due {nice(st.due, today)} · {fmt(st.billed)} billed · {Math.round(st.utilization * 100)}% used</div>
                <div className="mt-3 flex gap-1.5">
                  {hist.length === 0 && <span className="t-caption">No closed bills yet.</span>}
                  {hist.slice().reverse().map((x) => (
                    <div key={x.statement} title={`${x.statement}: billed ${fmt(x.billed)}, paid ${fmt(x.paid)}`} className="flex flex-1 flex-col items-center gap-1">
                      <span className="grid h-7 w-full place-items-center rounded-[8px]" style={{ background: x.fullyPaid ? 'color-mix(in srgb, var(--success) 22%, transparent)' : x.onTime ? 'color-mix(in srgb, var(--warning) 22%, transparent)' : 'color-mix(in srgb, var(--error) 25%, transparent)' }}>
                        <Icon name={x.fullyPaid ? 'Check' : x.onTime ? 'Minus' : 'X'} size={14} />
                      </span>
                      <span className="text-[10.5px] text-ink-3">{new Date(x.due + 'T00:00:00').toLocaleString('en-IN', { month: 'short' })}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="t-caption px-1">General guidance from your own entries, not licensed financial advice.</p>
        </motion.aside>
      </div>
      <PayCard id={pay} onClose={() => setPay(null)} />
      <CardReminder id={remind} onClose={() => setRemind(null)} />
    </div>
  );
}
