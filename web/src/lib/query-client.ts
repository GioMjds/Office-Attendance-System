import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => {
          // 4xx answers won't change on retry; 429 is the throttle budget.
          if (
            error instanceof ApiError &&
            (error.statusCode < 500 || error.statusCode === 429)
          ) {
            return false;
          }
          return failureCount < 2;
        },
      },
      mutations: { retry: false },
    },
  });
}

/** One client per app instance (SPA: module singleton is fine). */
export const queryClient = createQueryClient();
