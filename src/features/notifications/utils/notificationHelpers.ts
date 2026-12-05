import { ROUTES } from '@/shared/constants/routes';
import type { NotificationCategory, SystemNotification } from '../api/notifications.api';

export interface CategoryDisplayMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export const NOTIFICATION_CATEGORY_META: Record<NotificationCategory, CategoryDisplayMeta> = {
  ORGANIZATION: {
    label: 'Organization',
    shortLabel: 'Org',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  TEAM_MANAGEMENT: {
    label: 'Team Management',
    shortLabel: 'Team',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  PROJECT: {
    label: 'Project',
    shortLabel: 'Project',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  MODERNIZATION: {
    label: 'Modernization',
    shortLabel: 'Modernization',
    badgeClass: 'bg-blue-50 text-[#244A70] border-blue-200',
  },
  DOWNLOAD: {
    label: 'Download',
    shortLabel: 'Downloads',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  CONTRACT_BILLING: {
    label: 'Contract & Billing',
    shortLabel: 'Billing',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  SYSTEM: {
    label: 'System',
    shortLabel: 'System',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function formatRelativeTime(dateInput: string): string {
  const timeMs = new Date(dateInput).getTime();
  if (Number.isNaN(timeMs)) return dateInput;

  const diffSec = Math.max(0, Math.floor((Date.now() - timeMs) / 1000));
  if (diffSec < 45) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return '1 minute ago';
  if (diffMin < 60) return `${diffMin} minutes ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours === 1) return '1 hour ago';
  if (diffHours < 24) return `${diffHours} hours ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;

  return new Date(timeMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface NotificationNavContext {
  currentOrganizationId?: string | null;
  can: (capability: string) => boolean;
  isPlatformAdmin?: boolean;
}

export interface NotificationNavResolution {
  allowed: boolean;
  targetPath: string | null;
  reason?: string;
}

export function resolveFe3NotificationTarget(
  item: SystemNotification,
  ctx: NotificationNavContext,
): NotificationNavResolution {
  // Block cross-organization deep-link if the user is currently scoped to a different org
  if (
    item.organizationId &&
    ctx.currentOrganizationId &&
    item.organizationId !== ctx.currentOrganizationId &&
    !ctx.isPlatformAdmin
  ) {
    return {
      allowed: false,
      targetPath: null,
      reason: 'This notification belongs to a different organization workspace.',
    };
  }

  const rawUrl = (item.actionUrl || item.link || '').trim();
  const resType = (item.resourceType || '').toUpperCase();
  const meta = item.metadata || {};
  const projectId =
    typeof meta.projectId === 'string' && meta.projectId ? meta.projectId : undefined;
  const screenId =
    typeof meta.screenId === 'string' && meta.screenId ? meta.screenId : undefined;

  // Map internal staff-only URLs safely onto FE3 Enterprise Portal routes
  if (resType === 'DELIVERABLE' || item.category === 'DOWNLOAD') {
    if (!ctx.can('deliverable.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to access Downloads.',
      };
    }
    return { allowed: true, targetPath: '/downloads' };
  }

  if (resType === 'CONTRACT' || rawUrl.startsWith('/sales/contracts') || rawUrl.startsWith('/contracts')) {
    if (!ctx.can('contract.view') && !ctx.can('billing.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to view Enterprise Contracts.',
      };
    }
    if (item.resourceId) {
      return { allowed: true, targetPath: `${ROUTES.BILLING.CONTRACTS}/${item.resourceId}` };
    }
    return { allowed: true, targetPath: ROUTES.BILLING.CONTRACTS };
  }

  if (resType === 'INVOICE' || rawUrl.startsWith('/billing/invoices')) {
    if (!ctx.can('billing.view') && !ctx.can('billing.invoices.view') && !ctx.can('invoice.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to view Invoices & Payments.',
      };
    }
    return { allowed: true, targetPath: ROUTES.BILLING.INVOICES };
  }

  if (resType === 'ORGANIZATION') {
    if (!ctx.can('organization.view') && !ctx.can('organization.members.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to view Organization settings.',
      };
    }
    return {
      allowed: true,
      targetPath:
        rawUrl === '/settings/team' ? '/settings/team' : '/settings/organization',
    };
  }

  if (resType === 'TEAM' || resType === 'USER' || item.category === 'TEAM_MANAGEMENT') {
    if (rawUrl.includes('role')) {
      return { allowed: true, targetPath: '/settings/roles' };
    }
    if (!ctx.can('organization.members.view') && !ctx.can('organization.view')) {
      return { allowed: true, targetPath: null };
    }
    return { allowed: true, targetPath: '/settings/team' };
  }

  if (resType === 'CONVERSION_REQUEST') {
    if (item.resourceId) {
      return { allowed: true, targetPath: `/conversion-requests/${item.resourceId}` };
    }
    return { allowed: true, targetPath: '/conversion-requests' };
  }

  if (resType === 'PROJECT' || item.category === 'PROJECT') {
    if (!ctx.can('project.view') && !ctx.can('organization.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to view Organization Projects.',
      };
    }
    if (rawUrl.startsWith('/managed-projects/') && item.resourceId) {
      return { allowed: true, targetPath: `/managed-projects/${item.resourceId}` };
    }
    return { allowed: true, targetPath: '/organisation/projects' };
  }

  if (resType === 'CONVERSION_JOB' || resType === 'VALIDATION_RUN' || item.category === 'MODERNIZATION') {
    if (!ctx.can('project.view') && !ctx.can('conversion.view')) {
      return {
        allowed: false,
        targetPath: null,
        reason: 'You do not have permission to view modernization results.',
      };
    }
    if (projectId && screenId) {
      return {
        allowed: true,
        targetPath:
          resType === 'VALIDATION_RUN'
            ? `/projects/${projectId}/screens/${screenId}/review`
            : `/projects/${projectId}/screens/${screenId}/result`,
      };
    }
    if (rawUrl && !rawUrl.startsWith('/queue') && !rawUrl.startsWith('/partners')) {
      return { allowed: true, targetPath: rawUrl };
    }
    return { allowed: true, targetPath: '/conversion-results' };
  }

  if (!rawUrl) {
    return { allowed: true, targetPath: null };
  }

  // Avoid sending customer portal users to internal FE2 routes that don't exist in FE3
  if (
    rawUrl.startsWith('/partners/') ||
    rawUrl.startsWith('/admin/') ||
    rawUrl.startsWith('/team-lead/') ||
    rawUrl.startsWith('/queue') ||
    rawUrl.startsWith('/sales/')
  ) {
    return { allowed: true, targetPath: null };
  }

  return { allowed: true, targetPath: rawUrl };
}
