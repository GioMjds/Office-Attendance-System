import { useSyncExternalStore } from 'react';
import { authStore } from './auth-store';
import type { AuthSnapshot } from './auth-store';

/** Subscribe a component to the auth store (access token stays in memory). */
export function useAuth(): AuthSnapshot {
  return useSyncExternalStore(
    authStore.subscribe,
    authStore.getSnapshot,
    authStore.getSnapshot,
  );
}
