import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection, doc, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, writeBatch,
  type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import { app, auth } from './firebase';
import { useStore, type State } from '../store';
import { useSync } from './syncState';

/* Cloud sync: every signed-in Google account keeps its data in Firestore under users/{uid}/items.
   Each account, entry, rule, budget, shortcut, trip, borrow/lend record and the settings is one document, so phone and
   desktop merge item by item instead of one device overwriting the other.

   Merging is three-way. For every item we remember the version both sides last agreed on ("known").
   - Changed here, not there        → send ours.
   - Changed there, not here        → take theirs.
   - Changed on both since last sync → this device's edit is kept and sent.
   - First sync on a device: the cloud copy of an item wins; items only this device has are added.
   - Deleted on one side, untouched on the other → deleted on both (a tombstone document carries the delete). */

type Kind = 'acct' | 'txn' | 'rule' | 'budget' | 'short' | 'merch' | 'trip' | 'debt' | 'settings';
interface Remote { kind: Kind; data?: unknown; deleted?: boolean; updatedAt: number }
interface Meta { uid: string; known: Record<string, string> }

const META = 'expense-tracker-sync';
const LIST: [Kind, keyof State, (x: any) => string][] = [
  ['acct', 'accounts', (x) => x.id],
  ['txn', 'txns', (x) => x.id],
  ['rule', 'rules', (x) => x.id],
  ['budget', 'budgets', (x) => x.id],
  ['short', 'shortcuts', (x) => x.id],
  ['merch', 'merchantRules', (x) => x.pattern],
  ['trip', 'trips', (x) => x.id],
  ['debt', 'debts', (x) => x.id],
];
// Per-device settings never leave the device.
const LOCAL_SETTINGS = ['aiUsedToday', 'geminiKey'] as const;

