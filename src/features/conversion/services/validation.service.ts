import { apiClient } from '@/services/api/apiClient';
import type {
  ReviewFindingInput,
  ValidationFinding,
  ValidationRun,
} from '../types/validation';

export type ProjectValidationStatusCategory =
  | 'PASSED'
  | 'STATIC_PASSED'
  | 'STATIC_ISSUES'
  | 'ISSUES_FOUND'
  | 'REQUIRES_REVIEW'
  | 'QUEUED'
  | 'WAITING_FOR_RATE_LIMIT'
  | 'PROCESSING'
  | 'FAILED'
  | 'STALE'
  | 'NOT_VALIDATED'
  | 'CONVERSION_INCOMPLETE';

export interface ProjectValidationProgramRow {
  screenId: string;
  screenName: string;
  conversionJobId?: string;
  conversionStatus: string;
  latestRun: ValidationRun | null;
  statusCategory: ProjectValidationStatusCategory;
}

export interface ProjectValidationSummaryResponse {
  projectId: string;
  totalPrograms: number;
  conversionCompleted: number;
  conversionFailed: number;
  eligibleForValidation: number;
  queued: number;
  waitingForRateLimit: number;
  processing: number;
  passed: number;
  staticPassed: number;
  staticIssues: number;
  requiresReview: number;
  programsWithFindings: number;
  totalFindings: number;
  failed: number;
  notValidated: number;
  staleCount: number;
  completedCount: number;
  fullyValidated: boolean;
  programs: ProjectValidationProgramRow[];
}

export class ValidationService {
  checkAiValidationReadiness(projectId: string): Promise<{ ready: true }> {
    return apiClient.get<{ ready: true }>(`/projects/${encodeURIComponent(projectId)}/ai-validation-readiness`);
  }

  triggerAiValidation(
    projectId: string,
    conversionJobId: string,
    targetFilePath?: string,
  ): Promise<ValidationRun> {
    const url = `/projects/${projectId}/conversions/${conversionJobId}/validation-runs`;
    return targetFilePath
      ? apiClient.post<ValidationRun>(url, { targetFilePath })
      : apiClient.post<ValidationRun>(url);
  }

  listValidationRuns(projectId: string, conversionJobId: string): Promise<ValidationRun[]> {
    return apiClient.get<ValidationRun[]>(
      `/projects/${projectId}/conversions/${conversionJobId}/validation-runs`,
    );
  }

  getProjectValidationSummary(projectId: string): Promise<ProjectValidationSummaryResponse> {
    return apiClient.get<ProjectValidationSummaryResponse>(
      `/projects/${encodeURIComponent(projectId)}/validation-summary`,
    );
  }

  triggerBulkAiValidation(
    projectId: string,
    payload: { conversionJobIds?: string[]; mode?: 'FAILED_ONLY' | 'ALL_ELIGIBLE' | 'SELECTED' },
  ): Promise<{ queuedCount: number; queuedRunIds: string[]; skipped: Array<{ conversionJobId: string; reason: string }> }> {
    return apiClient.post(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/bulk`,
      payload,
    );
  }

  runProjectStaticValidation(projectId: string): Promise<{
    projectId: string;
    programsChecked: number;
    totalStaticFindings: number;
    durationMs: number;
    crossProgram?: {
      programsAnalyzed: number;
      callEdges: unknown[];
      sharedCopybooks: string[];
      missingTargetsCount: number;
      paramMismatchesCount: number;
    } | null;
    summary: ProjectValidationSummaryResponse;
  }> {
    return apiClient.post(`/projects/${encodeURIComponent(projectId)}/static-validation`);
  }

  getValidationRun(projectId: string, validationRunId: string): Promise<ValidationRun> {
    return apiClient.get<ValidationRun>(
      `/projects/${projectId}/validation-runs/${validationRunId}`,
    );
  }

  listValidationFindings(
    projectId: string,
    validationRunId: string,
  ): Promise<ValidationFinding[]> {
    return apiClient.get<ValidationFinding[]>(
      `/projects/${projectId}/validation-runs/${validationRunId}/findings`,
    );
  }

  reviewFinding(
    projectId: string,
    validationRunId: string,
    findingId: string,
    input: ReviewFindingInput,
  ): Promise<ValidationFinding> {
    return apiClient.patch<ValidationFinding>(
      `/projects/${projectId}/validation-runs/${validationRunId}/findings/${findingId}/review`,
      input,
    );
  }

  listAiSuggestions(
    projectId: string,
    validationRunId: string,
    findingId: string,
  ) {
    return apiClient.get<import('../types/validation').AiFixSuggestion[]>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/findings/${encodeURIComponent(findingId)}/ai-suggestions`,
    );
  }

  generateAiSuggestion(
    projectId: string,
    validationRunId: string,
    findingId: string,
    instruction?: string,
  ) {
    return apiClient.post<import('../types/validation').AiFixSuggestion>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/findings/${encodeURIComponent(findingId)}/ai-suggestions`,
      instruction ? { instruction } : {},
    );
  }

  validateAiSuggestion(
    projectId: string,
    validationRunId: string,
    suggestionId: string,
  ) {
    return apiClient.post<import('../types/validation').AiFixSuggestion>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/ai-suggestions/${encodeURIComponent(suggestionId)}/validate`,
      {},
    );
  }

  applyAiSuggestion(
    projectId: string,
    validationRunId: string,
    suggestionId: string,
    confirmApply: boolean,
    reviewNote?: string,
  ) {
    return apiClient.post<import('../types/validation').AiFixSuggestion>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/ai-suggestions/${encodeURIComponent(suggestionId)}/apply`,
      { confirmApply, ...(reviewNote ? { reviewNote } : {}) },
    );
  }

  rejectAiSuggestion(
    projectId: string,
    validationRunId: string,
    suggestionId: string,
    reviewNote?: string,
  ) {
    return apiClient.post<import('../types/validation').AiFixSuggestion>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/ai-suggestions/${encodeURIComponent(suggestionId)}/reject`,
      reviewNote ? { reviewNote } : {},
    );
  }

  rollbackAiSuggestion(
    projectId: string,
    validationRunId: string,
    suggestionId: string,
  ) {
    return apiClient.post<import('../types/validation').AiFixSuggestion>(
      `/projects/${encodeURIComponent(projectId)}/validation-runs/${encodeURIComponent(validationRunId)}/ai-suggestions/${encodeURIComponent(suggestionId)}/rollback`,
      {},
    );
  }
}

export const validationService = new ValidationService();
