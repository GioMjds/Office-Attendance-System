import type { ApiErrorEnvelope } from './types';

const API_PREFIX = '/api/v1';

/**
 * Empty by default: the Vite dev server proxies /api to the Nest API, so
 * requests are same-origin and the httpOnly refresh cookie just works.
 * Set VITE_API_BASE_URL for a deployed split origin (cookie then needs
 * SameSite=None; Secure on the API side).
 */
const BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '';

/** Stable error shape from AllExceptionsFilter: { statusCode, code, message, details? }. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * The auth store registers itself here, so this module never imports it
 * (no cycle) while still being able to attach the Bearer token and trigger
 * one silent refresh on 401.
 */
export interface AuthBridge {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
}

let bridge: AuthBridge | null = null;

export function setAuthBridge(next: AuthBridge | null): void {
  bridge = next;
}

export interface ApiRequestInit extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Set false for the auth endpoints themselves (no refresh-on-401 loop). */
  retryOnUnauthorized?: boolean;
}

export async function apiFetch<T>(
  path: string,
  init: ApiRequestInit = {},
): Promise<T> {
  const { body, retryOnUnauthorized = true, ...rest } = init;
  let res = await send(path, rest, body);

  if (res.status === 401 && retryOnUnauthorized && bridge) {
    const token = await bridge.refreshAccessToken();
    if (token) {
      res = await send(path, rest, body);
    } else if (
      typeof window !== 'undefined' &&
      !window.location.pathname.startsWith('/login')
    ) {
      // Refresh failed: the session is gone. A full reset to /login is the
      // simplest correct recovery; the access token only lived in memory.
      window.location.assign('/login');
    }
  }

  return parse<T>(res);
}

function send(
  path: string,
  init: Omit<ApiRequestInit, 'body' | 'retryOnUnauthorized'>,
  body: unknown,
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = bridge?.getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let payload: BodyInit | undefined;
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    payload = JSON.stringify(body);
  }
  return fetch(`${BASE_URL}${API_PREFIX}${path}`, {
    ...init,
    headers,
    body: payload,
    credentials: 'include', // send the httpOnly refresh cookie
  });
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data: unknown = text ? safeJson(text) : undefined;
  if (!res.ok) {
    const envelope = data as Partial<ApiErrorEnvelope> | undefined;
    throw new ApiError(
      res.status,
      envelope?.code ?? 'HTTP_ERROR',
      envelope?.message ?? res.statusText,
      envelope?.details,
    );
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
