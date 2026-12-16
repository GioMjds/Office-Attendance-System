export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export interface PaginationInput {
  readonly page?: number;
  readonly limit?: number;
}

export interface ResolvedPagination {
  readonly page: number;
  readonly limit: number;
  /** Rows to skip before taking `limit` (SQL OFFSET). */
  readonly offset: number;
}

function positiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

/**
 * Normalizes raw `page`/`limit` input: defaults applied, `page` floored at
 * 1, `limit` capped at `MAX_LIMIT` so no endpoint can be asked for an
 * unbounded page. Feature routes should still validate with
 * `paginationQuerySchema` at the edge; this is the defensive second layer.
 */
export function resolvePagination(
  input: PaginationInput = {},
): ResolvedPagination {
  const page = positiveInt(input.page, DEFAULT_PAGE);
  const limit = Math.min(MAX_LIMIT, positiveInt(input.limit, DEFAULT_LIMIT));
  return { page, limit, offset: (page - 1) * limit };
}

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export function paginatedResult<T>(
  items: readonly T[],
  total: number,
  pagination: ResolvedPagination,
): PaginatedResult<T> {
  return {
    items,
    page: pagination.page,
    limit: pagination.limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / pagination.limit),
  };
}
