import { useQueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { useLingui } from '@lingui/react';
import { ErrorBoundary } from './components/shared';
import { AuthProvider } from './features';
import { useTRPC } from './lib';
import { LinguiProvider, LocaleSyncProvider, ThemeProvider, TrpcProvider, useAuth } from './providers';
import { router } from './router';

const Router: FunctionComponent = () => {
  const { i18n } = useLingui();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  return <RouterProvider key={i18n.locale} router={router} context={{ auth, queryClient, trpc }} />;
};

export const App: FunctionComponent = () => (
  <ErrorBoundary>
    <LinguiProvider>
      <TrpcProvider>
        <LocaleSyncProvider>
          <ThemeProvider>
            <AuthProvider>
              <Router />
            </AuthProvider>
          </ThemeProvider>
        </LocaleSyncProvider>
      </TrpcProvider>
    </LinguiProvider>
  </ErrorBoundary>
);
