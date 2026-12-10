import { useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { fmt, fmtShort } from '../lib/money';
import { nice, dayName, parse } from '../lib/dates';
import { categoryOf } from '../lib/types';
import { spring, useCalmMotion } from './ui';

/** Seven bars, today lit with the theme gradient. Bars grow from the baseline, staggered. */
export function WeekBars({ days, today, perDay }: { days: { date: string; value: number }[]; today: string; perDay: number }) {
  const calm = useCalmMotion();
  const max = Math.max(perDay, ...days.map((d) => d.value), 1);
  const [hover, setHover] = useState<string | null>(null);
  const TRACK = 104; // px available to the tallest bar
  return (
    <div className="relative">
      {perDay > 0 && (
        <div className="pointer-events-none absolute inset-x-0 z-[2] border-t border-dashed border-[var(--ink-3)] opacity-60" style={{ bottom: 24 + (perDay / max) * TRACK }}>
          <span className="absolute -top-[9px] right-0 rounded-full bg-[var(--canvas)] px-1.5 text-[10.5px] font-semibold text-ink-2">{fmtShort(perDay)}/day</span>
        </div>
      )}
      <div className="relative z-[1] grid grid-cols-7 items-end gap-2" style={{ height: TRACK + 24 + 22 }}>
        {days.map((d, i) => {
          const isToday = d.date === today;
          const over = d.value > perDay && perDay > 0;
          const h = Math.max(4, (d.value / max) * TRACK);
          return (
            <button key={d.date} className="flex h-full flex-col items-center justify-end" onPointerEnter={() => setHover(d.date)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(d.date)} onBlur={() => setHover(null)} aria-label={`${nice(d.date, today)}: ${fmt(d.value)}`}>
              <span className={`tnum mb-1 text-[11px] font-semibold transition-opacity duration-150 ${hover === d.date || isToday ? 'opacity-100' : 'opacity-60'}`}>{d.value ? fmtShort(d.value) : '·'}</span>
              <motion.span
                className="block w-full origin-bottom rounded-[10px]"
                style={{
                  height: h,
                  background: isToday ? 'linear-gradient(180deg, #7ef0b0, #22c55e)' : over ? 'linear-gradient(180deg, color-mix(in srgb, var(--warning) 90%, white), var(--warning))' : 'linear-gradient(180deg, var(--g1), var(--g2))',
                  opacity: d.date > today ? 0.18 : 1,
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35)',
                }}
                initial={calm ? false : { scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ ...spring, delay: i * 0.05 }}
              />
              <span className={`mt-1.5 h-[18px] text-[12px] ${isToday ? 'font-semibold text-ink' : 'text-ink-2'}`}>{dayName(d.date)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Projected cash to payday. The path draws itself; bills sit on the line where they land. */
export function RunwayChart({ points, low, height = 150 }: { points: { date: string; value: number; events: { name: string; amount: number }[] }[]; low: { date: string; value: number }; height?: number }) {
  const id = useId().replace(/:/g, '');
  const calm = useCalmMotion();
  const [hi, setHi] = useState<number | null>(null);
  const W = 600, H = height, P = 8;
  const { path, area, xy, zeroY } = useMemo(() => {
    const vals = points.map((p) => p.value);
    const min = Math.min(0, ...vals), max = Math.max(...vals, 1);
    const x = (i: number) => P + (i / Math.max(1, points.length - 1)) * (W - P * 2);
    const y = (v: number) => P + (1 - (v - min) / (max - min || 1)) * (H - P * 2 - 18);
    const xy = points.map((p, i) => [x(i), y(p.value)] as const);
    let d = `M${xy[0][0]},${xy[0][1]}`;
    for (let i = 1; i < xy.length; i++) {
      const [x0, y0] = xy[i - 1], [x1, y1] = xy[i];
      const cx = (x0 + x1) / 2;
      d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
    }
    return { path: d, area: `${d} L${xy[xy.length - 1][0]},${H} L${xy[0][0]},${H} Z`, xy, zeroY: y(0) };
  }, [points, H]);
  const lowIdx = points.findIndex((p) => p.date === low.date);
  const sel = hi ?? null;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
    setHi(Math.max(0, Math.min(points.length - 1, i)));
  };
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-pan-y" preserveAspectRatio="none" style={{ height }} onPointerMove={onMove} onPointerLeave={() => setHi(null)}>
        <defs>
          <linearGradient id={`a${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--g1)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--g2)" stopOpacity="0" /></linearGradient>
          <linearGradient id={`l${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="var(--g1)" /><stop offset="1" stopColor="var(--g2)" /></linearGradient>
        </defs>
        {zeroY < H - 18 && <line x1={0} x2={W} y1={zeroY} y2={zeroY} stroke="var(--error)" strokeDasharray="4 4" strokeWidth="1" opacity=".6" vectorEffect="non-scaling-stroke" />}
        <motion.path d={area} fill={`url(#a${id})`} initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.3 }} />
        <motion.path d={path} fill="none" stroke={`url(#l${id})`} strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke"
          initial={calm ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.23, 1, 0.32, 1] }} />
        {sel !== null && <line x1={xy[sel][0]} x2={xy[sel][0]} y1={0} y2={H - 18} stroke="var(--hairline)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* Dots as HTML so they stay round when the SVG stretches. */}
      {points.map((p, i) => (p.events.length || i === lowIdx || i === points.length - 1 || i === sel) && (
        <motion.span key={p.date} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
          initial={calm ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ ...spring, delay: 0.6 + i * 0.01 }}
          style={{ left: `${(xy[i][0] / W) * 100}%`, top: xy[i][1] * (height / H), width: i === sel ? 10 : 8, height: i === sel ? 10 : 8,
            background: i === points.length - 1 ? '#30d158' : i === lowIdx ? 'var(--warning)' : 'var(--ink)', boxShadow: '0 0 0 3px var(--card)' }} />
      ))}
      <div className="mt-1 flex justify-between text-[11.5px] text-ink-3">
        <span>Today</span>
        <span>{sel !== null ? `${nice(points[sel].date)} · ${fmt(points[sel].value)}${points[sel].events.length ? ` · ${points[sel].events.map((e) => e.name).join(', ')}` : ''}` : `Lowest ${fmt(low.value)} on ${nice(low.date)}`}</span>
        <span>Payday</span>
      </div>
    </div>
  );
}

/** Ring for a 0..1 ratio, drawn with the theme gradient. */
export function Ring({ value, size = 64, stroke = 7, children, color }: { value: number; size?: number; stroke?: number; children?: React.ReactNode; color?: string }) {
  const id = useId().replace(/:/g, '');
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--g1)" /><stop offset="1" stopColor="var(--g2)" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill-1)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color ?? `url(#r${id})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - v) }} transition={{ ...spring, duration: 0.9 }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

/** Category donut with a legend. */
export function Donut({ data, total, size = 168 }: { data: [string, number][]; total: number; size?: number }) {
  const [sel, setSel] = useState<string | null>(null);
  const stroke = 22, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  let acc = 0;
  const top = data.slice(0, 7);
  const rest = data.slice(7).reduce((s, [, v]) => s + v, 0);
  const rows: [string, number][] = rest ? [...top, ['other', rest]] : top;
  const shown = sel ? rows.find(([k]) => k === sel)?.[1] ?? 0 : total;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          {rows.map(([k, v], i) => {
            const len = (v / (total || 1)) * c;
            const off = acc; acc += len;
            const cat = categoryOf(k);
            return (
              <motion.circle key={k} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={sel === k ? stroke + 4 : stroke}
                stroke={`hsl(${cat.hue} 80% 58%)`} strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                initial={{ strokeDashoffset: c, opacity: 0 }} animate={{ strokeDashoffset: -off, opacity: sel && sel !== k ? 0.3 : 1 }}
                transition={{ ...spring, delay: i * 0.05 }} onPointerEnter={() => setSel(k)} onPointerLeave={() => setSel(null)} style={{ cursor: 'pointer' }} />
            );
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="t-caption">{sel ? categoryOf(sel).label : 'Spent'}</div>
            <div className="tnum text-[22px] font-bold tracking-[-0.03em]">{fmtShort(shown)}</div>
          </div>
        </div>
      </div>
      <ul className="grid w-full flex-1 grid-cols-1 gap-1.5">
        {rows.map(([k, v]) => (
          <li key={k} className="flex items-center gap-2 rounded-[10px] px-2 py-1 text-[13.5px]" onPointerEnter={() => setSel(k)} onPointerLeave={() => setSel(null)} style={{ background: sel === k ? 'var(--fill-1)' : undefined }}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: `hsl(${categoryOf(k).hue} 80% 58%)` }} />
            <span className="flex-1">{categoryOf(k).label}</span>
            <span className="tnum font-semibold">{fmt(v)}</span>
            <span className="tnum w-10 text-right text-ink-3">{Math.round((v / (total || 1)) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Monthly in/out bars. */
export function FlowBars({ months }: { months: { label: string; inflow: number; outflow: number }[] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.inflow, m.outflow]));
  return (
    <div className="grid h-[170px] items-end gap-3" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0,1fr))` }}>
      {months.map((m, i) => (
        <div key={m.label} className="flex h-full flex-col justify-end gap-1.5">
          <div className="flex flex-1 items-end justify-center gap-1">
            {[['inflow', m.inflow, 'linear-gradient(180deg,#7ef0b0,#22c55e)'], ['outflow', m.outflow, 'linear-gradient(180deg,var(--g1),var(--g2))']].map(([k, v, bg]) => (
              <motion.span key={k as string} title={`${k}: ${fmt(v as number)}`} className="block w-[42%] max-w-[22px] origin-bottom rounded-[7px]" style={{ height: `${Math.max(2, ((v as number) / max) * 100)}%`, background: bg as string }}
                initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...spring, delay: i * 0.05 }} />
            ))}
          </div>
          <span className="text-center text-[11.5px] text-ink-2">{m.label}</span>
        </div>
      ))}
    </div>
  );
}

export const monthShort = (d: string) => parse(d).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
