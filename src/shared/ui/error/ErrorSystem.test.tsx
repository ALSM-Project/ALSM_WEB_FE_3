import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  ErrorBoundary,
  ErrorState,
  NetworkErrorState,
} from './index';
import {
  AccessDeniedPage,
  NotFoundPage,
  ServerErrorPage,
  ServiceUnavailablePage,
  SessionExpiredPage,
} from '@/shared/pages';

const authState = vi.hoisted(() => ({
  isAuthenticated: true,
  isLoading: false,
  user: { id: 'u1', email: 'partner@alsm.test', role: 'VIEWER' },
}));

vi.mock('@/app/providers', () => ({
  useAuth: () => authState,
}));

const ThrowingChild: React.FC<{ shouldThrow: boolean }> = ({ shouldThrow }) => {
  if (shouldThrow) {
    throw new Error('INTERNAL_FE3_ERROR_LEAK');
  }
  return <div>Recovered View</div>;
};

describe('ALSM Enterprise Error State Design System (FE3)', () => {
  it('renders 403 AccessDeniedPage with enterprise shield illustration and safe navigation', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/restricted']}>
        <Routes>
          <Route path="/restricted" element={<AccessDeniedPage />} />
          <Route path="/dashboard" element={<h1>Partner Dashboard</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('ERROR 403 · RESTRICTED ACCESS')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Access Restricted' })).toBeInTheDocument();
    expect(container.textContent).not.toContain('🔒');

    fireEvent.click(screen.getByRole('button', { name: /Back to Dashboard/i }));
    expect(screen.getByRole('heading', { name: 'Partner Dashboard' })).toBeInTheDocument();
  });

  it('renders 404 NotFoundPage, 500 ServerErrorPage, 503 ServiceUnavailablePage, and SessionExpiredPage', () => {
    const { unmount: u1 } = render(
      <MemoryRouter initialEntries={['/unknown']}>
        <Routes>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('ERROR 404 · PAGE NOT FOUND')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to Dashboard/i })).toBeInTheDocument();
    u1();

    const { unmount: u2 } = render(
      <MemoryRouter>
        <ServerErrorPage referenceId="ERR-FE3-500" />
      </MemoryRouter>,
    );
    expect(screen.getByText('ERROR 500 · SYSTEM ERROR')).toBeInTheDocument();
    expect(screen.getByText('ERR-FE3-500')).toBeInTheDocument();
    u2();

    const { unmount: u3 } = render(
      <MemoryRouter>
        <ServiceUnavailablePage />
      </MemoryRouter>,
    );
    expect(screen.getByText('ERROR 503 · SERVICE UNAVAILABLE')).toBeInTheDocument();
    u3();

    render(
      <MemoryRouter>
        <SessionExpiredPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Your Session Has Expired' })).toBeInTheDocument();
  });

  it('ErrorBoundary catches render errors without leaking internal exception text', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} />
      </ErrorBoundary>,
    );

    expect(screen.getByText('APPLICATION ERROR · VIEW INTERRUPTED')).toBeInTheDocument();
    expect(screen.queryByText(/INTERNAL_FE3_ERROR_LEAK/)).not.toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('renders NetworkErrorState and embedded ErrorState with accessible alert role', () => {
    const onRetry = vi.fn();
    render(
      <>
        <NetworkErrorState reason="connection" onRetry={onRetry} />
        <ErrorState title="Unable to load deliverables" message="Retry shortly." onRetry={onRetry} />
      </>,
    );

    expect(screen.getByText('Connection Lost')).toBeInTheDocument();
    expect(screen.getByText('Unable to load deliverables')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });
});
