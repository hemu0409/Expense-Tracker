import { lazy, Suspense, useEffect, useState } from 'react';
import { Splash } from './components/Splash';
import { syncLabel, useSync } from './lib/syncState';
import { AnimatePresence, motion } from 'motion/react';
import { useStore, type Tab } from './store';
import { applyTheme } from './lib/themes';
import { Icon, Toast, useCalmMotion, useIsDesktop, haptic, spring } from './components/ui';
import Login from './screens/Login';
import Today from './screens/Today';
import { Silk } from './components/Silk';
import { debtReminders } from './lib/debts';
import { todayIST } from './lib/dates';

const Accounts = lazy(() => import('./screens/Accounts'));
const Bills = lazy(() => import('./screens/Bills'));
const Trips = lazy(() => import('./screens/Trips'));
const Borrow = lazy(() => import('./screens/Borrow'));
const Insights = lazy(() => import('./screens/Insights'));
const Settings = lazy(() => import('./screens/Settings'));
const Advisor = lazy(() => import('./screens/Advisor'));

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'today', label: 'Today', icon: 'House' },
  { id: 'accounts', label: 'Accounts', icon: 'Wallet' },
  { id: 'bills', label: 'Bills', icon: 'CalendarDays' },
  { id: 'trips', label: 'Trips', icon: 'TicketsPlane' },
  { id: 'borrow', label: 'Borrow', icon: 'HandCoins' },
  { id: 'advisor', label: 'Advisor', icon: 'ShieldCheck' },
  { id: 'insights', label: 'Insights', icon: 'ChartPie' },
];
// Phones get five tabs; Trips and Borrow are round buttons beside your profile on Today.
const PHONE_TABS = TABS.filter((t) => t.id !== 'trips' && t.id !== 'borrow');

export default function App() {
  const user = useStore((s) => s.user);
  const settings = useStore((s) => s.settings);
  const runCatchUp = useStore((s) => s.runCatchUp);

  useEffect(() => {
    applyTheme(settings.gradient, settings.appearance, settings.motion);
    if (settings.appearance !== 'system') return;
    const m = matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme(settings.gradient, settings.appearance, settings.motion);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [settings.gradient, settings.appearance, settings.motion]);

  // Catch up repeating entries on open and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!user) return;
    const n = runCatchUp();
    if (n) useStore.getState().showToast(`${n} repeating entr${n === 1 ? 'y' : 'ies'} added`);
    const vis = () => document.visibilityState === 'visible' && runCatchUp();
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [user, runCatchUp]);

  return (
    <>
    <Splash />
    <AnimatePresence mode="wait">
      {user ? (
        <motion.div key="app" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}><Shell /></motion.div>
      ) : (
        <motion.div key="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.02 }} transition={{ duration: 0.35 }}><Login /></motion.div>
      )}
    </AnimatePresence>
    </>
  );
}

