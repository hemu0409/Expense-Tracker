import { useState, type ReactNode } from 'react';
import { animate, motion, useMotionValue, useTransform, type PanInfo } from 'motion/react';
import { haptic, useCalmMotion } from './ui';

/* A stack of cards you can throw. Drag the top card sideways; momentum is projected
   (Apple's decay formula) to decide whether it goes to the back or springs home. */

function project(v: number, d = 0.998) {
  return ((v / 1000) * d) / (1 - d);
}

export function CardDeck({ faces, height, onChange }: { faces: { key: string; render: (active: boolean) => ReactNode }[]; height: number; onChange?: (key: string) => void }) {
  const [order, setOrder] = useState(faces.map((f) => f.key));
  const calm = useCalmMotion();
  const keys = faces.map((f) => f.key).join();
  const [lastKeys, setLastKeys] = useState(keys);
  if (keys !== lastKeys) { setLastKeys(keys); setOrder(faces.map((f) => f.key)); }
  const cycle = (dir: 1 | -1) => {
    haptic(10);
    setOrder((o) => {
      const n = dir === 1 ? [...o.slice(1), o[0]] : [o[o.length - 1], ...o.slice(0, -1)];
      onChange?.(n[0]);
      return n;
    });
  };
  return (
    <div className="relative" style={{ height: height + 22 }}>
      {order.slice().reverse().map((k) => {
        const i = order.indexOf(k);
        const f = faces.find((x) => x.key === k)!;
        return <DeckCard key={k} index={i} height={height} calm={calm} onThrow={cycle}>{f.render(i === 0)}</DeckCard>;
      })}
      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5">
        {faces.map((f) => (
          <button key={f.key} aria-label={`Show ${f.key}`} onClick={() => { const idx = order.indexOf(f.key); if (idx > 0) setOrder((o) => { const n = [...o.slice(idx), ...o.slice(0, idx)]; onChange?.(n[0]); return n; }); }}
            className="h-1.5 rounded-full transition-[width,background-color] duration-300" style={{ width: order[0] === f.key ? 18 : 6, background: order[0] === f.key ? 'var(--ink)' : 'var(--fill-2)' }} />
        ))}
      </div>
    </div>
  );
}

function DeckCard({ index, height, calm, onThrow, children }: { index: number; height: number; calm: boolean; onThrow: (dir: 1 | -1) => void; children: ReactNode }) {
  const x = useMotionValue(0);
  const rot = useTransform(x, [-300, 0, 300], [-12, 0, 12]);
  const top = index === 0;
  const end = (_: unknown, info: PanInfo) => {
    const projected = info.offset.x + project(info.velocity.x);
    if (Math.abs(projected) > 140) {
      const dir = projected < 0 ? -1 : 1;
      // Leave along the throw, then the stack re-orders and this card settles at the back.
      animate(x, dir * 420, { type: 'spring', bounce: 0, duration: 0.35, velocity: info.velocity.x }).then(() => { onThrow(1); x.set(0); });
    } else {
      animate(x, 0, { type: 'spring', bounce: 0, duration: 0.5, velocity: info.velocity.x });
    }
  };
  const y = -index * 12;
  const scale = 1 - index * 0.05;
  return (
    <motion.div
      className="absolute inset-x-0 top-[14px]"
      style={{ height, x: top ? x : 0, rotate: top ? rot : 0, zIndex: 10 - index, touchAction: 'pan-y' }}
      animate={{ y, scale, opacity: index > 2 ? 0 : 1, filter: index === 0 ? 'brightness(1)' : `brightness(${1 - index * 0.18})` }}
      transition={calm ? { duration: 0.15 } : { type: 'spring', bounce: 0, duration: 0.55 }}
      drag={top && !calm ? 'x' : false}
      dragElastic={0.9}
      dragConstraints={{ left: 0, right: 0 }}
      dragMomentum={false}
      onDragEnd={end}
      whileTap={top ? { scale: 0.985 } : undefined}
    >
      {children}
    </motion.div>
  );
}

/** Flip a face over (Y axis, spring). Front and back share the same footprint. */
export function Flip({ flipped, front, back, height }: { flipped: boolean; front: ReactNode; back: ReactNode; height: number }) {
  const calm = useCalmMotion();
  return (
    <div className="relative h-full w-full" style={{ perspective: 1200, height }}>
      <motion.div className="relative h-full w-full" style={{ transformStyle: 'preserve-3d' }} animate={calm ? undefined : { rotateY: flipped ? 180 : 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.7 }}>
        <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', opacity: calm && flipped ? 0 : 1 }}>{front}</div>
        <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', transform: calm ? undefined : 'rotateY(180deg)', opacity: calm && !flipped ? 0 : 1 }}>{back}</div>
      </motion.div>
    </div>
  );
}
