import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { validationService } from '../services/validation.service';
import {
  ValidationRunStatus,
  type ReviewFindingInput,
  type ValidationRun,
} from '../types/validation';
import { validationKeys } from './validationKeys';
import { projectKeys } from '@/features/projects/queries/projectKeys';

const ACTIVE_VALIDATION_STATUSES = new Set<ValidationRunStatus>([
  ValidationRunStatus.QUEUED,
  ValidationRunStatus.PROCESSING,
]);

export function validationRunPollingInterval(run: ValidationRun | undefined): number | false {
  return run && ACTIVE_VALIDATION_STATUSES.has(run.status) ? 3000 : false;
}

export function useProjectValidationSummary(projectId: string, enabled = true) {
  return useQuery({
    queryKey: validationKeys.projectSummary(projectId),
    queryFn: () => validationService.getProjectValidationSummary(projectId),
    enabled: enabled && Boolean(projectId),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const active = data.queued + data.waitingForRateLimit + data.processing;
      return active > 0 ? 4000 : false;
    },
    refetchIntervalInBackground: false,
  });
}

export function useBulkTriggerAiValidation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { conversionJobIds?: string[]; mode?: 'FAILED_ONLY' | 'ALL_ELIGIBLE' | 'SELECTED' }) =>
      validationService.triggerBulkAiValidation(projectId, payload),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: validationKeys.projectSummary(projectId) });
    },
  });
}

export function useRunProjectStaticValidation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => validationService.runProjectStaticValidation(projectId),
    retry: false,
    onSuccess: (res) => {
      if (res?.summary) {
        queryClient.setQueryData(validationKeys.projectSummary(projectId), res.summary);
      } else {
        queryClient.invalidateQueries({ queryKey: validationKeys.projectSummary(projectId) });
      }
    },
  });
}

export function useValidationRuns(
  projectId: string,
  conversionJobId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: validationKeys.runs(projectId, conversionJobId ?? 'none'),
    queryFn: () => validationService.listValidationRuns(projectId, conversionJobId as string),
    enabled: enabled && Boolean(projectId) && Boolean(conversionJobId),
  });
}

export function useValidationRun(
  projectId: string,
  validationRunId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: validationKeys.run(projectId, validationRunId ?? 'none'),
    queryFn: () => validationService.getValidationRun(projectId, validationRunId as string),
    enabled: enabled && Boolean(projectId) && Boolean(validationRunId),
    refetchInterval: (query) => validationRunPollingInterval(query.state.data),
  });
}

export function useValidationFindings(
  projectId: string,
  validationRunId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: validationKeys.findings(projectId, validationRunId ?? 'none'),
    queryFn: () =>
      validationService.listValidationFindings(projectId, validationRunId as string),
    enabled: enabled && Boolean(projectId) && Boolean(validationRunId),
  });
}

export interface TriggerAiValidationVariables {
  targetFilePath?: string;
}

export function useTriggerAiValidation(projectId: string, conversionJobId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (vars?: TriggerAiValidationVariables | void) =>
      validationService.triggerAiValidation(
        projectId,
        conversionJobId as string,
        vars && typeof vars === 'object' ? vars.targetFilePath : undefined,
      ),
    retry: false,
    onSuccess: (run) => {
      queryClient.setQueryData(validationKeys.run(projectId, run.id), run);
      queryClient.invalidateQueries({
        queryKey: validationKeys.runs(projectId, run.conversionJobId),
      });
      queryClient.invalidateQueries({ queryKey: projectKeys.screens(projectId) });
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    },
  });
}

interface ReviewMutationVariables {
  findingId: string;
  input: ReviewFindingInput;
}

export function useReviewValidationFinding(projectId: string, validationRunId: string | undefined) {
  const queryClient = useQueryClient();
  const findingsKey = validationKeys.findings(projectId, validationRunId ?? 'none');

  return useMutation({
    mutationFn: ({ findingId, input }: ReviewMutationVariables) =>
      validationService.reviewFinding(
        projectId,
        validationRunId as string,
        findingId,
        input,
      ),
    retry: false,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: findingsKey });
      queryClient.invalidateQueries({ queryKey: projectKeys.screens(projectId) });
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
      queryClient.invalidateQueries({ queryKey: projectKeys.all });
    },
  });
}

export function useAiSuggestions(
  projectId: string,
  validationRunId: string | undefined,
  findingId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: [
      'validation-ai-suggestions',
      projectId,
      validationRunId ?? 'none',
      findingId ?? 'none',
    ],
    queryFn: () =>
      validationService.listAiSuggestions(
        projectId,
        validationRunId as string,
        findingId as string,
      ),
    enabled: Boolean(enabled && projectId && validationRunId && findingId),
  });
}

export function useGenerateAiSuggestion(
  projectId: string,
  validationRunId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ findingId, instruction }: { findingId: string; instruction?: string }) =>
      validationService.generateAiSuggestion(
        projectId,
        validationRunId as string,
        findingId,
        instruction,
      ),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({
        queryKey: [
          'validation-ai-suggestions',
          projectId,
          validationRunId ?? 'none',
          vars.findingId,
        ],
      });
    },
  });
}

export function useValidateAiSuggestion(
  projectId: string,
  validationRunId: string | undefined,
  findingId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (suggestionId: string) =>
      validationService.validateAiSuggestion(
        projectId,
        validationRunId as string,
        suggestionId,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          'validation-ai-suggestions',
          projectId,
          validationRunId ?? 'none',
          findingId ?? 'none',
        ],
      });
    },
  });
}

export function useApplyAiSuggestion(
  projectId: string,
  validationRunId: string | undefined,
  findingId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      suggestionId,
      confirmApply,
      reviewNote,
    }: {
      suggestionId: string;
      confirmApply: boolean;
      reviewNote?: string;
    }) =>
      validationService.applyAiSuggestion(
        projectId,
        validationRunId as string,
        suggestionId,
        confirmApply,
        reviewNote,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          'validation-ai-suggestions',
          projectId,
          validationRunId ?? 'none',
          findingId ?? 'none',
        ],
      });
      queryClient.invalidateQueries({
        queryKey: validationKeys.findings(projectId, validationRunId ?? 'none'),
      });
      queryClient.invalidateQueries({ queryKey: ['conversion-result'] });
      queryClient.invalidateQueries({ queryKey: ['conversions'] });
      queryClient.invalidateQueries({ queryKey: ['screens'] });
    },
  });
}

export function useRejectAiSuggestion(
  projectId: string,
  validationRunId: string | undefined,
  findingId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ suggestionId, reviewNote }: { suggestionId: string; reviewNote?: string }) =>
      validationService.rejectAiSuggestion(
        projectId,
        validationRunId as string,
        suggestionId,
        reviewNote,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          'validation-ai-suggestions',
          projectId,
          validationRunId ?? 'none',
          findingId ?? 'none',
        ],
      });
    },
  });
}

export function useRollbackAiSuggestion(
  projectId: string,
  validationRunId: string | undefined,
  findingId: string | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (suggestionId: string) =>
      validationService.rollbackAiSuggestion(
        projectId,
        validationRunId as string,
        suggestionId,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          'validation-ai-suggestions',
          projectId,
          validationRunId ?? 'none',
          findingId ?? 'none',
        ],
      });
      queryClient.invalidateQueries({ queryKey: ['conversion-result'] });
      queryClient.invalidateQueries({ queryKey: ['conversions'] });
    },
  });
}
