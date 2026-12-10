import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useStore } from '../store';
import { fmt, parseRupees } from '../lib/money';
import { nice, todayIST } from '../lib/dates';
import {
  FUND, TRIP_CATEGORIES, balances, fundCollected, fundLeft, fundSpent, fundTarget, putIn, byCategory, byDay, dayLabel, isUpiId, settleUp, shareOf, tripCategory, tripTotal, upiLink,
  type Trip, type TripExpense, type TripFund, type TripMember, type TripSplit,
} from '../lib/trips';
import { Empty, Icon, MoneyInput, Segmented, Sheet, Switch, haptic, stagger } from '../components/ui';

/* Group trips: a separate little ledger for a trip with friends. While a trip is on,
   the app opens here. Nothing here touches your personal accounts or daily amount. */

const uid = () => crypto.randomUUID();

function Avatar({ m, size = 36 }: { m: TripMember; size?: number }) {
  const hue = [...(m.name.trim().toLowerCase() || m.id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-bold" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hue} 70% 55% / 0.2)`, color: `hsl(${hue} 80% 68%)` }}>
      {m.name.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

function CatBadge({ id, size = 40 }: { id: string; size?: number }) {
  const c = tripCategory(id);
  return (
    <span className="grid shrink-0 place-items-center rounded-[12px]" style={{ width: size, height: size, background: `${c.color}29`, color: c.color }}>
      <Icon name={c.icon} size={Math.round(size * 0.46)} />
    </span>
  );
}

export default function Trips() {
  const s = useStore();
  const active = s.trips.find((t) => t.status === 'active');
  const past = s.trips.filter((t) => t.status === 'ended');
  const [viewId, setViewId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Trip | 'new' | null>(null);
  const viewing = viewId ? s.trips.find((t) => t.id === viewId) : undefined;
  const trip = viewing ?? active;

  return (
    <div className="mx-auto w-full max-w-[980px]">
      {trip ? (
        <TripView key={trip.id} trip={trip} onBack={viewing ? () => setViewId(null) : undefined} onEdit={() => setEditing(trip)} />
      ) : (
        <>
          <motion.header {...stagger(0)} className="mb-5">
            <h1 className="t-display">Trips</h1>
            <p className="mt-1 text-[15px] text-ink-2">Split a trip with friends. Kept apart from your own money.</p>
          </motion.header>
          <motion.div {...stagger(1)}>
            <Empty
              icon="TicketsPlane"
              title="Going somewhere together?"
              body="Start a trip, add your friends, and log who paid for what. At the end it works out the fewest payments to settle everyone."
              action={<button className="btn btn-accent h-[50px] px-6" onClick={() => { haptic(); setEditing('new'); }}><Icon name="Plus" size={18} /> Start a trip</button>}
            />
          </motion.div>
        </>
      )}

      {!viewing && (past.length > 0 || trip) && (
        <motion.section {...stagger(8)} className="mt-8">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="t-section">Past trips</h2>
            {trip && <button className="btn btn-quiet btn-sm" onClick={() => { haptic(); setEditing('new'); }}><Icon name="Plus" size={14} /> New trip</button>}
          </div>
          {past.length === 0 && <p className="t-caption px-1">Trips you end show up here.</p>}
          <div className="flex flex-col gap-2">
            {past.map((t) => {
              const open = settleUp(t).length;
              return (
                <button key={t.id} className="card flex items-center gap-3 p-3.5 text-left" onClick={() => { haptic(); setViewId(t.id); window.scrollTo({ top: 0 }); }}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-fill-1"><Icon name="Luggage" size={19} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{t.name}</span>
                    <span className="t-caption block truncate">{nice(t.start)}{t.end ? ` – ${nice(t.end)}` : ''} · {t.members.length} people{open ? ` · ${open} to settle` : ' · settled'}</span>
                  </span>
                  <span className="tnum font-semibold">{fmt(tripTotal(t))}</span>
                </button>
              );
            })}
          </div>
        </motion.section>
      )}

      <TripEditor trip={editing} onClose={() => setEditing(null)} onSaved={(id) => { if (viewing && id !== viewing.id) setViewId(null); }} />
    </div>
  );
}

/* ---------------- One trip ---------------- */

function TripView({ trip, onBack, onEdit }: { trip: Trip; onBack?: () => void; onEdit: () => void }) {
  const s = useStore();
  const today = todayIST();
  const [seg, setSeg] = useState<'expenses' | 'fund' | 'balances' | 'summary'>(() => (trip.fund && fundCollected(trip) < fundTarget(trip) ? 'fund' : 'expenses'));
  const [exp, setExp] = useState<TripExpense | 'new' | null>(null);
  const [pay, setPay] = useState<{ from: string; to: string; amount: number } | 'new' | null>(null);
  const [ending, setEnding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const ended = trip.status === 'ended';
  const me = trip.members.find((m) => m.me) ?? trip.members[0];
  const who = (id: string) => trip.members.find((m) => m.id === id);
  const name = (id: string) => (id === FUND ? 'Trip fund' : id === me?.id ? 'You' : who(id)?.name ?? 'Someone');
  const total = tripTotal(trip);
  const bal = useMemo(() => balances(trip), [trip]);
  const plan = useMemo(() => settleUp(trip), [trip]);
  const mine = bal.find((b) => b.id === me?.id);
  const perHead = Math.round(total / Math.max(1, trip.members.length));

  const share = async () => {
    haptic();
    const lines = [
      `${trip.name}: ${fmt(total)} spent, ${fmt(perHead)} a head`,
      '',
      plan.length ? 'To settle up:' : 'Everyone is settled.',
      ...plan.map((p) => `• ${who(p.from)?.name} pays ${who(p.to)?.name} ${fmt(p.amount)}${who(p.to)?.upi ? ` (UPI ${who(p.to)!.upi})` : ''}`),
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) await navigator.share({ title: trip.name, text });
      else { await navigator.clipboard.writeText(text); s.showToast('Summary copied'); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { try { await navigator.clipboard.writeText(text); s.showToast('Summary copied'); } catch { s.showToast('Could not share'); } }
    }
  };
  const pdf = async () => {
    haptic(); setExporting(true);
    try { const { exportTripPdf } = await import('../lib/pdf'); await exportTripPdf(trip, today); }
    catch { s.showToast('Could not make the PDF. Try again.'); }
    setExporting(false);
  };

  return (
    <>
      <motion.header {...stagger(0)} className="mb-4">
        {onBack && <button className="mb-3 flex items-center gap-1 text-[14px] font-medium text-ink-2" onClick={onBack}><Icon name="ChevronLeft" size={17} /> Trips</button>}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-2">
              <span className={`pill ${ended ? '' : 'text-[var(--g1)]'}`}><Icon name={ended ? 'Flag' : 'TicketsPlane'} size={12} /> {ended ? 'Ended' : 'Trip on'}</span>
              <span className="t-caption">{dayLabel(trip, today)}</span>
            </div>
            <h1 className="t-title break-words">{trip.name}</h1>
            <p className="t-caption">{nice(trip.start, today)}{trip.end ? ` – ${nice(trip.end, today)}` : ''}</p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button className="btn btn-quiet btn-icon" onClick={share} aria-label="Share summary"><Icon name="Share2" size={17} /></button>
            <button className="btn btn-quiet btn-icon" onClick={pdf} disabled={exporting} aria-label="Download trip PDF"><Icon name="FileDown" size={17} /></button>
            {!ended && <button className="btn btn-quiet btn-icon" onClick={() => { haptic(); onEdit(); }} aria-label="Edit trip"><Icon name="Pencil" size={16} /></button>}
          </div>
        </div>
        <div className="mt-3 flex -space-x-2">
          {trip.members.map((m) => <span key={m.id} className="rounded-full ring-2 ring-[var(--canvas)]"><Avatar m={m} size={32} /></span>)}
          <span className="t-caption self-center pl-4">{trip.members.length} people</span>
        </div>
      </motion.header>

      <motion.section {...stagger(1)} className="card mb-4 p-5">
        {trip.fund ? (() => {
          const collected = fundCollected(trip), target = fundTarget(trip), spent = fundSpent(trip), left = fundLeft(trip);
          const due = trip.members.filter((m) => putIn(trip, m.id) < trip.fund!.perHead).length;
          return (
            <>
              <div className="t-label">Left in trip fund</div>
              <div className="tnum text-[40px] font-bold leading-tight tracking-[-0.04em]" style={{ color: left < 0 ? 'var(--error)' : undefined }}>{fmt(left)}</div>
              <div className="t-caption">{fmt(collected)} collected of {fmt(target)} · {fmt(spent)} spent{left > 0 ? ` · ${fmt(Math.floor(left / trip.members.length))} a head left` : ''}</div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-fill-1" role="progressbar" aria-label="Fund spent" aria-valuenow={collected ? Math.round((spent / collected) * 100) : 0}>
                <div className="h-full rounded-full" style={{ width: `${collected ? Math.min(100, (spent / collected) * 100) : 0}%`, background: left < 0 ? 'var(--error)' : left < collected * 0.2 ? 'var(--warning)' : 'var(--grad)' }} />
              </div>
              {left < 0 && <p className="mt-2 text-[13.5px] text-error">The fund is short by {fmt(-left)}. Collect more from everyone in Fund.</p>}
              {left >= 0 && collected > 0 && left < collected * 0.2 && <p className="mt-2 text-[13.5px] text-warning">Running low. Collect more in Fund before the next big spend.</p>}
              {due > 0 && !ended && <button className="btn btn-quiet btn-sm mt-3" onClick={() => { haptic(); setSeg('fund'); }}><Icon name="Users" size={14} /> {due} still to put in {fmt(target - collected)}</button>}
              <div className="t-caption mt-3">Trip total {fmt(total)} · {fmt(perHead)} a head · {trip.expenses.length} expense{trip.expenses.length === 1 ? '' : 's'}</div>
            </>
          );
        })() : (
          <>
            <div className="t-label">Trip total</div>
            <div className="tnum text-[40px] font-bold leading-tight tracking-[-0.04em]">{fmt(total)}</div>
            <div className="t-caption">{fmt(perHead)} a head · {trip.expenses.length} expense{trip.expenses.length === 1 ? '' : 's'}</div>
          </>
        )}
        {mine && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-[16px] bg-fill-1 px-4 py-3">
            <div>
              <div className="t-label">{trip.fund ? `You put in ${fmt(mine.put)}${mine.paid ? ` + paid ${fmt(mine.paid)}` : ''}` : `You paid ${fmt(mine.paid)}`} · your share {fmt(mine.share)}</div>
              <div className="text-[17px] font-semibold" style={{ color: mine.net > 0 ? 'var(--success)' : mine.net < 0 ? 'var(--error)' : undefined }}>
                {mine.net > 0 ? (trip.fund && !ended ? `${fmt(mine.net)} of yours still unspent` : `You get back ${fmt(mine.net)}`) : mine.net < 0 ? `You owe ${fmt(-mine.net)}` : 'You are settled'}
              </div>
            </div>
            <Icon name={mine.net === 0 ? 'CircleCheckBig' : 'HandCoins'} size={24} className="shrink-0 text-ink-2" />
          </div>
        )}
      </motion.section>

      {ended ? (
        <motion.div {...stagger(2)} className="card mb-5 flex flex-col gap-2 p-4">
          <p className="text-[14px] text-ink-2">{plan.length ? `This trip has ended with ${plan.length} payment${plan.length > 1 ? 's' : ''} still to settle. You can still mark them paid.` : 'This trip has ended and everyone is settled.'}</p>
          <div className="flex gap-2">
            <button className="btn btn-quiet flex-1" onClick={() => { haptic(); s.reopenTrip(trip.id); }}><Icon name="RotateCcw" size={15} /> Reopen trip</button>
            <button className="btn btn-danger flex-1" onClick={() => { haptic(); setDeleting(true); }}><Icon name="Trash2" size={15} /> Delete</button>
          </div>
        </motion.div>
      ) : (
        <motion.div {...stagger(2)} className="mb-5 grid grid-cols-2 gap-3">
          <button className="btn h-[54px] bg-white text-[16px] text-black shadow-[0_10px_30px_-10px_rgba(255,255,255,0.35)]" onClick={() => { haptic(); setExp('new'); }}><Icon name="Plus" size={19} /> Add expense</button>
          <button className="btn glass-pill h-[54px] text-[16px]" onClick={() => { haptic(); setSeg('balances'); }}><Icon name="HandCoins" size={18} className="text-[var(--g1)]" /> Settle up</button>
        </motion.div>
      )}

      <motion.div {...stagger(3)} className="mb-4"><Segmented id="tripseg" value={seg} onChange={setSeg} options={[{ value: 'expenses', label: 'Expenses' }, ...(trip.fund ? [{ value: 'fund' as const, label: 'Fund' }] : []), { value: 'balances', label: 'Balances' }, { value: 'summary', label: 'Summary' }]} /></motion.div>

      {seg === 'expenses' && (
        <motion.div {...stagger(4)} className="flex flex-col gap-5">
          {trip.expenses.length === 0 && <p className="card p-5 text-center text-[14px] text-ink-2">No expenses yet. Add the first one: the stay, the train tickets, the first dinner.</p>}
          {byDay(trip).map(([d, list]) => (
            <section key={d}>
              <div className="mb-2 flex justify-between px-1 text-[13px] font-semibold text-ink-2"><span>{nice(d, today)}</span><span className="tnum">{fmt(list.reduce((n, e) => n + e.amount, 0))}</span></div>
              <div className="card divide-y divide-[var(--hairline)] overflow-hidden">
                {list.map((e) => {
                  const sh = shareOf(e);
                  const ids = Object.keys(sh).filter((k) => sh[k] > 0);
                  const myShare = me ? sh[me.id] ?? 0 : 0;
                  return (
                    <button key={e.id} className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => { haptic(); setExp(e); }} disabled={ended} aria-label={`${e.title}, ${fmt(e.amount)}`}>
                      <CatBadge id={e.category} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.title}</span>
                        <span className="t-caption block truncate">{name(e.paidBy)} paid · {ids.length === trip.members.length ? 'split with everyone' : ids.length === 1 ? `for ${name(ids[0])}` : `split ${ids.length} ways`}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="tnum block font-semibold">{fmt(e.amount)}</span>
                        {myShare > 0 && <span className="t-caption tnum block">you {fmt(myShare)}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </motion.div>
      )}

      {seg === 'balances' && (
        <motion.div {...stagger(4)} className="flex flex-col gap-5">
          <section>
            <h2 className="t-section mb-2 px-1">{plan.length ? 'Fewest payments to settle' : 'All settled'}</h2>
            {plan.length === 0 && <p className="card p-4 text-[14px] text-ink-2">{trip.expenses.length ? 'Nobody owes anybody. Nice.' : 'Add expenses and the payments to settle show up here.'}</p>}
            <div className="flex flex-col gap-2">
              {plan.map((p) => {
                const to = who(p.to);
                const iPay = p.from === me?.id;
                return (
                  <div key={`${p.from}-${p.to}`} className="card p-4">
                    <div className="flex items-center gap-3">
                      <Avatar m={who(p.from)!} />
                      <div className="min-w-0 flex-1 text-[15px]"><b>{name(p.from)}</b> {iPay ? 'pay' : 'pays'} <b>{name(p.to)}</b></div>
                      <span className="tnum text-[17px] font-bold">{fmt(p.amount)}</span>
                    </div>
                    <div className="mt-3 flex gap-2">
                      {iPay && to?.upi && <a className="btn btn-accent btn-sm flex-1" href={upiLink(to.upi, to.name, p.amount, trip.name)} onClick={() => haptic()}><Icon name="Smartphone" size={14} /> Pay by UPI</a>}
                      <button className="btn btn-quiet btn-sm flex-1" onClick={() => { haptic(); setPay(p); }}><Icon name="Check" size={14} /> Mark as paid</button>
                    </div>
                    {iPay && !to?.upi && <p className="t-caption mt-2">Add {to?.name}'s UPI ID in Edit trip to pay from here.</p>}
                  </div>
                );
              })}
            </div>
            <button className="btn btn-quiet btn-sm mt-3" onClick={() => { haptic(); setPay('new'); }}><Icon name="Plus" size={14} /> Record another payment</button>
          </section>

          <section>
            <h2 className="t-section mb-2 px-1">Everyone</h2>
            <div className="card divide-y divide-[var(--hairline)] overflow-hidden">
              {bal.map((b) => (
                <div key={b.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar m={who(b.id)!} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{who(b.id)?.name}{b.id === me?.id ? ' (you)' : ''}</span>
                    <span className="t-caption block">{trip.fund ? `Put in ${fmt(b.put)}${b.paid ? ` · paid ${fmt(b.paid)}` : ''}` : `Paid ${fmt(b.paid)}`} · share {fmt(b.share)}</span>
                  </span>
                  <span className="tnum shrink-0 text-right text-[14px] font-semibold" style={{ color: b.net > 0 ? 'var(--success)' : b.net < 0 ? 'var(--error)' : 'var(--ink-2)' }}>
                    {b.net > 0 ? `gets ${fmt(b.net)}` : b.net < 0 ? `owes ${fmt(-b.net)}` : 'settled'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {trip.settlements.length > 0 && (
            <section>
              <h2 className="t-section mb-2 px-1">Payments made</h2>
              <div className="card divide-y divide-[var(--hairline)] overflow-hidden">
                {[...trip.settlements].reverse().map((x) => (
                  <div key={x.id} className="flex items-center gap-3 px-4 py-3">
                    <Icon name="ArrowRightLeft" size={17} className="shrink-0 text-ink-2" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px]">{name(x.from)} → {name(x.to)}</span><span className="t-caption">{nice(x.date, today)}</span></span>
                    <span className="tnum font-semibold">{fmt(x.amount)}</span>
                    <button className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => { haptic(); s.deleteSettlement(trip.id, x.id); }} aria-label="Remove payment"><Icon name="X" size={14} /></button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </motion.div>
      )}

      {seg === 'fund' && trip.fund && <FundPanel trip={trip} ended={ended} />}
      {seg === 'summary' && <Summary trip={trip} />}

      {!ended && (
        <motion.div {...stagger(6)} className="mt-8">
          <button className="btn btn-quiet h-[50px] w-full" onClick={() => { haptic(); setEnding(true); }}><Icon name="Flag" size={16} /> End trip</button>
          <p className="t-caption mt-2 text-center">Ending keeps everything; the app goes back to your normal Today.</p>
        </motion.div>
      )}

      <ExpenseSheet trip={trip} value={exp} onClose={() => setExp(null)} />
      <PaymentSheet trip={trip} value={pay} onClose={() => setPay(null)} />

      <Sheet open={ending} onClose={() => setEnding(false)} title="End this trip?">
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-ink-2">{plan.length ? `${plan.length} payment${plan.length > 1 ? 's are' : ' is'} still open. You can still mark them paid after the trip ends.` : 'Everyone is settled.'} The trip moves to Past trips and nothing is deleted.</p>
          <button className="btn btn-primary h-[50px]" onClick={() => { haptic(); setEnding(false); s.endTrip(trip.id); s.setTab('today'); }}>End trip</button>
          <button className="btn btn-quiet h-[50px]" onClick={() => setEnding(false)}>Not yet</button>
        </div>
      </Sheet>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title="Delete this trip?">
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-ink-2">All {trip.expenses.length} expenses and payments in “{trip.name}” are removed from this device. Download the PDF first if anyone may need it.</p>
          <button className="btn btn-quiet h-[48px]" onClick={pdf} disabled={exporting}><Icon name="FileDown" size={16} /> Download PDF first</button>
          <button className="btn btn-danger h-[50px]" onClick={() => { haptic(20); setDeleting(false); onBack?.(); s.deleteTrip(trip.id); }}>Delete trip</button>
          <button className="btn btn-quiet h-[50px]" onClick={() => setDeleting(false)}>Cancel</button>
        </div>
      </Sheet>
    </>
  );
}

function Summary({ trip }: { trip: Trip }) {
  const total = tripTotal(trip);
  const cats = byCategory(trip);
  const bal = balances(trip);
  const days = byDay(trip).map(([d, l]) => ({ d, v: l.reduce((n, e) => n + e.amount, 0) })).reverse();
  const maxDay = Math.max(1, ...days.map((x) => x.v));
  const who = (id: string) => trip.members.find((m) => m.id === id)!;
  if (!trip.expenses.length) return <p className="card p-5 text-center text-[14px] text-ink-2">The summary fills in as you add expenses.</p>;
  return (
    <motion.div {...stagger(4)} className="flex flex-col gap-5">
      <section className="card p-4">
        <h2 className="t-section mb-3">Where the money went</h2>
        <div className="flex flex-col gap-3">
          {cats.map((c) => (
            <div key={c.id} className="flex items-center gap-3">
              <CatBadge id={c.id} size={34} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex justify-between text-[14px]"><span>{tripCategory(c.id).label}</span><span className="tnum font-semibold">{fmt(c.v)}</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-fill-1"><div className="h-full rounded-full" style={{ width: `${(c.v / total) * 100}%`, background: tripCategory(c.id).color }} /></div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="card p-4">
        <h2 className="t-section mb-3">Who paid upfront</h2>
        <div className="flex flex-col gap-3">
          {trip.fund && fundSpent(trip) > 0 && (
            <div className="flex items-center gap-3">
              <span className="grad grid h-8 w-8 shrink-0 place-items-center rounded-full"><Icon name="Wallet" size={15} /></span>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex justify-between text-[14px]"><span>Trip fund</span><span className="tnum font-semibold">{fmt(fundSpent(trip))}</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-fill-1"><div className="h-full rounded-full" style={{ width: `${(fundSpent(trip) / total) * 100}%`, background: 'var(--grad)' }} /></div>
              </div>
            </div>
          )}
          {[...bal].filter((b) => !trip.fund || b.paid > 0).sort((a, b) => b.paid - a.paid).map((b) => (
            <div key={b.id} className="flex items-center gap-3">
              <Avatar m={who(b.id)} size={32} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex justify-between text-[14px]"><span className="truncate">{who(b.id).name}</span><span className="tnum font-semibold">{fmt(b.paid)}</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-fill-1"><div className="h-full rounded-full" style={{ width: `${total ? (b.paid / total) * 100 : 0}%`, background: 'var(--grad)' }} /></div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="card p-4">
        <h2 className="t-section mb-3">Day by day</h2>
        <div className="flex h-[120px] items-end gap-1.5">
          {days.map((x) => (
            <div key={x.d} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${x.d}: ${fmt(x.v)}`}>
              <div className="w-full max-w-[34px] rounded-t-[6px]" style={{ height: `${Math.max(4, (x.v / maxDay) * 92)}px`, background: 'var(--grad)' }} />
              <span className="text-[10px] text-ink-3">{new Date(x.d + 'T00:00:00').getDate()}</span>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
}

/* ---------------- Trip fund: who has put money in ---------------- */

function FundPanel({ trip, ended }: { trip: Trip; ended: boolean }) {
  const s = useStore();
  const today = todayIST();
  const fund = trip.fund!;
  const [more, setMore] = useState(false);
  const [extra, setExtra] = useState('');
  const keeper = trip.members.find((m) => m.id === fund.holder);
  const me = trip.members.find((m) => m.me);
  const nm = (id: string) => (id === me?.id ? 'You' : trip.members.find((m) => m.id === id)?.name ?? '');
  const save = (f: TripFund, toast: string) => { s.saveTrip({ ...trip, fund: f }); s.showToast(toast, true); };
  const collected = fundCollected(trip), target = fundTarget(trip);
  const add = (member: string, amount: number) => {
    haptic(12);
    save({ ...fund, contributions: [...fund.contributions, { id: uid(), member, amount, date: today, createdAt: Date.now() }] }, `${nm(member)} put in ${fmt(amount)}`);
  };
  const undoLast = (member: string) => {
    const last = [...fund.contributions].reverse().find((c) => c.member === member);
    if (!last) return;
    haptic();
    save({ ...fund, contributions: fund.contributions.filter((c) => c.id !== last.id) }, `Removed ${fmt(last.amount)} from ${nm(member)}`);
  };
  const extraPaise = parseRupees(extra) ?? 0;

  return (
    <motion.div {...stagger(4)} className="flex flex-col gap-4">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold">Everyone puts in {fmt(fund.perHead)}</div>
            <div className="t-caption">Kept by {keeper ? nm(keeper.id) : 'someone'} · {fmt(collected)} of {fmt(target)} in</div>
          </div>
          {!ended && <button className="btn btn-quiet btn-sm shrink-0" onClick={() => { haptic(); setExtra(''); setMore(true); }}><Icon name="Plus" size={14} /> Collect more</button>}
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-fill-1"><div className="h-full rounded-full" style={{ width: `${target ? Math.min(100, (collected / target) * 100) : 0}%`, background: 'var(--grad)' }} /></div>
      </div>

      <div className="card divide-y divide-[var(--hairline)] overflow-hidden">
        {trip.members.map((m) => {
          const put = putIn(trip, m.id);
          const due = Math.max(0, fund.perHead - put);
          return (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar m={m} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.name}{m.me ? ' (you)' : ''}{m.id === fund.holder ? ' · keeps the money' : ''}</span>
                <span className="t-caption block">{put ? `Put in ${fmt(put)}` : 'Nothing in yet'}{due ? ` · ${fmt(due)} to go` : ''}</span>
              </span>
              {due === 0 ? (
                <span className="flex shrink-0 items-center gap-2">
                  <span className="pill text-success"><Icon name="Check" size={12} /> Paid</span>
                  {!ended && <button className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => undoLast(m.id)} aria-label={`Undo ${m.name}'s payment`}><Icon name="RotateCcw" size={13} /></button>}
                </span>
              ) : !ended && (
                <button className="btn btn-accent btn-sm shrink-0" onClick={() => add(m.id, due)} aria-label={`${m.name} paid ${fmt(due)}`}>
                  <Icon name="Check" size={14} /> Paid {fmt(due)}?
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="t-caption px-1">Tap “Paid” when someone hands over their part. Costs you add as paid by “Trip fund” come out of this money. Whatever is left at the end shows in Balances as money the keeper gives back.</p>

      <Sheet open={more} onClose={() => setMore(false)} title="Collect more">
        <div className="flex flex-col gap-4">
          <p className="text-[15px] text-ink-2">Raise everyone's part. Each person's “to go” goes up by this much.</p>
          <label><span className="t-label">Extra a head</span><MoneyInput aria-label="Extra per person" className="field mt-1 !text-[20px] font-semibold" placeholder="e.g. 2,000" value={extra} onValue={setExtra} autoFocus /></label>
          {extraPaise > 0 && <p className="t-caption">New part: {fmt(fund.perHead + extraPaise)} each · fund total {fmt((fund.perHead + extraPaise) * trip.members.length)}</p>}
          <button className="btn btn-accent h-[52px]" disabled={!extraPaise} onClick={() => { haptic(12); save({ ...fund, perHead: fund.perHead + extraPaise }, `Everyone now puts in ${fmt(fund.perHead + extraPaise)}`); setMore(false); }}>Ask everyone for {extraPaise ? fmt(extraPaise) : 'more'}</button>
        </div>
      </Sheet>
    </motion.div>
  );
}

/* ---------------- Create / edit trip ---------------- */

function TripEditor({ trip, onClose, onSaved }: { trip: Trip | 'new' | null; onClose: () => void; onSaved: (id: string) => void }) {
  const s = useStore();
  const today = todayIST();
  const isNew = trip === 'new';
  const [draft, setDraft] = useState<Trip | null>(null);
  const [newName, setNewName] = useState('');
  const [budget, setBudget] = useState('');
  const [fundOn, setFundOn] = useState(true);
  const [holder, setHolder] = useState('');
  const [touched, setTouched] = useState(false);
  const open = trip !== null;

  // Start a fresh draft whenever the sheet opens.
  const key = trip === null ? null : trip === 'new' ? 'new' : trip.id;
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (key !== lastKey) {
    setLastKey(key);
    if (trip === 'new') {
      setDraft({ id: uid(), name: '', start: today, members: [{ id: uid(), name: s.settings.userName || s.user?.name?.split(' ')[0] || 'Me', me: true }], expenses: [], settlements: [], status: 'active', createdAt: Date.now() });
      setBudget('5000'); setFundOn(true); setHolder('');
    } else if (trip) {
      setDraft(structuredClone(trip));
      setBudget(trip.fund ? String(trip.fund.perHead / 100) : ''); setFundOn(!!trip.fund); setHolder(trip.fund?.holder ?? '');
    }
    setNewName(''); setTouched(false);
  }
  if (!draft) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  const saved = trip && trip !== 'new' ? trip : null;
  const used = new Set(saved ? saved.expenses.flatMap((e) => [e.paidBy, ...Object.keys(shareOf(e))]).concat(saved.settlements.flatMap((x) => [x.from, x.to])) : []);
  const names = draft.members.map((m) => m.name.trim().toLowerCase());
  const dupe = names.some((n, i) => n && names.indexOf(n) !== i);
  const badUpi = draft.members.some((m) => m.upi && !isUpiId(m.upi));
  const errors = [
    !draft.name.trim() && 'Give the trip a name.',
    draft.members.filter((m) => m.name.trim()).length < 2 && 'Add at least one friend.',
    draft.members.some((m) => !m.name.trim()) && 'Every person needs a name.',
    dupe && 'Two people have the same name. Add an initial to tell them apart.',
    draft.end && draft.end < draft.start && 'The end date is before the start date.',
    badUpi && 'A UPI ID looks wrong. It should look like name@okaxis.',
    fundOn && !(parseRupees(budget) ?? 0) && 'Enter how much each person puts in, or turn the fund off.',
    !fundOn && saved?.fund && (saved.fund.contributions.length > 0 || saved.expenses.some((e) => e.paidBy === FUND)) && 'The fund already has money or costs in it, so it cannot be turned off.',
  ].filter(Boolean) as string[];

  const set = (p: Partial<Trip>) => setDraft({ ...draft, ...p });
  const setMember = (id: string, p: Partial<TripMember>) => set({ members: draft.members.map((m) => (m.id === id ? { ...m, ...p } : m)) });
  const add = () => {
    const parts = newName.split(',').map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    haptic();
    set({ members: [...draft.members, ...parts.map((n) => ({ id: uid(), name: n.slice(0, 24) }))] });
    setNewName('');
  };
  const save = () => {
    setTouched(true);
    if (errors.length) return;
    haptic(12);
    const clean: Trip = { ...draft, name: draft.name.trim(), members: draft.members.map((m) => ({ ...m, name: m.name.trim(), upi: m.upi?.trim() || undefined })), budgetPerHead: undefined, end: draft.end || undefined };
    const keeper = draft.members.some((m) => m.id === holder) ? holder : (draft.members.find((m) => m.me) ?? draft.members[0]).id;
    clean.fund = fundOn ? { perHead: parseRupees(budget) ?? 0, holder: keeper, contributions: saved?.fund?.contributions ?? [] } : undefined;
    s.saveTrip(clean);
    if (isNew) { s.showToast(`${clean.name} is on`); s.setTab('trips'); }
    onSaved(clean.id);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={isNew ? 'Start a trip' : 'Edit trip'}>
      <div className="flex flex-col gap-4">
        <label><span className="t-label">Trip name</span><input aria-label="Trip name" className="field mt-1" placeholder="e.g. Goa with the gang" maxLength={40} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">Starts</span><input type="date" aria-label="Start date" className="field mt-1" value={draft.start} onChange={(e) => e.target.value && set({ start: e.target.value })} /></label>
          <label><span className="t-label">Ends (optional)</span><input type="date" aria-label="End date" className="field mt-1" value={draft.end ?? ''} min={draft.start} onChange={(e) => set({ end: e.target.value || undefined })} /></label>
        </div>

        <div>
          <div className="t-label mb-2">Who is going ({draft.members.length})</div>
          <div className="flex flex-col gap-2">
            {draft.members.map((m) => (
              <div key={m.id} className="rounded-[16px] bg-fill-1 p-2.5">
                <div className="flex items-center gap-2">
                  <Avatar m={m} size={34} />
                  <input aria-label={`Name of ${m.name || 'person'}`} className="field !h-10 min-w-0 flex-1" value={m.name} maxLength={24} onChange={(e) => setMember(m.id, { name: e.target.value })} />
                  {m.me ? <span className="pill shrink-0">You</span> : (
                    <button className="btn btn-quiet btn-icon !h-9 !w-9 shrink-0" disabled={used.has(m.id)} title={used.has(m.id) ? 'Has expenses in this trip' : undefined} onClick={() => { haptic(); set({ members: draft.members.filter((x) => x.id !== m.id) }); }} aria-label={`Remove ${m.name}`}><Icon name="X" size={15} /></button>
                  )}
                </div>
                <input aria-label={`UPI ID of ${m.name || 'person'}`} className="field mt-2 !h-9 !text-[14px]" placeholder={m.me ? 'Your UPI ID, so friends can pay you (optional)' : 'UPI ID (optional), e.g. ravi@okaxis'} autoCapitalize="off" autoCorrect="off" spellCheck={false} value={m.upi ?? ''} onChange={(e) => setMember(m.id, { upi: e.target.value.replace(/\s/g, '') })} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input aria-label="Friend's name" className="field min-w-0 flex-1" placeholder="Friend's name (or several, with commas)" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
            <button className="btn btn-primary shrink-0" disabled={!newName.trim()} onClick={add}><Icon name="UserPlus" size={16} /> Add</button>
          </div>
          {!isNew && <p className="t-caption mt-2">People with expenses cannot be removed; move their expenses first.</p>}
        </div>

        <div className="rounded-[18px] bg-fill-1 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div><div className="text-[15px] font-semibold">Trip fund</div><div className="t-caption">Everyone puts in the same amount; shared costs are paid from it.</div></div>
            <Switch label="Trip fund" on={fundOn} onChange={(v) => { haptic(); setFundOn(v); }} />
          </div>
          {fundOn && (
            <div className="mt-3 flex flex-col gap-3">
              <label><span className="t-label">Each person puts in</span><MoneyInput aria-label="Fund per person" className="field mt-1 !text-[18px] font-semibold" placeholder="e.g. 5,000" value={budget} onValue={setBudget} /></label>
              {(parseRupees(budget) ?? 0) > 0 && (
                <div className="flex items-baseline justify-between rounded-[14px] bg-[var(--card)] px-3 py-2.5">
                  <span className="text-[14px] text-ink-2">{draft.members.length} × {fmt(parseRupees(budget)!)}</span>
                  <span className="tnum text-[20px] font-bold">{fmt(parseRupees(budget)! * draft.members.length)}</span>
                </div>
              )}
              <div>
                <div className="t-label mb-2">Money kept by</div>
                <div className="flex flex-wrap gap-2">
                  {draft.members.filter((m) => m.name.trim()).map((m) => {
                    const on = holder ? holder === m.id : !!m.me;
                    return <button type="button" key={m.id} className="chip" data-on={on} onClick={() => { haptic(); setHolder(m.id); }}>{m.me ? 'You' : m.name}</button>;
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {touched && errors.length > 0 && <div className="rounded-[12px] bg-[var(--error-tint)] px-3 py-2 text-[13.5px] text-error">{errors[0]}</div>}
        <button className="btn btn-accent h-[52px]" onClick={save}>{isNew ? 'Start trip' : 'Save changes'}</button>
        {isNew && s.trips.some((t) => t.status === 'active') && <p className="t-caption text-center">Starting this ends your current trip. It stays in Past trips.</p>}
      </div>
    </Sheet>
  );
}

/* ---------------- Add / edit an expense ---------------- */

function ExpenseSheet({ trip, value, onClose }: { trip: Trip; value: TripExpense | 'new' | null; onClose: () => void }) {
  const s = useStore();
  const today = todayIST();
  const me = trip.members.find((m) => m.me) ?? trip.members[0];
  const all = trip.members.map((m) => m.id);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('food');
  const defaultPayer = trip.fund ? FUND : me.id;
  const [paidBy, setPaidBy] = useState(defaultPayer);
  const [mode, setMode] = useState<TripSplit['type']>('equal');
  const [members, setMembers] = useState<string[]>(all);
  const [exact, setExact] = useState<Record<string, string>>({});
  const [shares, setShares] = useState<Record<string, number>>({});
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [lastKey, setLastKey] = useState<string | null>(null);

  const key = value === null ? null : value === 'new' ? 'new' : value.id;
  if (key !== lastKey) {
    setLastKey(key);
    const e = value && value !== 'new' ? value : null;
    setAmount(e ? String(e.amount / 100) : '');
    setTitle(e?.title ?? '');
    setCategory(e?.category ?? 'food');
    setPaidBy(e?.paidBy ?? defaultPayer);
    setMode(e?.split.type ?? 'equal');
    setMembers(e?.split.type === 'equal' ? e.split.members : all);
    setExact(e?.split.type === 'exact' ? Object.fromEntries(Object.entries(e.split.amounts).map(([k, v]) => [k, String(v / 100)])) : {});
    setShares(e?.split.type === 'shares' ? e.split.shares : Object.fromEntries(all.map((id) => [id, 1])));
    setDate(e?.date ?? (today < trip.start ? trip.start : today));
    setNote(e?.note ?? '');
    setConfirmDel(false);
  }

  const paise = parseRupees(amount) ?? 0;
  const exactSum = Object.values(exact).reduce((n, v) => n + (parseRupees(v) ?? 0), 0);
  const split: TripSplit = mode === 'equal' ? { type: 'equal', members } : mode === 'shares' ? { type: 'shares', shares } : { type: 'exact', amounts: Object.fromEntries(Object.entries(exact).map(([k, v]) => [k, parseRupees(v) ?? 0]).filter(([, v]) => (v as number) > 0)) };
  const preview = paise ? shareOf({ id: '', title: '', amount: paise, paidBy, split, category, date, createdAt: 0 }) : {};
  const problem =
    !paise ? 'Enter the amount.'
      : !title.trim() ? 'Say what it was for.'
        : mode === 'equal' && members.length === 0 ? 'Pick who shares it.'
          : mode === 'shares' && !Object.values(shares).some((v) => v > 0) ? 'Give at least one person a share.'
            : mode === 'exact' && exactSum !== paise ? (exactSum < paise ? `${fmt(paise - exactSum)} still to assign` : `${fmt(exactSum - paise)} more than the total`)
              : '';

  const save = () => {
    if (problem || value === null) return;
    haptic(12);
    const e: TripExpense = { id: value === 'new' ? uid() : value.id, title: title.trim(), amount: paise, paidBy, split, category, date, note: note.trim() || undefined, createdAt: value === 'new' ? Date.now() : value.createdAt };
    s.saveTripExpense(trip.id, e);
    s.showToast(value === 'new' ? 'Added to trip' : 'Updated', true);
    onClose();
  };
  const name = (id: string) => (id === FUND ? 'Trip fund' : id === me.id ? 'You' : trip.members.find((m) => m.id === id)?.name ?? '');
  const fundAvail = fundLeft(trip) + (value && value !== 'new' && value.paidBy === FUND ? value.amount : 0);

  return (
    <Sheet open={value !== null} onClose={onClose} title={value === 'new' ? 'Trip expense' : 'Edit expense'}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="flex items-baseline justify-center gap-1 py-2">
          <span className="text-[30px] font-semibold text-ink-3">₹</span>
          <MoneyInput aria-label="Trip expense amount" placeholder="0" value={amount} onValue={setAmount} autoFocus={value === 'new'}
            className="tnum min-w-0 bg-transparent text-center text-[48px] font-bold tracking-[-0.04em] outline-none placeholder:text-ink-3/40" style={{ width: `${Math.max(2, amount.length + 2)}ch` }} />
        </label>
        <input aria-label="What was it for" className="field" placeholder="What for? e.g. Dinner at the shack" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />

        <div className="grid grid-cols-4 gap-2">
          {TRIP_CATEGORIES.map((c) => (
            <button type="button" key={c.id} onClick={() => { haptic(); setCategory(c.id); }} className="flex flex-col items-center gap-1 rounded-[14px] py-2 transition-[background-color,transform] duration-150 active:scale-95" style={{ background: category === c.id ? 'var(--fill-2)' : 'transparent' }} aria-pressed={category === c.id}>
              <CatBadge id={c.id} size={36} />
              <span className="w-full truncate px-1 text-center text-[11px] font-medium text-ink-2">{c.label}</span>
            </button>
          ))}
        </div>

        <div>
          <div className="t-label mb-2">Paid by</div>
          <div className="flex flex-wrap gap-2">
            {trip.fund && <button type="button" className="chip" data-on={paidBy === FUND} onClick={() => { haptic(); setPaidBy(FUND); }}><Icon name="Wallet" size={13} /> Trip fund</button>}
            {trip.members.map((m) => <button type="button" key={m.id} className="chip" data-on={paidBy === m.id} onClick={() => { haptic(); setPaidBy(m.id); }}>{name(m.id)}</button>)}
          </div>
          {paidBy === FUND && <p className="t-caption mt-2">{paise > fundAvail ? <span className="text-warning">Only {fmt(Math.max(0, fundAvail))} is left in the fund; {fmt(paise - Math.max(0, fundAvail))} will show as short.</span> : `${fmt(fundAvail - paise)} left in the fund after this.`}</p>}
        </div>

        <div>
          <div className="t-label mb-2">Split</div>
          <Segmented id="splitmode" value={mode} onChange={(v) => { setMode(v); if (v === 'exact' && !Object.keys(exact).length && paise) setExact(Object.fromEntries(Object.entries(shareOf({ id: '', title: '', amount: paise, paidBy, split: { type: 'equal', members: all }, category, date, createdAt: 0 })).map(([k, v2]) => [k, String(v2 / 100)]))); }} options={[{ value: 'equal', label: 'Equally' }, { value: 'shares', label: 'By shares' }, { value: 'exact', label: 'Exact' }]} />
          <div className="mt-3 flex flex-col gap-1.5">
            {mode === 'equal' && (
              <>
                <div className="flex flex-wrap gap-2">
                  {trip.members.map((m) => {
                    const on = members.includes(m.id);
                    return <button type="button" key={m.id} className="chip" data-on={on} aria-pressed={on} onClick={() => { haptic(); setMembers(on ? members.filter((x) => x !== m.id) : [...members, m.id]); }}>{on && <Icon name="Check" size={13} />}{name(m.id)}</button>;
                  })}
                </div>
                <p className="t-caption">{members.length ? `${members.length === trip.members.length ? 'Everyone' : `${members.length} people`}${paise ? `, ${fmt(Math.floor(paise / members.length))} each` : ''}` : 'Nobody picked'}. Tap a name to leave them out (they skipped the drinks).</p>
              </>
            )}
            {mode === 'shares' && trip.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-[14px] bg-fill-1 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[14.5px]">{name(m.id)}</span>
                <span className="t-caption tnum w-20 text-right">{preview[m.id] ? fmt(preview[m.id]) : '—'}</span>
                <button type="button" className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => setShares({ ...shares, [m.id]: Math.max(0, (shares[m.id] ?? 1) - 1) })} aria-label={`Fewer shares for ${m.name}`}><Icon name="Minus" size={14} /></button>
                <span className="tnum w-5 text-center font-semibold">{shares[m.id] ?? 1}</span>
                <button type="button" className="btn btn-quiet btn-icon !h-8 !w-8" onClick={() => setShares({ ...shares, [m.id]: Math.min(20, (shares[m.id] ?? 1) + 1) })} aria-label={`More shares for ${m.name}`}><Icon name="Plus" size={14} /></button>
              </div>
            ))}
            {mode === 'shares' && <p className="t-caption">A couple sharing a room can count as 2 shares; 0 leaves someone out.</p>}
            {mode === 'exact' && trip.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-[14px] bg-fill-1 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-[14.5px]">{name(m.id)}</span>
                <MoneyInput aria-label={`Amount for ${m.name}`} className="field !h-9 !w-32 text-right" placeholder="0" value={exact[m.id] ?? ''} onValue={(v) => setExact({ ...exact, [m.id]: v })} />
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label><span className="t-label">Date</span><input type="date" aria-label="Expense date" className="field mt-1" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          <label><span className="t-label">Note</span><input aria-label="Note" className="field mt-1" placeholder="Optional" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>

        {problem && paise > 0 && <p className="text-center text-[13.5px] text-warning">{problem}</p>}
        <button type="submit" className="btn btn-accent h-[52px]" disabled={!!problem}>{value === 'new' ? `Add ${paise ? fmt(paise) : ''}` : 'Save'}</button>
        {value !== 'new' && value !== null && (confirmDel ? (
          <div className="flex gap-2">
            <button type="button" className="btn btn-quiet flex-1" onClick={() => setConfirmDel(false)}>Keep</button>
            <button type="button" className="btn btn-danger flex-1" onClick={() => { haptic(20); s.deleteTripExpense(trip.id, value.id); onClose(); }}>Yes, delete</button>
          </div>
        ) : <button type="button" className="btn btn-quiet" onClick={() => setConfirmDel(true)}><Icon name="Trash2" size={15} /> Delete expense</button>)}
      </form>
    </Sheet>
  );
}

/* ---------------- Record a payment between friends ---------------- */

function PaymentSheet({ trip, value, onClose }: { trip: Trip; value: { from: string; to: string; amount: number } | 'new' | null; onClose: () => void }) {
  const s = useStore();
  const today = todayIST();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = value === null ? null : value === 'new' ? 'new' : `${value.from}-${value.to}-${value.amount}`;
  if (key !== lastKey) {
    setLastKey(key);
    const v = value && value !== 'new' ? value : null;
    setFrom(v?.from ?? trip.members[1]?.id ?? '');
    setTo(v?.to ?? trip.members[0]?.id ?? '');
    setAmount(v ? String(v.amount / 100) : '');
  }
  const paise = parseRupees(amount) ?? 0;
  const ok = paise > 0 && from && to && from !== to;
  const nameOf = (id: string) => trip.members.find((m) => m.id === id)?.name ?? '';
  return (
    <Sheet open={value !== null} onClose={onClose} title="Record a payment">
      <div className="flex flex-col gap-4">
        <div>
          <div className="t-label mb-2">Who paid</div>
          <div className="flex flex-wrap gap-2">{trip.members.map((m) => <button key={m.id} className="chip" data-on={from === m.id} onClick={() => setFrom(m.id)}>{m.name}</button>)}</div>
        </div>
        <div>
          <div className="t-label mb-2">To</div>
          <div className="flex flex-wrap gap-2">{trip.members.filter((m) => m.id !== from).map((m) => <button key={m.id} className="chip" data-on={to === m.id} onClick={() => setTo(m.id)}>{m.name}</button>)}</div>
        </div>
        <label><span className="t-label">Amount</span><MoneyInput aria-label="Payment amount" className="field mt-1 !text-[20px] font-semibold" placeholder="₹" value={amount} onValue={setAmount} /></label>
        <button className="btn btn-accent h-[52px]" disabled={!ok} onClick={() => { haptic(12); s.addSettlement(trip.id, { id: uid(), from, to, amount: paise, date: today, createdAt: Date.now() }); onClose(); }}>
          {ok ? `${nameOf(from)} paid ${nameOf(to)} ${fmt(paise)}` : 'Record payment'}
        </button>
      </div>
    </Sheet>
  );
}
