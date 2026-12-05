import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationsBell } from '../components/NotificationsBell';
import { notificationsApi } from '../api/notifications.api';
import { notify } from '@/shared/ui';

const mockNavigate = vi.fn();
let mockAuthState = {
  user: { id: 'user-1', email: 'owner@acme.io', fullName: 'Alice Owner', isPlatformAdmin: false },
  isAuthenticated: true,
};
let mockBootstrapState = {
  organization: { id: 'org-1', name: 'Acme Corp' },
  can: vi.fn((cap: string) => cap !== 'contract.view' && cap !== 'billing.view'),
};

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('@/app/providers', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/context/BootstrapContext', () => ({
  useBootstrap: () => mockBootstrapState,
}));

vi.mock('../api/notifications.api', () => ({
  notificationsApi: {
    list: vi.fn(),
    getUnreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    deleteNotification: vi.fn(),
  },
}));

describe('FE3 NotificationsBell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = {
      user: { id: 'user-1', email: 'owner@acme.io', fullName: 'Alice Owner', isPlatformAdmin: false },
      isAuthenticated: true,
    };
    mockBootstrapState = {
      organization: { id: 'org-1', name: 'Acme Corp' },
      can: vi.fn(() => true),
    };
    vi.mocked(notificationsApi.getUnreadCount).mockResolvedValue({ unreadCount: 3 });
    vi.mocked(notificationsApi.list).mockResolvedValue({
      items: [
        {
          id: 'n-1',
          type: 'DELIVERABLE_PUBLISHED',
          category: 'DOWNLOAD',
          title: 'Package Ready',
          message: 'Modernized bundle v1.0.0 is ready for download.',
          resourceType: 'DELIVERABLE',
          resourceId: 'del-1',
          actionUrl: '/downloads',
          isRead: false,
          createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        },
        {
          id: 'n-2',
          type: 'PROJECT_CREATED',
          category: 'PROJECT',
          title: 'Project Created',
          message: 'Payroll project created.',
          resourceType: 'PROJECT',
          resourceId: 'proj-1',
          actionUrl: '/organisation/projects',
          isRead: true,
          createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        },
      ],
      unreadCount: 1,
      nextCursor: 'n-2',
      hasMore: true,
    });
    vi.mocked(notificationsApi.markRead).mockResolvedValue({ id: 'n-1', isRead: true, unreadCount: 0 });
    vi.mocked(notificationsApi.markAllRead).mockResolvedValue({ updatedCount: 1, unreadCount: 0 });
    vi.mocked(notificationsApi.deleteNotification).mockResolvedValue({ deleted: true, id: 'n-1', unreadCount: 0 });
  });

  it('displays live unread count badge from API (not hardcoded)', async () => {
    render(
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('3');
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledWith({ organizationId: 'org-1' });
  });

  it('supports opening popover, cursor pagination load more, mark all read, and delete', async () => {
    render(
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));

    await waitFor(() => {
      expect(screen.getByText('Package Ready')).toBeInTheDocument();
      expect(screen.getByText('5 minutes ago')).toBeInTheDocument();
    });

    // Cursor pagination Load more (returns another unread item so Mark all as read remains active after deleting n-1)
    vi.mocked(notificationsApi.list).mockResolvedValueOnce({
      items: [
        {
          id: 'n-3',
          type: 'CONVERSION_COMPLETED',
          category: 'MODERNIZATION',
          title: 'Job Finished',
          message: 'Screen map converted.',
          isRead: false,
          createdAt: new Date().toISOString(),
        },
      ],
      unreadCount: 2,
      nextCursor: null,
      hasMore: false,
    });
    vi.mocked(notificationsApi.deleteNotification).mockResolvedValueOnce({
      deleted: true,
      id: 'n-1',
      unreadCount: 1,
    });
    fireEvent.click(screen.getByRole('button', { name: /Load more notifications/i }));
    await waitFor(() => {
      expect(screen.getByText('Job Finished')).toBeInTheDocument();
    });
    expect(notificationsApi.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'n-2' }),
    );

    // Delete single notification
    fireEvent.click(screen.getByRole('button', { name: /Delete notification: Package Ready/i }));
    await waitFor(() => {
      expect(notificationsApi.deleteNotification).toHaveBeenCalledWith('n-1');
      expect(screen.queryByText('Package Ready')).not.toBeInTheDocument();
    });

    // Mark all read (remaining n-3 unread)
    fireEvent.click(screen.getByRole('button', { name: /Mark all as read/i }));
    await waitFor(() => {
      expect(notificationsApi.markAllRead).toHaveBeenCalled();
    });
  });

  it('renders empty state and error state with retry recovery', async () => {
    vi.mocked(notificationsApi.list).mockRejectedValueOnce(new Error('Network unavailable'));

    render(
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');

    vi.mocked(notificationsApi.list).mockResolvedValueOnce({
      items: [],
      unreadCount: 0,
      nextCursor: null,
      hasMore: false,
    });
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument();
  });

  it('blocks navigation when user lacks permission or notification belongs to another org', async () => {
    const warnSpy = vi.spyOn(notify, 'warning').mockImplementation(() => '');
    mockBootstrapState.can = vi.fn(() => false);

    vi.mocked(notificationsApi.list).mockResolvedValueOnce({
      items: [
        {
          id: 'n-contract',
          type: 'CONTRACT_SENT_TO_CUSTOMER',
          category: 'CONTRACT_BILLING',
          title: 'Contract Ready',
          message: 'Sign contract CTR-1',
          resourceType: 'CONTRACT',
          resourceId: 'ctr-1',
          organizationId: 'org-1',
          actionUrl: '/billing/contracts/ctr-1',
          isRead: false,
          createdAt: new Date().toISOString(),
        },
      ],
      unreadCount: 1,
      nextCursor: null,
      hasMore: false,
    });

    render(
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));
    const item = await screen.findByText('Contract Ready');
    fireEvent.click(item);

    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/do not have permission/i));
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
