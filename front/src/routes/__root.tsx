import { createRootRouteWithContext, Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import type { RouterContext } from '../router-context';
import { Toaster } from '../components/legacy-ui';
import { useAuth } from '../providers';
import { navStore } from '../stores';

const RootComponent = () => {
  const auth = useAuth();
  const router = useRouter();
  const authStatus = useRef(auth.status);

  useEffect(() => {
    if (authStatus.current !== auth.status) {
      router.invalidate();
      authStatus.current = auth.status;
    }
  }, [auth.status, router]);

  useEffect(() => {
    const unsubscribers = [
      router.subscribe('onBeforeNavigate', navStore.addRouterEvent),
      router.subscribe('onBeforeLoad', navStore.addRouterEvent),
      router.subscribe('onLoad', navStore.addRouterEvent),
      router.subscribe('onBeforeRouteMount', navStore.addRouterEvent),
      router.subscribe('onRendered', navStore.addRouterEvent),
    ];

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [router]);

  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (<RootComponent />),
});
