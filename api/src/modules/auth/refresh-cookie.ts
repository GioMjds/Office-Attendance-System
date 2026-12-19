export const REFRESH_COOKIE_NAME = 'refreshToken';

/** Scoped to the auth routes so the cookie is sent only where it is needed. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function serializeRefreshCookie(
  token: string,
  maxAgeSeconds: number,
  secure: boolean,
): string {
  return [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    `Path=${REFRESH_COOKIE_PATH}`,
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function serializeClearRefreshCookie(secure: boolean): string {
  return [
    `${REFRESH_COOKIE_NAME}=`,
    'HttpOnly',
    `Path=${REFRESH_COOKIE_PATH}`,
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
