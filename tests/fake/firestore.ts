// Test-only stand-in for firebase/firestore: a shared in-memory cloud served by the synctest dev server.
type Data = Record<string, unknown>;
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const collection = (_db: unknown, ...path: string[]) => ({ path: path.join('/') });
export const doc = (col: { path: string }, id: string) => ({ col: col.path, id });
export function writeBatch() {
  const writes: [string, string, Data][] = [];
  return {
    set: (d: { col: string; id: string }, data: Data) => { writes.push([d.col, d.id, data]); },
    commit: () => fetch('/__fake/batch', { method: 'POST', body: JSON.stringify(writes) }).then(() => undefined),
  };
}
export function onSnapshot(col: { path: string }, _o: unknown, next: (s: unknown) => void) {
  let since = 0, alive = true;
  const tick = async () => {
    if (!alive) return;
    const r = await fetch(`/__fake/items?col=${encodeURIComponent(col.path)}&since=${since}`).then((x) => x.json()).catch(() => null);
    if (r && alive && (r.docs.length || since === 0)) {
      since = r.seq || 1;
      next({ metadata: { fromCache: false }, docChanges: () => r.docs.map((d: { id: string; data: Data }) => ({ type: 'modified', doc: { id: d.id, data: () => d.data } })) });
    } else if (r) since = Math.max(since, r.seq);
    if (alive) setTimeout(tick, 250);
  };
  tick();
  return () => { alive = false; };
}