const keyOf = (k: Kind, id: string) => `${k}_${id}`.replace(/\//g, '∕');
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
// Firestore rejects undefined values; JSON round-trip drops them.
const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function syncedSettings(s: State) {
  const out: Record<string, unknown> = { ...s.settings };
  for (const k of LOCAL_SETTINGS) delete out[k];
  return out;
}

/** Everything this device holds, as item key → { kind, data }. */
function localItems(s: State) {
  const m = new Map<string, { kind: Kind; data: unknown }>();
  for (const [kind, field, id] of LIST) for (const x of s[field] as unknown[]) m.set(keyOf(kind, id(x)), { kind, data: x });
  m.set(keyOf('settings', 'main'), { kind: 'settings', data: syncedSettings(s) });
  return m;
}

function readMeta(): Meta | null { try { return JSON.parse(localStorage.getItem(META) ?? 'null'); } catch { return null; } }
function writeMeta(m: Meta) { localStorage.setItem(META, JSON.stringify(m)); }

let db: Firestore | null = null;
let stopSnap: Unsubscribe | null = null;
let stopStore: (() => void) | null = null;
let applying = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function stop() {
  stopSnap?.(); stopSnap = null;
  stopStore?.(); stopStore = null;
  clearTimeout(timer);
  useSync.setState({ status: 'off' });
}

/** Build the store state from a set of items (used when taking remote changes). */
function applyItems(items: Map<string, { kind: Kind; data: unknown }>) {
  const s = useStore.getState();
  const patch: Partial<State> = {};
  for (const [kind, field] of LIST) (patch as any)[field] = [...items.values()].filter((x) => x.kind === kind).map((x) => x.data);
  const st = items.get(keyOf('settings', 'main'))?.data as Partial<State['settings']> | undefined;
  if (st) patch.settings = { ...s.settings, ...st, aiUsedToday: s.settings.aiUsedToday, geminiKey: '' };
  applying = true;
  useStore.setState(patch);
  applying = false;
}

function start(user: User) {
  stop();
  if (!db) db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  const col = collection(db, 'users', user.uid, 'items');

  let meta = readMeta();
  if (meta && meta.uid !== user.uid) {
    // A different account was signed in on this device before: its data must not leak into this one.
    applying = true;
    useStore.setState({ accounts: [], txns: [], rules: [], budgets: [], shortcuts: [], merchantRules: [], trips: [], debts: [], undo: null });
    applying = false;
    meta = null;
  }
  const known: Record<string, string> = meta?.known ?? {};
  // Claim this device's data for this account right away, so a quick account switch can't carry it over.
  writeMeta({ uid: user.uid, known });
  const remote = new Map<string, Remote>();
  let first = true;
  useSync.setState({ status: navigator.onLine ? 'syncing' : 'offline' });

  /** Push local differences (new, edited, deleted) to the cloud. */
  const push = async () => {
    if (first) return; // wait for the server's copy before sending anything
    const local = localItems(useStore.getState());
    const now = Date.now();
    const writes: [string, Remote][] = [];
    for (const [k, v] of local) {
      const h = stable(v.data);
      if (known[k] === h) continue;
      const r = remote.get(k);
      if (r && !r.deleted && stable(r.data) === h) { known[k] = h; continue; }
      writes.push([k, { kind: v.kind, data: clean(v.data), updatedAt: now }]);
      known[k] = h;
    }
    for (const k of Object.keys(known)) {
      if (local.has(k)) continue;
      const r = remote.get(k);
      if (r?.deleted) { delete known[k]; continue; }
      writes.push([k, { kind: (r?.kind ?? k.split('_')[0]) as Kind, deleted: true, updatedAt: now }]);
      delete known[k];
    }
    writeMeta({ uid: user.uid, known });
    if (!writes.length) { useSync.setState({ status: navigator.onLine ? 'synced' : 'offline', at: Date.now() }); return; }
    useSync.setState({ status: navigator.onLine ? 'syncing' : 'offline' });
    try {
      for (let i = 0; i < writes.length; i += 400) {
        const b = writeBatch(db!);
        for (const [k, r] of writes.slice(i, i + 400)) b.set(doc(col, k), r);
        await b.commit();
      }
      useSync.setState({ status: 'synced', at: Date.now() });
    } catch (e) {
      console.warn('Sync write failed', e);
      useSync.setState({ status: navigator.onLine ? 'error' : 'offline' });
    }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(push, 600); };

  stopSnap = onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
    const changes = snap.docChanges();
    for (const ch of changes) {
      if (ch.type === 'removed') remote.delete(ch.doc.id);
      else remote.set(ch.doc.id, ch.doc.data() as Remote);
    }
    // Merge only against what the server says: a cached (possibly empty) copy on a new device
    // must not let blank local settings overwrite the account's real ones.
    if (first && snap.metadata.fromCache) return;
    if (!first && !changes.length) return;
    const s = useStore.getState();
    const local = localItems(s);
    const next = new Map(local);
    let changed = false;
    const keys = first ? remote.keys() : changes.map((c) => c.doc.id)[Symbol.iterator]();
    for (const k of keys) {
      const r = remote.get(k);
      if (!r) continue;
      const mine = local.get(k);
      const mineH = mine ? stable(mine.data) : undefined;
      const theirsH = r.deleted ? undefined : stable(r.data);
      if (mineH === theirsH) { if (theirsH) known[k] = theirsH; else delete known[k]; continue; }
      const iChanged = mineH !== known[k];
      // Take theirs unless this device has its own unsynced edit to the same item.
      if (!iChanged || known[k] === undefined) {
        if (r.deleted) next.delete(k); else next.set(k, { kind: r.kind, data: r.data });
        if (theirsH) known[k] = theirsH; else delete known[k];
        changed = true;
      }
    }
    if (changed) applyItems(next);
    const wasFirst = first;
    first = false;
    // Local items the cloud has never seen (first sign-in on this device, or offline edits) go up now;
    // "Synced" shows only once push() finds nothing left to send.
    if (wasFirst) void push(); else schedule();
  }, (e) => {
    console.warn('Sync read failed', e);
    useSync.setState({ status: 'error' });
  });

  stopStore = useStore.subscribe((s, prev) => {
    if (applying || !s.user || s.user.mode !== 'google') return;
    if (LIST.some(([, f]) => s[f] !== prev[f]) || s.settings !== prev.settings) schedule();
  });
}

let started = false;
/** Call once at app start. Follows the Firebase sign-in state. */
export function initSync() {
  if (started) return;
  started = true;
  onAuthStateChanged(auth, (u) => {
    if (u) { start(u); return; }
    stop();
    // The Google session ran out: go back to sign-in. Data stays on this device and merges after.
    if (useStore.getState().user?.mode === 'google') useStore.getState().signOut();
  });
  addEventListener('online', () => { if (useSync.getState().status === 'offline') useSync.setState({ status: 'syncing' }); });
  addEventListener('offline', () => { if (useSync.getState().status !== 'off') useSync.setState({ status: 'offline' }); });
}
