import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

interface HttpResponseLike {
  status: (code: number) => HttpResponseLike;
  json: (body: unknown) => unknown;
}

const DEFAULT_CODE_BY_STATUS = new Map([
  [400, 'BAD_REQUEST'],
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
  [409, 'CONFLICT'],
  [422, 'UNPROCESSABLE_ENTITY'],
  [429, 'TOO_MANY_REQUESTS'],
]) satisfies ReadonlyMap<number, string>;

function defaultCodeForStatus(status: number): string {
  return (
    DEFAULT_CODE_BY_STATUS.get(status) ??
    (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR')
  );
}

interface NormalizedError {
  code: string;
  message: string;
  details?: unknown;
}

/**
 * Maps every thrown error to the one standard error body:
 * `{ statusCode, code, message, details? }` (docs/03-architecture.md §9).
 *
 * - `DomainException` (and any `HttpException` whose response object carries
 *   a `code`) keeps its stable code.
 * - Other `HttpException`s get a default code for their status; an array
 *   `message` (validation pipes) is joined into one string.
 * - Anything else becomes a generic 500 — the real error is logged
 *   server-side with its stack and never leaked to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponseLike>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const { code, message, details } = this.normalize(
        exception.getResponse(),
        status,
      );
      response.status(status).json({
        statusCode: status,
        code,
        message,
        ...(details === undefined ? {} : { details }),
      });
      return;
    }

    this.logger.error(
      'Unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );
    response.status(500).json({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
  }

  private normalize(payload: unknown, status: number): NormalizedError {
    const fallbackCode = defaultCodeForStatus(status);

    if (typeof payload === 'string') {
      return { code: fallbackCode, message: payload };
    }

    if (payload !== null && typeof payload === 'object') {
      const record = payload as Record<string, unknown>;
      const rawMessage = record['message'];
      const message = Array.isArray(rawMessage)
        ? rawMessage.map((entry) => String(entry)).join('; ')
        : typeof rawMessage === 'string'
          ? rawMessage
          : 'Request failed.';
      const code =
        typeof record['code'] === 'string' ? record['code'] : fallbackCode;
      return {
        code,
        message,
        ...(record['details'] === undefined
          ? {}
          : { details: record['details'] }),
      };
    }

    return { code: fallbackCode, message: 'Request failed.' };
  }
}
