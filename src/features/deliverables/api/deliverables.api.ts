import { apiClient } from '@/services/api/apiClient';

export type DeliverableStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'READY_FOR_REVIEW'
  | 'REVISION_REQUESTED';
export type DeliverablePackageType =
  | 'FULL_MODERNIZATION_PACKAGE'
  | 'DATA_MIGRATION_PACKAGE'
  | 'FRONTEND_COMPONENTS'
  | 'BACKEND_SERVICES'
  | 'VALIDATION_REPORT'
  | 'TECHNICAL_REPORT'
  | 'REVIEW_REPORT';

export interface DeliverableCustomerReview {
  decision: 'APPROVED' | 'REVISION_REQUESTED';
  reviewedByUserId: string;
  reviewedByUserName: string;
  reviewedAt: string;
  feedbackNotes?: string;
}

export interface DeliverableItem {
  id: string;
  projectId: string;
  projectName: string;
  organizationId: string;
  version: string;
  title: string;
  description: string;
  packageType: DeliverablePackageType;
  fileCount: number;
  totalSizeFormatted: string;
  downloadUrl?: string;
  status: DeliverableStatus;
  customerReview?: DeliverableCustomerReview;
  createdAt: string;
  updatedAt: string;
}

export const deliverablesApi = {
  getDeliverables: async (projectId?: string): Promise<DeliverableItem[]> => {
    try {
      const url = projectId ? `/deliverables?projectId=${projectId}` : '/deliverables';
      const response = await apiClient.get<DeliverableItem[]>(url);
      return Array.isArray(response) ? response : [];
    } catch (err) {
      console.error('Failed to fetch deliverables:', err);
      return [];
    }
  },

  getDeliverableById: async (id: string): Promise<DeliverableItem | null> => {
    try {
      return await apiClient.get<DeliverableItem>(`/deliverables/${id}`);
    } catch {
      return null;
    }
  },

  reviewDeliverable: async (
    id: string,
    decision: 'APPROVED' | 'REVISION_REQUESTED',
    feedbackNotes?: string,
  ): Promise<DeliverableItem> => {
    return apiClient.post<DeliverableItem>(`/deliverables/${id}/review`, {
      decision,
      feedbackNotes,
    });
  },

  downloadDeliverableZip: async (item: Pick<DeliverableItem, 'projectId' | 'projectName' | 'version' | 'downloadUrl'>): Promise<void> => {
    const rawUrl = item.downloadUrl?.trim();
    const cleanPath = rawUrl ? rawUrl.replace(/^\/api\/v1/, '') : '';
    const blob = cleanPath
      ? await apiClient.get<Blob>(cleanPath, { responseType: 'blob' })
      : await apiClient.post<Blob>(`/projects/${item.projectId}/partner-export/download`, {}, { responseType: 'blob' });

    if (blob.type && blob.type.includes('text/html')) {
      throw new Error('Download returned an HTML page instead of a ZIP archive.');
    }

    const baseName = (item.projectName || 'modernized-bundle')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const versionSuffix = item.version ? `-${item.version.replace(/[^a-zA-Z0-9._-]/g, '')}` : '';
    const filename = `${baseName || 'modernized-bundle'}${versionSuffix}.zip`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};
