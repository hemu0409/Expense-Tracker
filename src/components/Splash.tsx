import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { haptic, useCalmMotion } from './ui';

/* Launch animation, played every time the app opens (and when it comes back after a while).
   The two cards from the app icon swipe out and back in, then settle into the icon's pose:
   the dark card lifts up behind, the blue card drops a little in front. One haptic tick when
   they land, then the whole mark eases away and the app is there.

   Geometry comes straight from public/icon.svg (512 grid): cards are 300×190, r=28.
   Dark card centre (246,227) at −12°, blue card centre (266,291) at −6°. */

const W = 220;                // splash mark size in px
const k = W / 512;            // icon units → px
const CW = 300 * k, CH = 190 * k, R = 28 * k;
const dark = { x: (246 - 256) * k, y: (227 - 256) * k, r: -12 };
const blue = { x: (266 - 256) * k, y: (291 - 256) * k, r: -6 };

const EASE = [0.23, 1, 0.32, 1] as const;      // strong ease-out
const SWING = [0.77, 0, 0.175, 1] as const;    // strong ease-in-out for on-screen travel
const T = 1.15;                                 // card choreography length (s)
const times = [0, 0.3, 0.62, 1];                // start → swiped out → back in → logo pose

const AWAY_MS = 30_000; // replay when the app returns after this long in the background

export function Splash() {
  const calm = useCalmMotion();
  const [run, setRun] = useState(1);
  const [show, setShow] = useState(true);

  useEffect(() => {
    if (!show) return;
    const tick = setTimeout(() => haptic(14), calm ? 0 : T * 1000 * 0.95);
    const done = setTimeout(() => setShow(false), calm ? 550 : T * 1000 + 420);
    return () => { clearTimeout(tick); clearTimeout(done); };
  }, [show, run, calm]);

  useEffect(() => {
    let hiddenAt = 0;
    const vis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) { setRun((n) => n + 1); setShow(true); }
    };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={run}
          data-testid="splash"
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[200] grid place-items-center bg-black"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.32, ease: EASE } }}
        >
          <motion.div
            className="relative"
            style={{ width: W, height: W }}
            exit={{ scale: 0.94, transition: { duration: 0.32, ease: EASE } }}
          >
            {/* Dark card: swipes out left, comes back, lifts into place behind. */}
            <motion.div
              className="absolute left-1/2 top-1/2 overflow-hidden"
              style={{ width: CW, height: CH, marginLeft: -CW / 2, marginTop: -CH / 2, borderRadius: R,
                background: 'linear-gradient(135deg,#3a3a3c 0%,#1c1c1e 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14), 0 24px 48px -20px rgba(0,0,0,0.9)' }}
              initial={calm ? { x: dark.x, y: dark.y, rotate: dark.r, opacity: 0 } : { x: 0, y: 6, rotate: 0, opacity: 0 }}
              animate={calm
                ? { x: dark.x, y: dark.y, rotate: dark.r, opacity: 1, transition: { duration: 0.25 } }
                : { x: [0, -W * 0.62, -4, dark.x], y: [6, 2, 0, dark.y], rotate: [0, -20, -4, dark.r], opacity: [0, 1, 1, 1],
                    transition: { duration: T, times, ease: [EASE, SWING, EASE] } }}
            />
            {/* Blue card: swipes out right, comes back in front, drops a little. */}
            <motion.div
              className="absolute left-1/2 top-1/2 overflow-hidden"
              style={{ width: CW, height: CH, marginLeft: -CW / 2, marginTop: -CH / 2, borderRadius: R,
                background: 'linear-gradient(135deg,#3b82ff 0%,#1747e6 55%,#0a1f7a 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.3), 0 30px 60px -24px rgba(23,71,230,0.85)' }}
              initial={calm ? { x: blue.x, y: blue.y, rotate: blue.r, opacity: 0 } : { x: 0, y: 0, rotate: 0, opacity: 0 }}
              animate={calm
                ? { x: blue.x, y: blue.y, rotate: blue.r, opacity: 1, transition: { duration: 0.25 } }
                : { x: [0, W * 0.62, 4, blue.x], y: [0, -4, 0, blue.y], rotate: [0, 16, 3, blue.r], opacity: [0, 1, 1, 1],
                    transition: { duration: T, times, ease: [EASE, SWING, EASE] } }}
            >
              {/* The chip, as on the icon. */}
              <span className="absolute rounded-[4px]" style={{ left: (150 - 116) * k, top: (246 - 196) * k, width: 54 * k, height: 40 * k, background: 'rgba(223,230,245,0.9)' }} />
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
