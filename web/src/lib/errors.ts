import { ApiError } from '@/api/client';

/** Uniform user-facing message for query/mutation failures. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : 'Something went wrong. Please try again.';
}
