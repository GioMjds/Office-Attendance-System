import { apiFetch } from '../client';
import type { AuthEmployee, TokenPairResponse } from '../types';

export interface LoginInput {
  email: string;
  password: string;
}

/**
 * Auth endpoints. login/refresh/logout opt out of refresh-on-401: they ARE
 * the refresh mechanism, and the refresh token rides an httpOnly cookie
 * that `apiFetch` always sends (credentials: 'include').
 */
export const authApi = {
  login: (input: LoginInput) =>
    apiFetch<TokenPairResponse>('/auth/login', {
      method: 'POST',
      body: input,
      retryOnUnauthorized: false,
    }),
  refresh: () =>
    apiFetch<TokenPairResponse>('/auth/refresh', {
      method: 'POST',
      retryOnUnauthorized: false,
    }),
  logout: () =>
    apiFetch<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      retryOnUnauthorized: false,
    }),
  me: () => apiFetch<AuthEmployee>('/auth/me'),
};
