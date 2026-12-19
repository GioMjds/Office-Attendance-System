import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { routeTree } from './routeTree.gen';
import { authStore } from './auth/auth-store';
import type { AuthStore } from './auth/auth-store';
import { queryClient } from './lib/query-client';

export interface RouterContext {
  queryClient: QueryClient;
  auth: AuthStore;
}

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    context: { queryClient, auth: authStore } satisfies RouterContext,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // Required with TanStack Query: no preload SWR cache of its own.
    defaultPreloadStaleTime: 0,
  });

  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
