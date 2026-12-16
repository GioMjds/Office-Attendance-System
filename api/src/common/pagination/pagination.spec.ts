import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  paginatedResult,
  resolvePagination,
} from './pagination.js';
import { paginationQuerySchema } from './pagination.schema.js';

describe('resolvePagination', () => {
  it('applies defaults when nothing is given', () => {
    expect(resolvePagination()).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(resolvePagination({})).toEqual({
      page: 1,
      limit: DEFAULT_LIMIT,
      offset: 0,
    });
  });

  it('computes the offset from page and limit', () => {
    expect(resolvePagination({ page: 3, limit: 10 })).toEqual({
      page: 3,
      limit: 10,
      offset: 20,
    });
  });

  it('caps the limit at MAX_LIMIT', () => {
    expect(resolvePagination({ limit: 10_000 }).limit).toBe(MAX_LIMIT);
  });

  it('floors page and limit at 1 and truncates fractions', () => {
    expect(resolvePagination({ page: 0, limit: 0 })).toEqual({
      page: 1,
      limit: 1,
      offset: 0,
    });
    expect(resolvePagination({ page: 2.9, limit: 5.5 })).toEqual({
      page: 2,
      limit: 5,
      offset: 5,
    });
  });

  it('falls back to defaults for non-finite values', () => {
    expect(resolvePagination({ page: Number.NaN, limit: Infinity })).toEqual({
      page: 1,
      limit: 20,
      offset: 0,
    });
  });
});

describe('paginatedResult', () => {
  it('wraps items with paging metadata', () => {
    const pagination = resolvePagination({ page: 2, limit: 2 });
    expect(paginatedResult(['c', 'd'], 5, pagination)).toEqual({
      items: ['c', 'd'],
      page: 2,
      limit: 2,
      total: 5,
      totalPages: 3,
    });
  });

  it('reports zero total pages for an empty result', () => {
    expect(paginatedResult([], 0, resolvePagination())).toEqual({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });
});

describe('paginationQuerySchema', () => {
  it('defaults page and limit and coerces query strings', () => {
    expect(paginationQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
    });
    expect(paginationQuerySchema.parse({ page: '2', limit: '50' })).toEqual({
      page: 2,
      limit: 50,
    });
  });

  it('rejects a limit above the cap at the edge', () => {
    expect(() =>
      paginationQuerySchema.parse({ limit: String(MAX_LIMIT + 1) }),
    ).toThrow();
  });
});
