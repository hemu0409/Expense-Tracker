import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut } from 'firebase/auth';

// Public web config (safe in the browser; data is protected by security rules).
export const app = initializeApp({
  apiKey: 'AIzaSyC0zRQkN1MiTWp4gGPr83m2ZcvCIUcoyPs',
  authDomain: 'expense-tracker-e4051.firebaseapp.com',
  projectId: 'expense-tracker-e4051',
  storageBucket: 'expense-tracker-e4051.firebasestorage.app',
  messagingSenderId: '573528801427',
  appId: '1:573528801427:web:aa38c5bc36ef5a0bd04d66',
});

export const auth = getAuth(app);

export async function googleSignIn() {
  const res = await signInWithPopup(auth, new GoogleAuthProvider());
  const u = res.user;
  return { name: u.displayName ?? u.email ?? 'You', email: u.email ?? undefined, photo: u.photoURL ?? undefined };
}

export function explainAuthError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code === 'auth/operation-not-allowed') return 'Google sign-in is not switched on for this Firebase project yet.';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'Sign-in was closed before it finished.';
  if (code === 'auth/popup-blocked') return 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  if (code === 'auth/unauthorized-domain') return 'This address is not on the Firebase allowed-domains list.';
  return 'Sign-in did not work. Try again, or look around with sample data.';
}

export const signOutFirebase = () => fbSignOut(auth).catch(() => undefined);
