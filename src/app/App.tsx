import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { AppProviders } from './providers';
import { queryClient } from './queryClient';
import { router } from './router';
import { GlobalToaster } from '@/shared/ui/Toast';
import { GlobalConfirmHost } from '@/shared/ui/ConfirmationDialog';
import { ErrorBoundary } from '@/shared/ui/error';

export const App: React.FC = () => {
  return (
    <ErrorBoundary fullPage>
      <QueryClientProvider client={queryClient}>
        <AppProviders>
          <RouterProvider router={router} />
          <GlobalToaster />
          <GlobalConfirmHost />
        </AppProviders>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};
export default App;
