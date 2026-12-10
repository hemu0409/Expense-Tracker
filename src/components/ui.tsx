import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import * as Icons from 'lucide-react';
import type { Account } from '../lib/types';
import { categoryOf } from '../lib/types';
import { fmt, groupTyping } from '../lib/money';
import { artCss, artIsLight } from '../lib/themes';
import { useStore } from '../store';

/* Steady, critically damped motion: nothing overshoots or bounces. */
export const spring = { type: 'spring' as const, bounce: 0, duration: 0.5 };
export const springSoft = { type: 'spring' as const, bounce: 0, duration: 0.55 };

export function useIsDesktop() {
  const [d, setD] = useState(() => matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const m = matchMedia('(min-width: 900px)');
    const on = () => setD(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return d;
}

export function useCalmMotion() {
  const sys = useReducedMotion();
  const pref = useStore((s) => s.settings.motion);
  return sys || pref === 'reduced';
}

export function Icon({ name, size = 18, className, strokeWidth = 2 }: { name: string; size?: number; className?: string; strokeWidth?: number }) {
  const C = (Icons as unknown as Record<string, Icons.LucideIcon>)[name] ?? Icons.Coins;
  return <C size={size} strokeWidth={strokeWidth} className={className} aria-hidden />;
}

/* Haptics. Android: Vibration API. iPhone (iOS 17.4+): Safari plays the system tick when a
   native <input type="checkbox" switch> is toggled, so a hidden one is toggled through its label. */
let iosSwitch: HTMLLabelElement | null = null;
export function haptic(ms = 8) {
  if (!useStore.getState().settings.haptics) return;
  if (typeof navigator.vibrate === 'function') { navigator.vibrate(ms); return; }
  try {
    if (!iosSwitch) {
      iosSwitch = document.createElement('label');
      iosSwitch.setAttribute('aria-hidden', 'true');
      iosSwitch.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      iosSwitch.appendChild(input);
      document.body.appendChild(iosSwitch);
    }
    iosSwitch.click();
  } catch { /* no haptics here */ }
}

/** Height hidden by the on-screen keyboard (iPhone), so sheets can sit above it. */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener('resize', on); vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);
  return inset;
}

