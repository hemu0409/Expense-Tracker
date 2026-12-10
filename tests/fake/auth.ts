// Test-only stand-in for firebase/auth: the signed-in user id comes from localStorage.fakeUid.
export const getAuth = () => ({});
export class GoogleAuthProvider {}
export const signInWithPopup = async () => ({ user: { uid: localStorage.fakeUid, displayName: 'Test', email: 'test@example.com', photoURL: null } });
export const signOut = async () => { localStorage.removeItem('fakeUid'); };
export function onAuthStateChanged(_a: unknown, cb: (u: { uid: string } | null) => void) {
  setTimeout(() => cb(localStorage.fakeUid ? { uid: localStorage.fakeUid } : null), 0);
  return () => undefined;
}
export type User = { uid: string };
