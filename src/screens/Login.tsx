import { useEffect, useState } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { useStore } from '../store';
import { googleSignIn, explainAuthError } from '../lib/firebase';
import { useCalmMotion, useIsDesktop, spring } from '../components/ui';
import { Silk } from '../components/Silk';

/* Two cards drift on their own (CSS, off the main thread) and lean toward the pointer
   or the phone's tilt (springs). They fly in once on first paint. */

export default function Login() {
  const signIn = useStore((s) => s.signIn);
  const calm = useCalmMotion();
  const desktop = useIsDesktop();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const backX = useTransform(px, (v) => v * -14);
  const backY = useTransform(py, (v) => v * -10);
  const frontX = useTransform(px, (v) => v * 22);
  const frontY = useTransform(py, (v) => v * 16);
  const rotY = useTransform(px, (v) => v * 10);
  const rotX = useTransform(py, (v) => v * -8);

  useEffect(() => {
    if (calm) return;
    const move = (e: PointerEvent) => {
      animate(px, (e.clientX / innerWidth - 0.5) * 2, spring);
      animate(py, (e.clientY / innerHeight - 0.5) * 2, spring);
    };
    const tilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      animate(px, Math.max(-1, Math.min(1, e.gamma / 30)), spring);
      animate(py, Math.max(-1, Math.min(1, (e.beta - 45) / 30)), spring);
    };
    addEventListener('pointermove', move);
    addEventListener('deviceorientation', tilt);
    return () => { removeEventListener('pointermove', move); removeEventListener('deviceorientation', tilt); };
  }, [calm, px, py]);

  const google = async () => {
    setBusy(true); setErr('');
    try { signIn({ ...(await googleSignIn()), mode: 'google' }); }
    catch (e) { setErr(explainAuthError(e)); }
    setBusy(false);
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-black text-white" data-theme="dark" style={{ paddingTop: 'var(--safe-t)', paddingBottom: 'var(--safe-b)' }}>
      <div className="pointer-events-none absolute inset-0"><Silk intensity={1.1} /></div>
      <div className={`relative mx-auto flex w-full max-w-[1100px] flex-1 ${desktop ? 'flex-row items-center gap-10 px-12' : 'flex-col px-6'}`}>
        <div className={`relative ${desktop ? 'order-2 h-[560px] flex-1' : 'h-[52vh] min-h-[340px]'}`} style={{ perspective: 1200 }}>
          <motion.div className="absolute" style={{ x: backX, y: backY, rotateX: rotX, rotateY: rotY, left: desktop ? '8%' : '4%', top: desktop ? '14%' : '16%', width: desktop ? '78%' : '84%' }}
            initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, ease: 'easeOut', delay: 0.1 }}>
            <div className="float-a sheen grain relative aspect-[1.586] w-full overflow-hidden rounded-[26px]" style={{ background: 'linear-gradient(135deg,#55555b 0%,#2a2a2e 50%,#0e0e10 100%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 40px 80px -30px rgba(0,0,0,0.9)' }}>
              <CardDetails />
            </div>
          </motion.div>
          <motion.div className="absolute" style={{ x: frontX, y: frontY, rotateX: rotX, rotateY: rotY, left: desktop ? '18%' : '14%', top: desktop ? '36%' : '40%', width: desktop ? '80%' : '90%' }}
            initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, ease: 'easeOut', delay: 0.25 }}>
            <div className="float-b grad sheen grain relative aspect-[1.586] w-full overflow-hidden rounded-[26px]" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35), 0 50px 90px -30px color-mix(in srgb, var(--g2) 80%, transparent)' }}>
              <CardDetails />
            </div>
          </motion.div>
        </div>

        <motion.div className={`relative z-10 flex flex-col ${desktop ? 'order-1 w-[420px]' : 'mt-auto pb-8'}`}
          initial={calm ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.45 }}>
          <h1 className="text-[48px] font-bold leading-[1.02] tracking-[-0.045em] md:text-[64px]">Expense<br />Tracker</h1>
          <p className="mt-4 text-[18px] leading-snug text-white/70">Know what you can spend before payday.<br />Every card, every rupee, one calm screen.</p>
          <button onClick={google} disabled={busy} className="btn mt-9 h-[58px] w-full bg-white text-[17px] text-black">
            <GoogleG /> {busy ? 'Opening Google…' : 'Continue with Google'}
          </button>
          {import.meta.env.DEV && <button onClick={() => signIn({ name: 'Hemanth', mode: 'demo' })} className="btn mt-3 h-[52px] w-full text-[16px] text-white/85" style={{ background: 'rgba(255,255,255,0.1)' }}>
            Look around with sample data
          </button>}
          {err && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 rounded-[14px] bg-white/10 px-4 py-3 text-[14px] text-white/85">{err}</motion.p>}
          <p className="mt-6 text-center text-[12.5px] text-white/45">Amounts in INR. Your data stays private to your account.</p>
        </motion.div>
      </div>
    </div>
  );
}

function CardDetails() {
  return (
    <div className="relative z-[2] flex h-full flex-col justify-between p-[7%]">
      <div className="flex items-center gap-3">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="rotate-90 opacity-80"><path d="M8.5 16.5a5 5 0 0 1 7 0M5.5 13.5a9 9 0 0 1 13 0" /></svg>
        <span className="relative block h-[16%] min-h-[30px] w-[16%] min-w-[42px] rounded-[8px]" style={{ background: 'linear-gradient(135deg,#f1f3f8,#a9adb8)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.15)' }}>
          <span className="absolute inset-x-[6px] top-1/2 h-px bg-black/25" /><span className="absolute inset-y-[5px] left-1/2 w-px bg-black/25" /><span className="absolute inset-[8px] rounded-[3px] border border-black/25" />
        </span>
      </div>
      <div className="font-mono text-[13px] tracking-[0.2em] opacity-60">•••• •••• •••• 4821</div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
