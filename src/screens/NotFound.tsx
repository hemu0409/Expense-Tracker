import { motion } from 'motion/react';
import { Silk } from '../components/Silk';
import { Icon } from '../components/ui';

/** Any address other than the app's own lands here instead of a blank or broken page. */
export default function NotFound() {
  return (
    <div className="relative grid min-h-[100dvh] place-items-center overflow-hidden px-6">
      <div className="pointer-events-none fixed inset-0"><Silk intensity={0.9} /><div className="silk-scrim absolute inset-0" /></div>
      <motion.main initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="relative z-10 flex max-w-[360px] flex-col items-center text-center">
        <div className="silk-text tnum text-[96px] font-bold leading-none tracking-[-0.06em]">404</div>
        <h1 className="t-title mt-4">This page does not exist</h1>
        <p className="mt-2 text-[15px] text-ink-2">The link may be old or mistyped. Your accounts and entries are safe.</p>
        <a href="/" className="btn mt-6 h-[50px] bg-white px-6 text-[16px] text-black"><Icon name="House" size={18} /> Go to Expense Tracker</a>
      </motion.main>
    </div>
  );
}
