import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';

/**
 * `@Cookie('name')` — the named cookie's value, or `undefined` when absent
 * (or cleared to an empty value). Reads `req.cookies` when cookie-parser
 * populated it, otherwise parses the raw `Cookie` header, so it works with
 * or without the middleware. Never throws.
 */
export const Cookie = createParamDecorator(
  (name: string | undefined, ctx: ExecutionContext): string | undefined => {
    if (!name) return undefined;
    const req = ctx
      .switchToHttp()
      .getRequest<NodeRequest & { cookies?: Record<string, unknown> }>();

    const jarValue = req.cookies?.[name];
    if (typeof jarValue === 'string' && jarValue) return jarValue;

    const header = req.headers.cookie;
    if (!header) return undefined;
    const raw = Array.isArray(header) ? header.join('; ') : header;
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      if (part.slice(0, eq).trim() !== name) continue;
      const value = part.slice(eq + 1).trim();
      if (!value) return undefined;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
    return undefined;
  },
);
