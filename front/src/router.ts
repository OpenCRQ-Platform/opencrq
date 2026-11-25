import { createRouter } from '@tanstack/react-router';
import { routeTree } from '../routeTree.gen';
import { RouteErrorComponent } from '../components/layout/route-error';
import { RouteNotFoundComponent } from '../components/layout/route-not-found';
import { hotSingleton } from './hot-singleton';
import { createPageScrollReset } from './page-scroll-reset';
import { registerRouter } from './tenant-accessor';
import { routeTree } from './routeTree.gen';
import { RouteErrorComponent } from './components/layout/route-error';
import { RouteNotFoundComponent } from './components/layout/route-not-found';
import { createPageScrollReset } from './lib/page-scroll-reset';
import { registerRouter } from './lib/tenant-accessor';

const createAppRouter = () => {
  const pageScrollReset = createPageScrollReset();
  const created = createRouter({
    routeTree,
    // Injected by the `Router` component of app.tsx.
    context: {
      auth: undefined!,
      queryClient: undefined!,
      trpc: undefined!,
    },
    defaultPreload: 'intent',
    scrollRestoration: true,
    scrollToTopSelectors: pageScrollReset.scrollToTopSelectors,
    defaultStructuralSharing: true,
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteErrorComponent,
    defaultNotFoundComponent: RouteNotFoundComponent,
  });
  pageScrollReset.trackNavigations(created);
  registerRouter(created);
  return created;
};

// A component hot-reloaded in dev imports a fresh copy of this module through the `lib` barrel: a
// second router, never rendered, would become the one every request reads its tenant from. Vitest
// gives each module a hot context too, which must not carry a router from one test file to the next.
export const router = hotSingleton(import.meta.env.MODE === 'test' ? undefined : import.meta.hot, 'router', createAppRouter);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router,
  }
  interface StaticDataRouteOption {
    isVirtual?: boolean,
  }
}
