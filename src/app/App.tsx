import React, { Suspense } from 'react';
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
          <Suspense
            fallback={
              <div className="flex h-screen w-screen items-center justify-center bg-[#F4F6F9]">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#244A70] border-t-transparent" role="status" aria-label="Loading" />
              </div>
            }
          >
            <RouterProvider router={router} />
          </Suspense>
          <GlobalToaster />
          <GlobalConfirmHost />
        </AppProviders>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};
export default App;
