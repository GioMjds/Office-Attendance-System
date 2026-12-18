import { HttpException, HttpStatus } from '@nestjs/common';
import { isUniqueViolation } from '../utils/unique-violation.js';

export class DomainException extends HttpException {
  readonly code: string;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    details?: unknown,
  ) {
    super(
      details === undefined ? { code, message } : { code, message, details },
      status,
    );
    this.code = code;
    this.details = details;
  }
}

export const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);

export const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);

export const conflict = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.CONFLICT);

export function conflictOr(
  err: unknown,
  code: string,
  message: string,
): unknown {
  return isUniqueViolation(err)
    ? new DomainException(code, message, HttpStatus.CONFLICT)
    : err;
}

export function required<T>(row: T | null | undefined, err: () => Error): T {
  if (row == null) throw err();
  return row;
}