/** Numbers glide to new values (spring, from the current on-screen value). */
export function Money({ value, className, sign, exact }: { value: number; className?: string; sign?: boolean; exact?: boolean }) {
  const calm = useCalmMotion();
  const mv = useMotionValue(value);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (calm) { setShown(value); mv.set(value); return; }
    const c = animate(mv, value, { type: 'spring', bounce: 0, duration: 0.7, onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [value, calm]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span className={`tnum ${className ?? ''}`}>{fmt(shown, { sign, exact })}</span>;
}

/** Amount field that groups digits with commas as you type (1,23,456.50) and keeps the caret in place. */
export function MoneyInput({ value, defaultValue, onValue, inputRef, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'> & { value?: string | number; defaultValue?: string | number; onValue?: (plain: string) => void; inputRef?: React.Ref<HTMLInputElement> }) {
  const own = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const [text, setText] = useState(() => groupTyping(String(value ?? defaultValue ?? '')));
  // Follow outside changes (a draft filled by AI) without fighting the person typing.
  useEffect(() => {
    if (value === undefined) return;
    const outside = groupTyping(String(value));
    if (parseFloat(outside.replace(/,/g, '')) !== parseFloat(text.replace(/,/g, '')) && !(outside === '' && text === '')) setText(outside);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = own.current;
    if (caret.current !== null && el && document.activeElement === el) el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  const setRef = (el: HTMLInputElement | null) => {
    own.current = el;
    if (typeof inputRef === 'function') inputRef(el);
    else if (inputRef) (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
  };
  return (
    <input
      ref={setRef} inputMode="decimal" autoComplete="off" {...rest} value={text}
      onChange={(e) => {
        const el = e.target;
        const keep = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/[^\d.kKlLcCrR]/g, '').length;
        const next = groupTyping(el.value);
        let i = 0;
        for (let n = 0; i < next.length && n < keep; i++) if (next[i] !== ',') n++;
        caret.current = i;
        setText(next);
        onValue?.(next.replace(/,/g, ''));
      }}
    />
  );
}

export function CategoryBadge({ id, size = 40 }: { id: string; size?: number }) {
  const c = categoryOf(id);
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[12px]"
      style={{ width: size, height: size, background: `hsl(${c.hue} 80% 55% / 0.16)`, color: `hsl(${c.hue} 85% 62%)` }}
    >
      <Icon name={c.icon} size={Math.round(size * 0.46)} />
    </span>
  );
}

export function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-3 flex items-baseline justify-between px-1">
      <h2 className="t-section">{title}</h2>
      {action && (
        <button onClick={onAction} className="text-[13.5px] font-medium text-ink-2 transition-colors hover:text-ink">
          {action}
        </button>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, id }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id: string }) {
  return (
    <div className="relative flex rounded-[12px] bg-fill-1 p-[3px]" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => { haptic(); onChange(o.value); }}
          className="relative z-10 h-[32px] flex-1 rounded-[9px] px-3 text-[13.5px] font-semibold"
        >
          {value === o.value && (
            <motion.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-0 -z-10 rounded-[9px] bg-[var(--popover)] shadow-[var(--shadow-sm)]" style={{ boxShadow: 'var(--gloss-hi), var(--shadow-sm)' }} />
          )}
          <span className={value === o.value ? 'text-ink' : 'text-ink-2'}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => { haptic(); onChange(!on); }}
      className="relative block h-[31px] w-[51px] shrink-0 overflow-hidden rounded-full border-0 p-0 transition-colors duration-200"
      style={{ background: on ? 'var(--g2)' : 'var(--fill-2)' }}
    >
      <motion.span
        className="absolute left-0 top-[2px] block h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.2)]"
        initial={false}
        animate={{ transform: `translateX(${on ? 22 : 2}px)` }}
        transition={spring}
      />
    </button>
  );
}

/** Bottom sheet on phones (drag down to dismiss, velocity-aware), centred dialog on desktop. */
export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; wide?: boolean }) {
  const desktop = useIsDesktop();
  const calm = useCalmMotion();
  const controls = useDragControls();
  const kb = useKeyboardInset();
  useEffect(() => {
    if (!open) return;
    // Stop the page behind from scrolling while a sheet is up (iOS rubber-band bleed).
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, onClose]);
  // Portal to <body> so the sheet sits above the tab bar, not inside the page's stacking layer.
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-x-0 top-0 z-50 flex items-end justify-center md:items-center" style={{ bottom: desktop ? 0 : kb }} role="dialog" aria-modal="true" aria-label={title}>
          <motion.div
            className="absolute inset-0"
            style={{ background: 'var(--scrim)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}
            onClick={onClose}
          />
          <motion.div
            className={`relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden bg-[var(--popover)] ${desktop ? `rounded-[22px] ${wide ? 'max-w-[720px]' : 'max-w-[480px]'}` : 'rounded-t-[22px]'}`}
            style={{ boxShadow: 'var(--gloss-hi), var(--shadow-lg)', paddingBottom: desktop || kb ? 0 : 'var(--safe-b)', maxHeight: kb ? `calc(100dvh - ${kb}px - 12px)` : undefined }}
            initial={calm ? { opacity: 0 } : desktop ? { opacity: 0, scale: 0.96, y: 8 } : { y: '100%' }}
            animate={calm ? { opacity: 1 } : desktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
            exit={calm ? { opacity: 0 } : desktop ? { opacity: 0, scale: 0.97, y: 6 } : { y: '100%' }}
            transition={desktop ? { type: 'spring', bounce: 0, duration: 0.4 } : { type: 'spring', bounce: 0, duration: 0.5 }}
            drag={desktop || calm ? false : 'y'}
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.9 }}
            onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onClose(); }}
          >
            {!desktop && (
              <div className="flex h-6 shrink-0 cursor-grab items-center justify-center touch-none" onPointerDown={(e) => controls.start(e)}>
                <span className="h-[5px] w-9 rounded-full bg-fill-2" />
              </div>
            )}
            {title && (
              <div className={`flex shrink-0 items-center justify-between px-5 ${desktop ? 'pt-5' : 'pt-1'} pb-3 touch-none`} onPointerDown={(e) => !desktop && controls.start(e)}>
                <h3 className="t-modal">{title}</h3>
                <button onClick={onClose} className="btn btn-quiet btn-icon !h-8 !w-8" aria-label="Close"><Icon name="X" size={16} /></button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const undo = useStore((s) => s.doUndo);
  const [shown, setShown] = useState(toast);
  useEffect(() => {
    setShown(toast);
    if (!toast) return;
    const t = setTimeout(() => setShown(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4" style={{ bottom: 'calc(96px + var(--safe-b))' }}>
      <AnimatePresence>
        {shown && (
          <motion.div
            key={shown.id}
            className="glass pointer-events-auto flex items-center gap-3 rounded-full py-2 pl-4 pr-2 text-[14px] font-medium"
            initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}
            transition={spring}
          >
            <Icon name="Check" size={16} className="text-success" />
            {shown.text}
            {shown.undo && (
              <button className="btn btn-quiet btn-sm !h-8" onClick={() => { undo(); setShown(null); }}>
                <Icon name="Undo2" size={14} /> Undo
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** A physical-looking account card. Tilts toward the pointer with springs. */
export function CardFace({ a, balance, label, tilt = true, compact, className, style }: { a: Account; balance: number; label?: string; tilt?: boolean; compact?: boolean; className?: string; style?: React.CSSProperties }) {
  const g = useStore((s) => s.settings.gradient);
  const calm = useCalmMotion();
  const ref = useRef<HTMLDivElement>(null);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const glareX = useTransform(ry, [-10, 10], ['20%', '80%']);
  const light = artIsLight(a.art);
  const move = (e: React.PointerEvent) => {
    if (!tilt || calm || e.pointerType === 'touch' || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    animate(rx, ((e.clientY - r.top) / r.height - 0.5) * -10, spring);
    animate(ry, ((e.clientX - r.left) / r.width - 0.5) * 12, spring);
  };
  const leave = () => { animate(rx, 0, springSoft); animate(ry, 0, springSoft); };
  const kindLabel = a.kind === 'credit' ? 'Credit' : a.kind === 'bank' ? 'Debit' : a.kind === 'loan' ? 'Loan' : a.kind === 'investment' ? 'Invest' : a.kind === 'wallet' ? 'Wallet' : 'Cash';
  return (
    <motion.div
      ref={ref}
      onPointerMove={move}
      onPointerLeave={leave}
      className={`sheen grain relative aspect-[1.586] w-full select-none overflow-hidden rounded-[20px] ${className ?? ''}`}
      style={{ background: artCss(a.art, g), color: light ? '#1d1d1f' : '#fff', rotateX: rx, rotateY: ry, transformPerspective: 900, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 24px 48px -18px rgba(0,0,0,0.6)', ...style }}
    >
      <motion.div className="pointer-events-none absolute inset-0 z-[1]" style={{ background: useTransform(glareX, (x) => `radial-gradient(120% 90% at ${x} 0%, rgba(255,255,255,0.22), transparent 55%)`) }} />
      <div className={`relative z-[2] flex h-full flex-col justify-between ${compact ? 'p-4' : 'p-5'}`}>
        <div className="flex items-start justify-between">
          <div>
            <div className={`font-semibold tracking-[-0.01em] ${compact ? 'text-[14px]' : 'text-[15px]'}`}>{a.name}</div>
            <div className="text-[12px] opacity-70">{a.institution ?? kindLabel}</div>
          </div>
          <Chip light={light} />
        </div>
        <div>
          {label && <div className="text-[12px] font-medium opacity-75">{label}</div>}
          <div className={`tnum font-bold tracking-[-0.03em] ${compact ? 'text-[22px]' : 'text-[28px]'}`}>{fmt(balance)}</div>
          <div className="mt-1 flex items-center justify-between text-[12px] opacity-75">
            <span className="font-mono tracking-[0.12em]">{a.last4 ? `•••• ${a.last4}` : kindLabel}</span>
            <span className="font-semibold">{kindLabel}</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function Chip({ light }: { light: boolean }) {
  return (
    <span className="flex items-center gap-1.5 opacity-90">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="rotate-90 opacity-80"><path d="M8.5 16.5a5 5 0 0 1 7 0M5.5 13.5a9 9 0 0 1 13 0" /></svg>
      <span className="relative block h-[26px] w-[34px] rounded-[6px]" style={{ background: light ? 'linear-gradient(135deg,#c9ccd6,#8d909a)' : 'linear-gradient(135deg,#f1f3f8,#a9adb8)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.15)' }}>
        <span className="absolute inset-x-[5px] top-1/2 h-px -translate-y-1/2 bg-black/25" />
        <span className="absolute inset-y-[4px] left-1/2 w-px -translate-x-1/2 bg-black/25" />
        <span className="absolute inset-[7px] rounded-[3px] border border-black/25" />
      </span>
    </span>
  );
}

export function Empty({ icon, title, body, action }: { icon: string; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 grid h-14 w-14 place-items-center rounded-[18px] bg-fill-1 text-ink-2"><Icon name={icon} size={24} /></span>
      <div className="t-section">{title}</div>
      <p className="t-caption mt-1 max-w-[280px]">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const stagger = (i: number) => ({ initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.3, ease: 'easeOut' as const, delay: Math.min(i, 6) * 0.03 } });