function Shell() {
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const tripOn = useStore((s) => s.trips.some((t) => t.status === 'active'));
  const debts = useStore((s) => s.debts);
  const dueSoon = debtReminders(debts, todayIST()).length;
  const user = useStore((s) => s.user);
  const desktop = useIsDesktop();
  const calm = useCalmMotion();
  const [online, setOnline] = useState(navigator.onLine);
  const syncStatus = useSync((x) => x.status);
  const google = useStore((x) => x.user?.mode === 'google');
  const syncText = online || google ? syncLabel(syncStatus, google) : 'Offline · saving on this device';
  const syncOk = google ? syncStatus === 'synced' : online;
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener('online', on); addEventListener('offline', on);
    return () => { removeEventListener('online', on); removeEventListener('offline', on); };
  }, []);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab]);

  // Tapping the current tab scrolls back to the top, like iOS. Switching tabs starts at the top.
  const go = (t: Tab) => {
    haptic();
    if (t === tab) { window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); return; }
    setTab(t);
    window.scrollTo({ top: 0 });
  };
  const Screen = { today: Today, accounts: Accounts, bills: Bills, trips: Trips, borrow: Borrow, insights: Insights, advisor: Advisor, settings: Settings }[tab];

  return (
    <div className="relative min-h-[100dvh]">
      <div className="pointer-events-none fixed inset-0 z-0"><Silk intensity={0.8} /><div className="silk-scrim absolute inset-0" /></div>
      {desktop && (
        <aside className="glass fixed inset-y-3 left-3 z-30 flex w-[232px] flex-col rounded-[24px] p-3">
          <div className="mb-6 flex items-center gap-2.5 px-2 pt-2">
            <img src="/icon.svg" alt="" className="h-9 w-9 rounded-[10px]" />
            <div><div className="text-[15px] font-semibold tracking-[-0.01em]">Expense Tracker</div><div className="t-caption">{user?.mode === 'demo' ? 'Sample data' : user?.name}</div></div>
          </div>
          <nav className="flex flex-col gap-0.5">
            {[...TABS, { id: 'settings' as Tab, label: 'Settings', icon: 'Settings' }].map((t) => (
              <button key={t.id} onClick={() => go(t.id)} className="relative flex h-[40px] items-center gap-3 rounded-[12px] px-3 text-[14.5px] font-medium transition-colors">
                {tab === t.id && <motion.span layoutId="side-pill" className="absolute inset-0 rounded-[12px] bg-fill-2" transition={spring} />}
                <Icon name={t.icon} size={18} className={`relative ${tab === t.id ? 'text-ink' : 'text-ink-2'}`} />
                <span className={`relative ${tab === t.id ? 'text-ink' : 'text-ink-2'}`}>{t.label}</span>
                {t.id === 'trips' && tripOn && <span className="relative ml-auto rounded-full bg-[var(--g1)] px-2 py-0.5 text-[10.5px] font-bold text-black">On</span>}
                {t.id === 'borrow' && dueSoon > 0 && <span className="relative ml-auto rounded-full bg-[var(--warning)] px-2 py-0.5 text-[10.5px] font-bold text-black" aria-hidden title={`${dueSoon} due soon`}>{dueSoon}</span>}
              </button>
            ))}
          </nav>
          <div className="mt-auto rounded-[16px] bg-fill-1 p-3">
            <div className="flex items-center gap-2 text-[13px] font-medium"><span className={`h-2 w-2 shrink-0 rounded-full ${syncOk ? 'bg-success' : 'bg-warning'}`} />{syncText}</div>
          </div>
        </aside>
      )}

      {!online && !desktop && (
        <div className="glass fixed left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium" style={{ top: 'calc(8px + var(--safe-t))' }}><Icon name="WifiOff" size={13} /> Offline · entries are saved</div>
      )}

      <main className="relative z-10 px-5 pb-[calc(120px+var(--safe-b))] md:px-10 md:pb-16" style={{ paddingTop: 'calc(20px + var(--safe-t))', marginLeft: desktop ? 256 : 0 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: calm ? 0.12 : 0.24, ease: 'easeOut' }} className={desktop ? 'pt-6' : ''}>
            <Suspense fallback={<div className="h-[60vh]" />}><Screen /></Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {!desktop && (
        <nav className="glass fixed inset-x-3 z-40 flex h-[66px] items-stretch rounded-[26px] px-1.5" style={{ bottom: 'calc(10px + var(--safe-b))' }}>
          {PHONE_TABS.map((t) => (
            <button key={t.id} onClick={() => go(t.id)} className="relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold" aria-current={tab === t.id ? 'page' : undefined}>
              {tab === t.id && <motion.span layoutId="tab-pill" className="absolute inset-x-1 inset-y-1.5 rounded-[20px] bg-fill-1" transition={spring} />}
              <motion.span className="relative" animate={{ y: tab === t.id ? -1 : 0, scale: tab === t.id ? 1.08 : 1 }} transition={spring}>
                <Icon name={t.icon} size={22} className={tab === t.id ? 'text-accent-1' : 'text-ink-2'} strokeWidth={tab === t.id ? 2.3 : 1.9} />
              </motion.span>
              <span className={`relative ${tab === t.id ? 'text-ink' : 'text-ink-2'}`}>{t.label}</span>
            </button>
          ))}
        </nav>
      )}
      <Toast />
    </div>
  );
}
