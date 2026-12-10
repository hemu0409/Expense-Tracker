import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Draft, Shortcut, Txn, TxnKind } from '../lib/types';
import { CATEGORIES, categoryOf } from '../lib/types';
import { fmt, groupTyping, parseRupees } from '../lib/money';
import { nice, nowTimeIST, todayIST, addDays } from '../lib/dates';
import { draftToTxn, parseLocal } from '../lib/parse';
import { aiDraftFromReceipt, aiDraftFromText, AiUnavailable, aiOn } from '../lib/ai';
import { findMatch } from '../lib/ledger';
import { useStore } from '../store';
import { MoneyInput, CategoryBadge, Icon, Segmented, Sheet, haptic, spring } from './ui';

/* ---------------- Quick entry: amount first, funding account always visible ---------------- */

export function QuickEntry({ open, onClose, preset, edit }: { open: boolean; onClose: () => void; preset?: Shortcut; edit?: Txn }) {
  const accounts = useStore((s) => s.accounts).filter((a) => !a.archived);
  const addTxn = useStore((s) => s.addTxn);
  const updateTxn = useStore((s) => s.updateTxn);
  const showToast = useStore((s) => s.showToast);
  const [kind, setKind] = useState<TxnKind>('expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setTo] = useState('');
  const [category, setCategory] = useState('food');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const amtRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = accounts.find((a) => a.kind === 'bank') ?? accounts[0];
    if (edit) {
      setKind(edit.kind); setAmount(String(edit.amount / 100)); setAccountId(edit.accountId); setTo(edit.toAccountId ?? '');
      setCategory(edit.category); setMerchant(edit.merchant); setDate(edit.date); setNote(edit.note ?? ''); setMore(true);
    } else {
      setKind('expense'); setAmount(preset?.amount ? String(preset.amount / 100) : ''); setAccountId(preset?.accountId ?? first?.id ?? '');
      setTo(accounts.find((a) => a.kind === 'credit')?.id ?? ''); setCategory(preset?.category ?? 'food'); setMerchant(preset?.label ?? '');
      setDate(todayIST()); setNote(''); setMore(false);
    }
    setTimeout(() => amtRef.current?.focus(), 260);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const paise = parseRupees(amount) ?? 0;
  const valid = paise > 0 && accountId && (kind !== 'transfer' || (toAccountId && toAccountId !== accountId));

  const save = () => {
    if (!valid) return;
    haptic(12);
    const base = {
      kind, amount: paise, accountId, toAccountId: kind === 'transfer' ? toAccountId : undefined,
      category: kind === 'transfer' ? (accounts.find((a) => a.id === toAccountId)?.kind === 'loan' ? 'emi' : 'transfer') : kind === 'income' && category === 'food' ? 'salary' : category,
      merchant: merchant.trim() || (kind === 'transfer' ? `To ${accounts.find((a) => a.id === toAccountId)?.name}` : categoryOf(category).label),
      date, note: note || undefined,
    };
    if (edit) { updateTxn(edit.id, base); showToast('Updated', true); }
    else addTxn({ ...base, id: crypto.randomUUID(), time: date === todayIST() ? nowTimeIST() : undefined, status: 'confirmed', source: 'manual', createdAt: Date.now() }, navigator.onLine ? 'Saved' : 'Saved on this device');
    onClose();
  };

  const acctFor = (id: string) => accounts.find((a) => a.id === id);
  return (
    <Sheet open={open} onClose={onClose} title={edit ? 'Edit entry' : 'New entry'}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col gap-4">
        <Segmented id="kind" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }, { value: 'refund', label: 'Refund' }]} />

        <label className="flex items-baseline justify-center gap-1 py-3">
          <span className="text-[34px] font-semibold text-ink-3">₹</span>
          <MoneyInput
            inputRef={amtRef}
            placeholder="0"
            value={amount}
            onValue={setAmount}
            className="tnum w-[7ch] min-w-0 bg-transparent text-center text-[56px] font-bold tracking-[-0.04em] outline-none placeholder:text-ink-3/40"
            style={{ width: `${Math.max(2, groupTyping(amount).length + 1)}ch` }}
            aria-label="Amount in rupees"
          />
        </label>

        <div>
          <div className="t-label mb-2">{kind === 'transfer' ? 'From' : kind === 'income' ? 'Into' : 'Paid with'}</div>
          <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
            {accounts.filter((a) => kind === 'transfer' || a.kind !== 'loan').map((a) => (
              <button type="button" key={a.id} className="chip" data-on={a.id === accountId} onClick={() => { haptic(); setAccountId(a.id); }}>
                <Icon name={a.kind === 'credit' ? 'CreditCard' : a.kind === 'cash' ? 'Banknote' : a.kind === 'loan' ? 'Landmark' : a.kind === 'investment' ? 'TrendingUp' : 'Wallet'} size={14} />
                {a.name}
              </button>
            ))}
          </div>
          {acctFor(accountId)?.paymentMethods?.length ? <p className="t-caption mt-2">Covers {acctFor(accountId)!.paymentMethods!.join(', ')}</p> : null}
        </div>

        {kind === 'transfer' ? (
          <div>
            <div className="t-label mb-2">To</div>
            <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
              {accounts.filter((a) => a.id !== accountId).map((a) => (
                <button type="button" key={a.id} className="chip" data-on={a.id === toAccountId} onClick={() => setTo(a.id)}>{a.name}</button>
              ))}
            </div>
            <p className="t-caption mt-2">Card payments, ATM withdrawals, SIPs and EMIs are transfers, so they are not counted as spending twice.</p>
          </div>
        ) : (
          <div>
            <div className="t-label mb-2">Category</div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {CATEGORIES.filter((c) => (kind === 'income' ? ['salary', 'gift', 'investment', 'other', 'transfer'].includes(c.id) : !['salary', 'transfer', 'debt'].includes(c.id))).map((c) => (
                <button type="button" key={c.id} onClick={() => { haptic(); setCategory(c.id); }} className="flex flex-col items-center gap-1 rounded-[14px] py-2 transition-[background-color,transform] duration-150 active:scale-95" style={{ background: category === c.id ? 'var(--fill-2)' : 'transparent' }}>
                  <CategoryBadge id={c.id} size={36} />
                  <span className="text-[11.5px] font-medium text-ink-2">{c.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <input className="field" placeholder={kind === 'transfer' ? 'Label (optional)' : 'Where? (optional)'} value={merchant} onChange={(e) => setMerchant(e.target.value)} />

        <div className="flex flex-wrap items-center gap-2">
          {[0, -1, -2].map((n) => {
            const d = addDays(todayIST(), n);
            return <button type="button" key={n} className="chip" data-on={date === d} onClick={() => setDate(d)}>{nice(d)}</button>;
          })}
          <input type="date" className="chip !bg-fill-1" value={date} max={todayIST()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
          <button type="button" className="chip" onClick={() => setMore((m) => !m)}><Icon name="Pencil" size={13} /> Note</button>
        </div>
        <AnimatePresence initial={false}>
          {more && (
            <motion.textarea initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 76 }} exit={{ opacity: 0, height: 0 }} transition={spring}
              className="field" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </AnimatePresence>

        <button type="submit" disabled={!valid} className="btn btn-accent mt-1 h-[52px] text-[16px]">
          {edit ? 'Save changes' : paise ? `Save ${fmt(paise, { exact: true })}` : 'Save'}
        </button>
      </form>
    </Sheet>
  );
}

/* ---------------- AI entry: plain words, Telugu-English, SMS, receipts ---------------- */

export function AIEntry({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: string }) {
  const s = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [note, setNote] = useState('');
  const [remember, setRemember] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setText(initial ?? ''); setDraft(null); setNote(''); } }, [open, initial]);

  const run = async (input = text) => {
    if (!input.trim()) return;
    setBusy(true); setNote('');
    const local = parseLocal(input, s.accounts, s.merchantRules);
    let d = local;
    const ruleHit = s.merchantRules.some((r) => input.toLowerCase().includes(r.pattern));
    // Saved rules and a confident local parse skip the AI call entirely.
    if (!ruleHit && local.uncertain.length > 0 && aiOn(s.settings)) {
      try {
        const ai = await aiDraftFromText(input, s.accounts, s.settings);
        s.countAi();
        d = { ...local, ...Object.fromEntries(Object.entries(ai).filter(([, v]) => v !== undefined && v !== '')), uncertain: ai.uncertain ?? [] } as Draft;
        if (!d.accountId && !d.uncertain.includes('account')) d.uncertain = [...d.uncertain, 'account'];
      } catch (e) {
        setNote(e instanceof AiUnavailable ? e.message : `AI did not answer (${(e as Error).message.slice(0, 80)}). Using on-device reading.`);
      }
    } else if (!aiOn(s.settings) && local.uncertain.length) {
      setNote('Read on this device. Turn on AI in Settings for smarter reading.');
    }
    const m = d.amount ? findMatch(s.txns, d.amount, d.date ?? todayIST(), d.accountId) : [];
    setDraft({ ...d, matchId: m[0]?.id });
    setBusy(false);
  };

  const onFile = async (f?: File) => {
    if (!f) return;
    setBusy(true); setNote('');
    try {
      const b64 = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
      const ai = await aiDraftFromReceipt(b64, f.type || 'image/jpeg', s.accounts, s.settings);
      s.countAi();
      setDraft({ id: crypto.randomUUID(), source: 'receipt', raw: `Receipt: ${f.name}`, createdAt: Date.now(), kind: 'expense', uncertain: [], ...ai } as Draft);
    } catch (e) {
      setNote(e instanceof AiUnavailable ? e.message : `Could not read the receipt (${(e as Error).message.slice(0, 80)}).`);
    }
    setBusy(false);
  };

  const confirm = () => {
    if (!draft?.amount || !draft.accountId) return;
    haptic(12);
    if (remember && draft.merchant && draft.uncertain.length === 0) {
      const pattern = draft.merchant.toLowerCase();
      if (pattern.length > 2) s.addMerchantRule({ pattern, merchant: draft.merchant, category: draft.category ?? 'other' });
    }
    s.addTxn(draftToTxn(draft), 'Saved from AI entry');
    onClose();
  };

  const unsure = (f: string) => !!draft?.uncertain.includes(f);
  const examples = ['Ninna Swiggy 450 SBI card', 'Metro 60 GPay', 'Fuel 1200 on SBI card today', 'Salary 92000 credited'];

  return (
    <Sheet open={open} onClose={onClose} title="AI entry">
      <div className="flex flex-col gap-4">
        <div className="relative">
          <textarea
            className="field min-h-[96px] !pr-12 !text-[17px]"
            placeholder="Type it how you'd text it, or paste a bank SMS."
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } }}
            autoFocus
          />
          <button onClick={() => run()} disabled={!text.trim() || busy} className="btn btn-accent btn-icon absolute bottom-3 right-3 !h-9 !w-9" aria-label="Read entry">
            {busy ? <motion.span animate={{ opacity: [1, 0.35, 1] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}><Icon name="Sparkles" size={16} /></motion.span> : <Icon name="Send" size={16} />}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="chip" onClick={async () => { try { const t = await navigator.clipboard.readText(); setText(t); run(t); } catch { setNote('Clipboard is blocked here. Paste into the box instead.'); } }}><Icon name="ClipboardPaste" size={14} /> Paste alert</button>
          <button className="chip" onClick={() => fileRef.current?.click()}><Icon name="Camera" size={14} /> Receipt photo</button>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        {!draft && (
          <div>
            <div className="t-label mb-2">Try</div>
            <div className="flex flex-wrap gap-2">{examples.map((x) => <button key={x} className="chip" onClick={() => { setText(x); run(x); }}>{x}</button>)}</div>
          </div>
        )}
        {note && <p className="t-caption rounded-[12px] bg-fill-1 px-3 py-2">{note}</p>}

        <AnimatePresence>
          {draft && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring} className="card p-4">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink-2"><Icon name="WandSparkles" size={15} className="text-accent-1" /> Draft</div>
              <DraftFields d={draft} onChange={(p) => setDraft({ ...draft, ...p, uncertain: draft.uncertain.filter((f) => !Object.keys(p).includes(f === 'account' ? 'accountId' : f)) })} unsure={unsure} />
              {draft.matchId && <p className="mt-3 rounded-[12px] bg-[var(--warning-tint)] px-3 py-2 text-[13px] text-warning">A {fmt(draft.amount ?? 0)} entry close to this date already exists. Check it is not the same payment before adding.</p>}
              {draft.merchant && <label className="mt-3 flex items-center gap-2 text-[13px] text-ink-2"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[var(--g2)]" /> Remember {draft.merchant} as {categoryOf(draft.category ?? 'other').label}</label>}
              <div className="mt-4 flex gap-2">
                <button className="btn btn-quiet flex-1" onClick={() => setDraft(null)}>Discard</button>
                <button className="btn btn-accent flex-1" disabled={!draft.amount || !draft.accountId} onClick={confirm}>Add {draft.amount ? fmt(draft.amount, { exact: true }) : ''}</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Sheet>
  );
}

/** Editable draft fields. Uncertain ones glow so the eye goes there first. */
export function DraftFields({ d, onChange, unsure }: { d: Draft; onChange: (p: Partial<Draft>) => void; unsure: (f: string) => boolean }) {
  const accounts = useStore((s) => s.accounts).filter((a) => !a.archived);
  const ring = (f: string) => (unsure(f) ? { boxShadow: 'inset 0 0 0 1.5px var(--warning)' } : undefined);
  const options = useMemo(() => CATEGORIES.filter((c) => c.id !== 'debt'), []);
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="col-span-1">
        <span className="t-label">Amount {unsure('amount') && '· check'}</span>
        <MoneyInput className="field mt-1" style={ring('amount')} value={d.amount ? d.amount / 100 : ''} onValue={(v) => onChange({ amount: parseRupees(v) })} placeholder="₹" aria-label="Draft amount" />
      </label>
      <label className="col-span-1">
        <span className="t-label">Date</span>
        <input type="date" className="field mt-1" style={ring('date')} value={d.date ?? ''} onChange={(e) => onChange({ date: e.target.value })} />
      </label>
      <label className="col-span-2">
        <span className="t-label">{d.question ?? 'Account'}</span>
        <select className="field mt-1" style={ring('account')} value={d.accountId ?? ''} onChange={(e) => onChange({ accountId: e.target.value || undefined, question: undefined })}>
          <option value="">Choose…</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.last4 ? ` ••${a.last4}` : ''}</option>)}
        </select>
      </label>
      <label>
        <span className="t-label">Merchant</span>
        <input className="field mt-1" style={ring('merchant')} value={d.merchant ?? ''} onChange={(e) => onChange({ merchant: e.target.value })} />
      </label>
      <label>
        <span className="t-label">Category</span>
        <select className="field mt-1" style={ring('category')} value={d.category ?? 'other'} onChange={(e) => onChange({ category: e.target.value })}>
          {options.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label className="col-span-2">
        <span className="t-label">Type</span>
        <select className="field mt-1" value={d.kind} onChange={(e) => onChange({ kind: e.target.value as TxnKind })}>
          <option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund</option>
        </select>
      </label>
    </div>
  );
}
