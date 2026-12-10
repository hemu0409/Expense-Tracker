import { create } from 'zustand';

/* Sync status, kept apart from sync.ts so screens can show it without loading Firestore. */

/** Short label for the sync state, shown in the sidebar and Settings. */
export const syncLabel = (status: string, google: boolean) =>
  !google ? 'Saved on this device'
  : status === 'synced' ? 'Synced to your account'
  : status === 'syncing' ? 'Syncing…'
  : status === 'offline' ? 'Offline · will sync when back online'
  : status === 'error' ? 'Sync paused · will retry'
  : 'Connecting…';

export const useSync = create<{ status: 'off' | 'syncing' | 'synced' | 'offline' | 'error'; at: number }>(() => ({ status: 'off', at: 0 }));
