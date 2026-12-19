import { setAuthBridge } from '@/api/client';
import { authApi } from '@/api/services/auth';
import type { AuthEmployee } from '@/api/types';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

export interface AuthSnapshot {
  status: AuthStatus;
  employee: AuthEmployee | null;
}

/**
 * Framework-agnostic auth state. Lives outside React on purpose: route
 * `beforeLoad` guards run outside the component tree, so they read this
 * store through the router context, while components subscribe with
 * `useAuth()` (useSyncExternalStore).
 *
 * The access token is kept in memory only; the refresh token is an
 * httpOnly cookie the browser attaches for us.
 */
export class AuthStore {
  private accessToken: string | null = null;
  private employee: AuthEmployee | null = null;
  private status: AuthStatus = 'unknown';
  private snapshot: AuthSnapshot = { status: 'unknown', employee: null };
  private listeners = new Set<() => void>();
  private bootstrapPromise: Promise<void> | null = null;
  private refreshPromise: Promise<string | null> | null = null;

  constructor() {
    setAuthBridge({
      getAccessToken: () => this.accessToken,
      refreshAccessToken: () => this.refresh(),
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): AuthSnapshot => this.snapshot;

  isAuthenticated(): boolean {
    return this.status === 'authenticated' && this.employee !== null;
  }

  /** Silent refresh on first load; resolves once the session is known. */
  async bootstrap(): Promise<void> {
    if (this.status !== 'unknown') return;
    this.bootstrapPromise ??= this.refresh()
      .then(() => undefined)
      .finally(() => {
        this.bootstrapPromise = null;
      });
    await this.bootstrapPromise;
  }

  /** Single-flight: concurrent 401s share one refresh request. */
  refresh(): Promise<string | null> {
    this.refreshPromise ??= (async () => {
      try {
        const pair = await authApi.refresh();
        this.setSession(pair.accessToken, pair.employee);
        return pair.accessToken;
      } catch {
        this.clearSession();
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();
    return this.refreshPromise;
  }

  async login(email: string, password: string): Promise<void> {
    const pair = await authApi.login({ email, password });
    this.setSession(pair.accessToken, pair.employee);
  }

  async logout(): Promise<void> {
    try {
      await authApi.logout();
    } finally {
      this.clearSession();
    }
  }

  clearSession(): void {
    this.accessToken = null;
    this.employee = null;
    this.status = 'anonymous';
    this.emit();
  }

  private setSession(accessToken: string, employee: AuthEmployee): void {
    this.accessToken = accessToken;
    this.employee = employee;
    this.status = 'authenticated';
    this.emit();
  }

  private emit(): void {
    this.snapshot = { status: this.status, employee: this.employee };
    for (const listener of this.listeners) listener();
  }
}

export const authStore = new AuthStore();
