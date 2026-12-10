import { useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { ThemeGradient } from '../lib/types';
import { CATEGORIES, categoryOf } from '../lib/types';
import { GRADIENTS, gradientCss } from '../lib/themes';
import { fmt, parseRupees } from '../lib/money';
import { lastWorkingDay, nice, todayIST, addMonths } from '../lib/dates';
import { useStore } from '../store';
import { signOutFirebase } from '../lib/firebase';
import { syncLabel, useSync } from '../lib/syncState';
import { MoneyInput, Icon, Segmented, Sheet, Switch, stagger, haptic, CardFace } from '../components/ui';

function Group({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section>
      <h2 className="t-label mb-2 px-4">{title}</h2>
      <div className="card divide-y divide-[var(--hairline)] overflow-hidden">{children}</div>
      {note && <p className="t-caption mt-2 px-4">{note}</p>}
    </section>
  );
}
function Row({ label, sub, children }: { label: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2.5">
      <span className="min-w-0"><span className="block text-[15px]">{label}</span>{sub && <span className="t-caption block">{sub}</span>}</span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

export default function Settings() {
  const s = useStore();
  const [confirmOut, setConfirmOut] = useState(false);
  const sync = useSync((x) => x.status);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipe, setWipe] = useState('');
  const [exporting, setExporting] = useState(false);
  const exportPdf = async () => {
    setExporting(true);
    try {
      const { exportLedgerPdf } = await import('../lib/pdf');
      const { accounts, txns } = useStore.getState();
      await exportLedgerPdf({ accounts, txns, name: s.user?.name, today });
    } catch { s.showToast('Could not make the PDF. Try again.'); }
    setExporting(false);
  };
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const counts = [plural(s.accounts.length, 'account'), plural(s.txns.length, 'entry').replace('entrys', 'entries'), plural(s.rules.length, 'repeating bill'), plural(s.trips.length, 'trip')].join(', ');
  const st = s.settings;
  const today = todayIST();
  const [custom, setCustom] = useState<ThemeGradient>(st.gradient.id === 'custom' ? st.gradient : { ...st.gradient, id: 'custom', name: 'Custom' });
  const [newShort, setNewShort] = useState({ label: '', category: 'food', accountId: s.accounts[0]?.id ?? '' });
  const preview = s.accounts.find((a) => a.art === 'theme') ?? s.accounts[0];
  const setGrad = (g: ThemeGradient) => { haptic(); s.setSettings({ gradient: g }); };

  return (
    <div className="mx-auto w-full max-w-[720px]">
      <motion.header {...stagger(0)} className="mb-6 flex items-center gap-4">
        <span className="grad grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full text-[22px] font-bold">
          {s.user?.photo ? <img src={s.user.photo} alt="" className="h-full w-full object-cover" /> : (s.user?.name ?? 'Y')[0]}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="t-title">Settings</h1>
          <p className="t-caption truncate">{s.user?.mode === 'demo' ? 'Sample data on this device' : s.user?.email ?? s.user?.name}</p>
          {s.user?.mode === 'google' && <p className="t-caption flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${sync === 'synced' ? 'bg-success' : 'bg-warning'}`} />{syncLabel(sync, true)}</p>}
        </div>
      </motion.header>

      <div className="flex flex-col gap-7">
        <motion.div {...stagger(1)}>
          <Group title="Look">
            <div className="p-4">
              {preview && <div className="mx-auto mb-4 max-w-[300px]"><CardFace a={{ ...preview, art: 'theme' }} balance={4285000} label="Preview" compact /></div>}
              <div className="grid grid-cols-4 gap-3">
                {GRADIENTS.map((g) => (
                  <button key={g.id} onClick={() => setGrad(g)} className="flex flex-col items-center gap-1.5">
                    <span className="sheen relative block aspect-[1.586] w-full rounded-[12px] transition-opacity duration-150 active:opacity-70" style={{ background: gradientCss(g), boxShadow: st.gradient.id === g.id ? '0 0 0 2px var(--card), 0 0 0 4px var(--ink)' : 'inset 0 1px 0 rgba(255,255,255,0.3)' }} />
                    <span className="text-[12px] font-medium text-ink-2">{g.name}</span>
                  </button>
                ))}
              </div>
              <div className="mt-5 rounded-[16px] bg-fill-1 p-3">
                <div className="mb-2 flex items-center justify-between"><span className="t-section">Your own gradient</span><button className="btn btn-primary btn-sm" onClick={() => setGrad(custom)}>Use</button></div>
                <div className="flex items-center gap-3">
                  {custom.stops.map((c, i) => (
                    <label key={i} className="relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-full" style={{ background: c, boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.25)' }}>
                      <input type="color" value={c} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`Colour ${i + 1}`} onChange={(e) => { const stops = [...custom.stops] as ThemeGradient['stops']; stops[i] = e.target.value; const g = { ...custom, stops }; setCustom(g); if (st.gradient.id === 'custom') s.setSettings({ gradient: g }); }} />
                    </label>
                  ))}
                  <div className="h-11 flex-1 rounded-[12px]" style={{ background: gradientCss(custom) }} />
                </div>
                <label className="mt-3 flex items-center gap-3 text-[13px] text-ink-2">Angle
                  <input type="range" min={0} max={360} value={custom.angle} className="flex-1 accent-[var(--g2)]" onChange={(e) => { const g = { ...custom, angle: +e.target.value }; setCustom(g); if (st.gradient.id === 'custom') s.setSettings({ gradient: g }); }} />
                  <span className="tnum w-10 text-right">{custom.angle}°</span>
                </label>
              </div>
            </div>
            <Row label="Appearance"><div className="w-[220px]"><Segmented id="ap" value={st.appearance} onChange={(v) => s.setSettings({ appearance: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Auto' }]} /></div></Row>
            <Row label="Motion" sub="Calm makes screen changes near-instant"><div className="w-[160px]"><Segmented id="mo" value={st.motion} onChange={(v) => s.setSettings({ motion: v })} options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Calm' }]} /></div></Row>
            <Row label="Haptics" sub="A light tap when you press buttons and switches (iPhone with iOS 17.4 or later, and Android)"><Switch label="Haptics" on={st.haptics} onChange={(v) => s.setSettings({ haptics: v })} /></Row>
            <Row label="Name on Today"><input className="field !h-9 !w-40" value={st.userName} onChange={(e) => s.setSettings({ userName: e.target.value })} /></Row>
          </Group>
        </motion.div>

        <motion.div {...stagger(2)}>
          <Group title="Payday and allowance" note={`Salary is expected on the last working day. This month that is ${nice(lastWorkingDay(today, st.holidayCalendar))}, next month ${nice(lastWorkingDay(addMonths(today, 1), st.holidayCalendar))}. Move a single month from Bills → Salary.`}>
            <Row label="Holidays to skip"><select className="field !h-9 !w-44" value={st.holidayCalendar} onChange={(e) => { s.setSettings({ holidayCalendar: e.target.value as typeof st.holidayCalendar }); }}>
              <option value="weekends">Weekends only</option><option value="india">India (national)</option><option value="switzerland">Switzerland</option></select></Row>
            <Row label="Safety buffer" sub="Kept out of the daily amount"><MoneyInput className="field !h-9 !w-28 text-right" defaultValue={st.bufferPaise / 100} onBlur={(e) => { const v = parseRupees(e.target.value); if (v !== undefined) s.setSettings({ bufferPaise: v }); }} /></Row>
            <Row label="Set aside for cards" sub={st.cardReserve === 'all' ? 'Every confirmed card spend' : 'Only the billed statement'}><div className="w-[170px]"><Segmented id="cr" value={st.cardReserve} onChange={(v) => s.setSettings({ cardReserve: v })} options={[{ value: 'all', label: 'All' }, { value: 'billed', label: 'Billed' }]} /></div></Row>
          </Group>
        </motion.div>

        <motion.div {...stagger(3)}>
          <Group title="AI">
            <Row label="Gemini" sub={`Built in · ${st.aiUsedToday.date === today ? st.aiUsedToday.count : 0} of ${st.aiDailyCap} used today on this device`}><span className="pill"><Icon name="Sparkles" size={12} /> On</span></Row>
            <Row label="Read typed entries and alerts"><Switch label="AI text" on={st.aiText} onChange={(v) => s.setSettings({ aiText: v })} /></Row>
            <Row label="Read receipt photos" sub="Photos are sent to Gemini and not kept"><Switch label="AI receipts" on={st.aiReceipts} onChange={(v) => s.setSettings({ aiReceipts: v })} /></Row>
            <Row label="Daily limit"><input className="field !h-9 !w-20 text-right" inputMode="numeric" value={st.aiDailyCap} onChange={(e) => s.setSettings({ aiDailyCap: Number(e.target.value) || 0 })} /></Row>
          </Group>
        </motion.div>

        <motion.div {...stagger(4)}>
          <Group title="Shortcuts on Today">
            {s.shortcuts.map((k, i) => (
              <Row key={k.id} label={k.label} sub={`${categoryOf(k.category).label} · ${s.accounts.find((a) => a.id === k.accountId)?.name ?? '?'}${k.amount ? ` · ${fmt(k.amount)}` : ''}`}>
                <span className="flex gap-1">
                  <button className="btn btn-quiet btn-icon !h-8 !w-8" disabled={i === 0} onClick={() => { const n = [...s.shortcuts]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; s.setShortcuts(n); }} aria-label="Move up"><Icon name="ChevronRight" size={14} className="-rotate-90" /></button>
                  <button className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => s.setShortcuts(s.shortcuts.filter((x) => x.id !== k.id))} aria-label="Remove"><Icon name="X" size={14} /></button>
                </span>
              </Row>
            ))}
            <div className="flex flex-wrap gap-2 p-3">
              <input className="field !h-10 flex-1 basis-28" placeholder="Label" value={newShort.label} onChange={(e) => setNewShort({ ...newShort, label: e.target.value })} />
              <select className="field !h-10 !w-auto" value={newShort.category} onChange={(e) => setNewShort({ ...newShort, category: e.target.value })}>{CATEGORIES.filter((c) => c.id !== 'debt').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              <select className="field !h-10 !w-auto" value={newShort.accountId} onChange={(e) => setNewShort({ ...newShort, accountId: e.target.value })}>{s.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              <button className="btn btn-primary btn-sm !h-10" disabled={!newShort.label} onClick={() => { s.setShortcuts([...s.shortcuts, { id: crypto.randomUUID(), ...newShort }]); setNewShort({ ...newShort, label: '' }); }}>Add</button>
            </div>
          </Group>
        </motion.div>

        {s.merchantRules.length > 0 && (
          <motion.div {...stagger(5)}>
            <Group title="Remembered merchants" note="Used before any AI call.">
              {s.merchantRules.map((r) => (
                <Row key={r.pattern} label={r.merchant} sub={`“${r.pattern}” → ${categoryOf(r.category).label}`}><button className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => s.removeMerchantRule(r.pattern)} aria-label="Forget"><Icon name="X" size={14} /></button></Row>
              ))}
            </Group>
          </motion.div>
        )}

        <motion.div {...stagger(6)}>
          <Group title="Data">
            <Row label="Download statement" sub="PDF of every account and entry"><button className="btn btn-quiet btn-sm" disabled={exporting} onClick={exportPdf}><Icon name="FileDown" size={14} /> {exporting ? 'Making…' : 'PDF'}</button></Row>
            <Row label="Start fresh" sub={s.user?.mode === 'google' ? 'Erase everything on all your devices' : 'Erase everything on this device'}><button className="btn btn-danger btn-sm" onClick={() => { haptic(); setWipe(''); setConfirmWipe(true); }}>Clear</button></Row>
          </Group>
          <Sheet open={confirmWipe} onClose={() => setConfirmWipe(false)} title="Erase everything?">
            <div className="flex flex-col gap-3">
              <div className="flex gap-3 rounded-[16px] bg-[var(--error-tint)] p-3.5 text-[14px] leading-relaxed">
                <Icon name="TriangleAlert" size={20} className="mt-0.5 shrink-0 text-error" />
                <span>This deletes {counts}{s.user?.mode === 'google' ? ' from your account, on this device and every other phone or computer you use' : ' from this device'}. It cannot be undone.</span>
              </div>
              <button className="btn btn-quiet h-[48px]" disabled={exporting} onClick={exportPdf}><Icon name="FileDown" size={16} /> {exporting ? 'Making PDF…' : 'Download a PDF first'}</button>
              <label className="mt-1"><span className="t-label">Type ERASE to confirm</span>
                <input className="field mt-1 uppercase" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Type ERASE to confirm" value={wipe} onChange={(e) => setWipe(e.target.value)} /></label>
              <button className="btn btn-danger h-[50px]" disabled={wipe.trim().toUpperCase() !== 'ERASE'} onClick={() => { haptic(20); setConfirmWipe(false); s.clearAll(); s.showToast('Everything was erased'); }}>Erase everything</button>
              <button className="btn btn-quiet h-[50px]" onClick={() => setConfirmWipe(false)}>Cancel</button>
            </div>
          </Sheet>
        </motion.div>

        <motion.div {...stagger(7)} className="pb-4">
          <button className="btn btn-quiet w-full" onClick={() => { haptic(); setConfirmOut(true); }}><Icon name="LogOut" size={16} /> Sign out</button>
          <Sheet open={confirmOut} onClose={() => setConfirmOut(false)} title="Sign out?">
            <div className="flex flex-col gap-3">
              <p className="text-[15px] text-ink-2">Your data stays saved in your Google account. Sign in again on any phone or computer to see it.</p>
              <button className="btn btn-danger h-[50px]" onClick={() => { haptic(); setConfirmOut(false); signOutFirebase(); s.signOut(); }}>Sign out</button>
              <button className="btn btn-quiet h-[50px]" onClick={() => setConfirmOut(false)}>Cancel</button>
            </div>
          </Sheet>
          <p className="t-caption mt-4 text-center">Expense Tracker 2.0 · © 2026 Hemanth</p>
        </motion.div>
      </div>
    </div>
  );
}
