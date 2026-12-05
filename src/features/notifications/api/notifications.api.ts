import { apiClient } from '@/services/api/apiClient';

export type NotificationCategory =
  | 'ORGANIZATION'
  | 'TEAM_MANAGEMENT'
  | 'PROJECT'
  | 'MODERNIZATION'
  | 'DOWNLOAD'
  | 'CONTRACT_BILLING'
  | 'SYSTEM';

export interface SystemNotification {
  id: string;
  recipientId?: string;
  organizationId?: string;
  type: string;
  category: NotificationCategory;
  title: string;
  message: string;
  isRead: boolean;
  readAt?: string | null;
  actorId?: string;
  resourceType?: string;
  resourceId?: string;
  actionUrl?: string;
  link?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationListParams {
  limit?: number;
  cursor?: string;
  isRead?: boolean;
  category?: NotificationCategory;
  organizationId?: string;
}

export interface NotificationListResponse {
  items: SystemNotification[];
  unreadCount: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const notificationsApi = {
  list: (params: NotificationListParams = {}) => {
    const qs = buildQuery({
      limit: params.limit,
      cursor: params.cursor,
      isRead: params.isRead === undefined ? undefined : String(params.isRead),
      category: params.category,
      organizationId: params.organizationId,
    });
    return apiClient.get<NotificationListResponse>(`/notifications${qs}`);
  },

  getUnreadCount: (params: { organizationId?: string; category?: NotificationCategory } = {}) => {
    const qs = buildQuery({
      organizationId: params.organizationId,
      category: params.category,
    });
    return apiClient.get<UnreadCountResponse>(`/notifications/unread-count${qs}`);
  },

  markRead: (id: string) =>
    apiClient.patch<{ id: string; isRead: boolean; readAt?: string; unreadCount?: number }>(
      `/notifications/${encodeURIComponent(id)}/read`,
      {},
    ),

  markAllRead: (body?: { organizationId?: string; category?: NotificationCategory }) =>
    apiClient.patch<{ updatedCount: number; unreadCount?: number }>(
      '/notifications/read-all',
      body || {},
    ),

  deleteNotification: (id: string) =>
    apiClient.delete<{ deleted: boolean; id: string; unreadCount?: number }>(
      `/notifications/${encodeURIComponent(id)}`,
    ),
};
