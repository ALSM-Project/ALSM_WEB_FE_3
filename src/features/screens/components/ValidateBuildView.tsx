import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  CheckCircle2,
  ArrowRight,
  Bot,
  LoaderCircle,
  AlertCircle,
  Clock3,
} from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { ApiError } from '@/services/api/apiError';
import {
  conversionService,
  type ConversionJob,
} from '@/features/conversion/services/conversion.service';
import { validationService } from '@/features/conversion/services/validation.service';
import {
  ValidationRunStatus,
  type ValidationRun,
} from '@/features/conversion/types/validation';
import type { LegacyScreen } from '../types/screen';
import { settleValidationRequests } from '../utils/validationRequestPool';

export interface ValidateBuildViewProps {
  projectId?: string;
  projectName?: string;
  programs?: LegacyScreen[];
  onProceedToReview: (screenId?: string, options?: { summary?: boolean }) => void;
  onRunAiValidation?: () => void | Promise<void>;
}

interface ProgramValidationEntry {
  screenId: string;
  name: string;
  conversionJob: ConversionJob | null;
  run: ValidationRun | null;
}

const ACTIVE_RUN_STATUSES = new Set<ValidationRunStatus>([
  ValidationRunStatus.QUEUED,
  ValidationRunStatus.PROCESSING,
]);

function selectLatestRun(runs: ValidationRun[]): ValidationRun | null {
  if (!Array.isArray(runs) || runs.length === 0) return null;
  return [...runs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0];
}

function formatTriggerError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'AI_ORGANIZATION_INACTIVE':
        return 'Ask a platform administrator to verify your workspace status before running AI validation.';
      case 'AI_ORGANIZATION_TRIAL':
        return 'Your workspace is on trial. If you have an active contract, ask an administrator to check its workspace link.';
      case 'AI_ORGANIZATION_SUSPENDED':
        return 'Your workspace is suspended. Contact a platform administrator to restore service.';
      case 'AI_DEMO_PROJECT_UNSUPPORTED':
        return 'External AI is unavailable for demo projects.';
      case 'AI_ORGANIZATION_CONSENT_REQUIRED':
        return 'Ask an organization owner or admin to approve AI validation in AI processing consent.';
      case 'AI_PLATFORM_ENTITLEMENT_REQUIRED':
      case 'VALIDATION_ORG_AI_DISABLED':
        return 'Ask a platform administrator to enable AI validation for your organization.';
      case 'AI_CONTRACT_ENTITLEMENT_REQUIRED':
        return 'This project needs an active contract that covers AI validation.';
      case 'CONTRACT_ACCESS_RESTRICTED':
        return 'Your contract currently restricts AI validation. Check its access status.';
      case 'CONVERSION_PROJECT_ASSIGNMENT_REQUIRED':
        return 'You need a project assignment to run AI validation.';
      case 'AI_PROJECT_ACCESS_DENIED':
        return 'AI validation is unavailable for this account or project.';
      case 'VALIDATION_AI_DISABLED':
        return 'AI validation is turned off in this environment.';
      case 'VALIDATION_AI_PROVIDER_UNAPPROVED':
      case 'AI_PROVIDER_PROFILE_UNAPPROVED':
        return 'AI provider approval is incomplete. Contact a platform administrator.';
    }
    if (err.status === 400) return 'Conversion is not eligible for AI validation.';
    if (err.status === 403) return 'You do not have permission to run AI validation.';
    if (err.status === 404) return 'Conversion or project could not be found.';
    if (err.status === 503) return 'AI validation service is currently unavailable.';
    return err.message || 'AI validation could not be started.';
  }
  if (err instanceof Error && err.message) return err.message;
  return 'AI validation could not be started. Please try again.';
}

export const ValidateBuildView: React.FC<ValidateBuildViewProps> = ({
  projectId,
  programs = [],
  onProceedToReview,
  onRunAiValidation,
}) => {
  const [isTriggeringAi, setIsTriggeringAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<{ projectId: string; issue: string | null } | null>(null);
  const [readinessAttempt, setReadinessAttempt] = useState(0);
  const [selectedScope, setSelectedScope] = useState<string>('ALL');
  const [hydrating, setHydrating] = useState(false);
  const submitting = useRef(false);
  const polling = useRef(false);
  const workspace = useRef(projectId);
  workspace.current = projectId;

  const useReadinessCheck = Boolean(projectId && !onRunAiValidation);
  const readinessPending = useReadinessCheck && readiness?.projectId !== projectId;
  const readinessIssue = useReadinessCheck && readiness?.projectId === projectId ? readiness?.issue : null;

  useEffect(() => {
    if (!projectId || onRunAiValidation) return;
    let cancelled = false;
    void validationService.checkAiValidationReadiness(projectId).then(
      () => {
        if (!cancelled) setReadiness({ projectId, issue: null });
      },
      (error: unknown) => {
        if (!cancelled) setReadiness({ projectId, issue: formatTriggerError(error) });
      },
    );
    return () => { cancelled = true; };
  }, [projectId, onRunAiValidation, readinessAttempt]);

  const [completedJobsByScreen, setCompletedJobsByScreen] = useState<
    Record<string, ConversionJob>
  >({});
  const [runsByJobId, setRunsByJobId] = useState<Record<string, ValidationRun>>({});
  const [checkedJobIds, setCheckedJobIds] = useState<Record<string, boolean>>({});

  // Load completed conversion jobs & latest validation runs for this project
  useEffect(() => {
    if (!projectId) return;
    if (typeof conversionService?.getProjectConversions !== 'function') return;

    let cancelled = false;
    setHydrating(true);
    setRunsByJobId({});
    setCheckedJobIds({});
    setCompletedJobsByScreen({});
    const load = async () => {
      try {
        const jobs = await conversionService.getProjectConversions(projectId);
        if (cancelled) return;
        const sortedJobs = [...(Array.isArray(jobs) ? jobs : [])].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

        const latestCompletedByScreen: Record<string, ConversionJob> = {};
        for (const job of sortedJobs) {
          if (job.status !== 'COMPLETED') continue;
          const key = job.screenId || job.id;
          if (!latestCompletedByScreen[key]) {
            latestCompletedByScreen[key] = job;
          }
        }
        setCompletedJobsByScreen(latestCompletedByScreen);

        const uniqueJobs = Object.values(latestCompletedByScreen);
        if (
          uniqueJobs.length > 0 &&
          typeof validationService?.listValidationRuns === 'function'
        ) {
          await settleValidationRequests(
            uniqueJobs,
            async (job) => {
              try {
                const runs = await validationService.listValidationRuns(projectId, job.id);
                if (cancelled) return { jobId: job.id, runs };
                const latest = selectLatestRun(runs);
                if (latest) {
                  setRunsByJobId((prev) => ({ ...prev, [job.id]: latest }));
                }
                return { jobId: job.id, runs };
              } finally {
                if (!cancelled) {
                  setCheckedJobIds((prev) => ({ ...prev, [job.id]: true }));
                }
              }
            },
            () => cancelled,
          );
        }
      } catch {
        // Keep UI resilient if conversion history fails to load
      } finally {
        if (!cancelled) setHydrating(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Poll any active (QUEUED / PROCESSING) validation runs until they finish
  const activeRuns = useMemo(
    () => Object.values(runsByJobId).filter((r) => ACTIVE_RUN_STATUSES.has(r.status)),
    [runsByJobId],
  );

  useEffect(() => {
    if (!projectId || activeRuns.length === 0) return;
    if (typeof validationService?.getValidationRun !== 'function') return;

    let cancelled = false;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (polling.current) return;
      polling.current = true;
      void settleValidationRequests(
        activeRuns, (run) => validationService.getValidationRun(projectId, run.id), () => cancelled,
      ).then((results) => {
        if (cancelled) return;
        setRunsByJobId((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const res of results) {
            if (res.status === 'fulfilled' && res.value) {
              const current = prev[res.value.conversionJobId];
              if (current?.id === res.value.id) {
                next[res.value.conversionJobId] = res.value;
                changed = true;
              }
            }
          }
          return changed ? next : prev;
        });
      }).finally(() => { polling.current = false; });
    }, 3000);

    return () => { cancelled = true; clearInterval(timer); };
  }, [projectId, activeRuns]);

  const programEntries: ProgramValidationEntry[] = useMemo(() => {
    if (programs.length > 0) {
      return programs.map((prog) => {
        const job = completedJobsByScreen[prog.id] ?? null;
        const run = job ? runsByJobId[job.id] ?? null : null;
        return {
          screenId: prog.id,
          name: prog.name,
          conversionJob: job,
          run,
        };
      });
    }

    return Object.entries(completedJobsByScreen).map(([key, job]) => ({
      screenId: job.screenId || key,
      name: `Program #${(job.screenId || job.id).slice(-6).toUpperCase()}`,
      conversionJob: job,
      run: runsByJobId[job.id] ?? null,
    }));
  }, [programs, completedJobsByScreen, runsByJobId]);

  const completedEntries = useMemo(
    () => programEntries.filter((entry) => Boolean(entry.conversionJob)),
    [programEntries],
  );

  const totalEntries = programEntries.length;
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const changePageSize = (nextSize: number) => {
    setPageSize(nextSize);
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(totalEntries / pageSize));
  const effectivePage = !hydrating ? Math.min(currentPage, totalPages) : currentPage;
  const startIndex = (effectivePage - 1) * pageSize;
  const paginatedEntries = programEntries.slice(startIndex, startIndex + pageSize);

  const isAiRunning = isTriggeringAi || activeRuns.length > 0;
  const isAiProcessing =
    isTriggeringAi || activeRuns.some((run) => run.status === ValidationRunStatus.PROCESSING);
  const processingCount = activeRuns.filter((run) => run.status === ValidationRunStatus.PROCESSING).length;
  const queuedOnlyCount = activeRuns.filter(
    (run) => run.status === ValidationRunStatus.QUEUED && run.waitReason !== 'AI_QUOTA',
  ).length;
  const quotaWaiting = activeRuns.filter((run) => run.waitReason === 'AI_QUOTA').length;

  const summaryStats = useMemo(() => {
    const runs = completedEntries
      .map((e) => e.run)
      .filter((r): r is ValidationRun => Boolean(r));
    const completed = runs.filter((r) => !r.stale && r.status === ValidationRunStatus.COMPLETED);
    const failed = runs.filter((r) => r.status === ValidationRunStatus.FAILED);
    const totalFindings = completed.reduce((sum, r) => sum + (r.findingCount ?? 0), 0);
    return {
      totalCompletedPrograms: completedEntries.length,
      startedCount: runs.length,
      completedCount: completed.length,
      failedCount: failed.length,
      staleCount: runs.filter((r) => r.stale).length,
      partialContextCount: runs.filter((r) => !r.stale && r.truncatedFileCount).length,
      fallbackCount: runs.filter((r) => !r.stale && r.status === ValidationRunStatus.COMPLETED &&
        r.executionOutcome && r.executionOutcome !== 'AI_COMPLETED').length,
      totalFindings,
    };
  }, [completedEntries]);

  const handleRunAiValidation = async (failedOnly = false) => {
    if (isAiRunning || submitting.current || readinessPending || readinessIssue || (hydrating && !onRunAiValidation)) return;
    setAiError(null);

    if (onRunAiValidation) {
      submitting.current = true;
      setIsTriggeringAi(true);
      try {
        await onRunAiValidation();
      } catch (err) {
        setAiError(formatTriggerError(err));
      } finally {
        submitting.current = false;
        setIsTriggeringAi(false);
      }
      return;
    }

    if (!projectId) {
      setAiError('Project context is unavailable to run AI Code Validator.');
      return;
    }

    const selected =
      selectedScope === 'ALL'
        ? completedEntries
        : completedEntries.filter((e) => e.screenId === selectedScope);
    const targets = failedOnly ? selected.filter((entry) => entry.run?.status === ValidationRunStatus.FAILED) : selected;

    if (targets.length === 0) {
      setAiError(failedOnly ? 'No failed validations in this selection.' : 'Convert a program before validating it.');
      return;
    }

    submitting.current = true;
    setIsTriggeringAi(true);
    try {
      const results = await settleValidationRequests(
        targets,
        (entry) => validationService.triggerAiValidation(projectId, entry.conversionJob!.id),
        () => workspace.current !== projectId,
      );
      if (workspace.current !== projectId) return;

      let firstError: unknown = null;
      let firstTriggeredScreenId: string | undefined;
      const triggeredRuns: Record<string, ValidationRun> = {};
      for (let i = 0; i < results.length; i += 1) {
        const res = results[i];
        if (res.status === 'fulfilled' && res.value) {
          triggeredRuns[res.value.conversionJobId] = res.value;
          if (!firstTriggeredScreenId) {
            firstTriggeredScreenId = targets[i]?.screenId;
          }
        } else if (res.status === 'rejected' && !firstError) {
          firstError = res.reason;
        }
      }

      if (Object.keys(triggeredRuns).length > 0) {
        setRunsByJobId((prev) => ({ ...prev, ...triggeredRuns }));
      }
      if (firstError) {
        const accepted = Object.keys(triggeredRuns).length;
        const reason = formatTriggerError(firstError);
        setAiError(accepted ? [accepted, 'of', targets.length, 'queued.', reason].join(' ') : reason);
      } else if (Object.keys(triggeredRuns).length > 0) {
        onProceedToReview(preferredReviewScreenId || firstTriggeredScreenId, { summary: true });
      }
    } finally {
      submitting.current = false;
      setIsTriggeringAi(false);
    }
  };

  const preferredReviewScreenId = useMemo(() => {
    const withFindings = completedEntries.find(
      (e) => e.run?.status === ValidationRunStatus.COMPLETED && (e.run.findingCount ?? 0) > 0,
    );
    if (withFindings) return withFindings.screenId;
    const withRun = completedEntries.find((e) => Boolean(e.run));
    if (withRun) return withRun.screenId;
    return completedEntries[0]?.screenId ?? programEntries[0]?.screenId;
  }, [completedEntries, programEntries]);

  const aiButtonLabel = isAiRunning
    ? 'Running AI Validator…'
    : summaryStats.completedCount > 0
    ? 'Re-run AI Code Validator'
    : 'Run AI Code Validator';

  return (
    <div className="space-y-6">
      {/* AI Code Validation Engine Card (Executes directly inside Stage 4) */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="p-2.5 bg-[#F0F4F8] text-[#244A70] border border-[#DCE3EC] rounded-xl shadow-xs mt-0.5 shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#17263A]">
                  AI Code Validator &amp; Semantic Parity Inspector
                </h3>
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#F0F4F8] text-[#244A70] border border-[#DCE3EC]">
                  Dual-Layer Rule + LLM
                </span>
                {hydrating && !isAiRunning && summaryStats.startedCount === 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    <LoaderCircle className="w-3 h-3 animate-spin" />
                    Checking status…
                  </span>
                ) : isAiRunning ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-[#244A70] border border-blue-200">
                    <LoaderCircle className="w-3 h-3 animate-spin" />
                    {quotaWaiting > 0
                      ? `${summaryStats.completedCount}/${completedEntries.length} validated · ${quotaWaiting} waiting for AI quota`
                      : isAiProcessing ? 'Analyzing with AI…' : 'Queued for AI validation'}
                  </span>
                ) : summaryStats.completedCount > 0 &&
                  summaryStats.completedCount < completedEntries.length ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    <AlertCircle className="w-3 h-3" />
                    {summaryStats.completedCount}/{completedEntries.length} validated
                    {summaryStats.failedCount > 0 && ` · ${summaryStats.failedCount} failed`}
                  </span>
                ) : summaryStats.completedCount > 0 ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${
                      summaryStats.totalFindings > 0
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {summaryStats.totalFindings > 0
                      ? `Validation Issues Found · ${summaryStats.totalFindings}`
                      : 'Validation Completed · No findings'}
                  </span>
                ) : summaryStats.fallbackCount > 0 || summaryStats.staleCount > 0 || summaryStats.partialContextCount > 0 ? (
                  <span className="text-xs font-semibold text-amber-800">
                    {summaryStats.fallbackCount > 0 ? 'Rule-based validation only' :
                      summaryStats.staleCount > 0 ? 'Validation result outdated' : 'Partial AI context'}
                  </span>
                ) : summaryStats.failedCount > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    <AlertCircle className="w-3 h-3" />
                    Validation Failed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    Not started
                  </span>
                )}
              </div>
              <p className="text-xs text-[#475569] mt-1 max-w-2xl">
                Checks COMP-3/BigDecimal parity and generated Spring Batch state transitions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {completedEntries.length > 1 && (
              <NativeSelect
                aria-label="Select program scope for AI validation"
                value={selectedScope}
                disabled={isAiRunning}
                onChange={(e) => setSelectedScope(e.target.value)}
                className="h-9 px-3 text-xs bg-[#F8FAFC] border border-[#DCE3EC] rounded-lg text-[#17263A] outline-none focus:border-focus"
              >
                <option value="ALL">All Completed Programs ({completedEntries.length})</option>
                {completedEntries.map((entry) => (
                  <option key={entry.screenId} value={entry.screenId}>
                    {entry.name}
                  </option>
                ))}
              </NativeSelect>
            )}

            <Button
              type="button"
              onClick={() => void handleRunAiValidation()}
              disabled={isAiRunning || hydrating || readinessPending || Boolean(readinessIssue)}
              className="bg-primary hover:bg-primary-hover text-white space-x-2 text-xs font-bold shadow-xs cursor-pointer border-0 py-2.5 px-4 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {(isAiRunning || hydrating) && <LoaderCircle className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {hydrating && !isAiRunning
                  ? 'Checking status…'
                  : isAiRunning
                  ? `Running (${summaryStats.completedCount}/${completedEntries.length || 0})…`
                  : aiButtonLabel}
              </span>
            </Button>
            {!onRunAiValidation && summaryStats.failedCount > 0 && (
              <Button type="button" variant="outline" onClick={() => void handleRunAiValidation(true)}
                disabled={isAiRunning || hydrating || readinessPending || Boolean(readinessIssue)}>Retry failed</Button>
            )}
          </div>
        </div>

        {isAiRunning && completedEntries.length > 0 && (
          <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#17263A]">
                <LoaderCircle className="w-4 h-4 animate-spin text-primary shrink-0" />
                <span>
                  AI Validation in Progress: {summaryStats.completedCount} of {completedEntries.length} completed (
                  {Math.round((summaryStats.completedCount / completedEntries.length) * 100)}%)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#475569]">
                {processingCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#244A70] border border-blue-200">
                    {processingCount} analyzing
                  </span>
                )}
                {queuedOnlyCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                    {queuedOnlyCount} queued
                  </span>
                )}
                {quotaWaiting > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    {quotaWaiting} waiting for AI quota
                  </span>
                )}
                {summaryStats.failedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    {summaryStats.failedCount} failed
                  </span>
                )}
              </div>
            </div>
            <div className="h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{
                  width: `${Math.max(
                    4,
                    Math.round((summaryStats.completedCount / completedEntries.length) * 100),
                  )}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-[#475569]">
              Validation runs in the background every few seconds. You can monitor progress here or click Proceed to Review Results at any time.
            </p>
          </div>
        )}

        {(readinessIssue || aiError) && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 font-medium"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{readinessIssue || aiError}</span>
            {readinessIssue && (
              <button type="button" className="underline" onClick={() => {
                setReadiness(null);
                setAiError(null);
                setReadinessAttempt((attempt) => attempt + 1);
              }}>
                Check again
              </button>
            )}
          </div>
        )}

        {projectId && programEntries.length > 0 && (
          <div className="border-t border-[#E5EAF0] pt-3">
            <div className="px-4 py-2 bg-[#F8FAFC] border-b border-[#E5EAF0] flex items-center justify-between text-xs text-[#42526E]">
              <span className="font-bold text-[#091E42]">
                Program Validation Coverage ({summaryStats.completedCount}/{completedEntries.length} completed programs validated)
              </span>
              {summaryStats.completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onProceedToReview(preferredReviewScreenId)}
                  className="font-semibold text-link hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Inspect Findings in Review Results</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-white text-[#475569] text-[11px] font-bold uppercase tracking-wider border-b border-[#E5EAF0]">
                  <tr>
                    <th className="py-2 px-4">Program</th>
                    <th className="py-2 px-3">Conversion</th>
                    <th className="py-2 px-3">AI Validator Status</th>
                    <th className="py-2 px-3">Findings</th>
                    <th className="py-2 px-4 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAF0]">
                  {paginatedEntries.map((entry) => {
                    const run = entry.run;
                    const isActive = run && ACTIVE_RUN_STATUSES.has(run.status);

                    return (
                      <tr key={entry.screenId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#091E42]">
                          {entry.name}
                        </td>
                        <td className="py-2.5 px-3">
                          {entry.conversionJob ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Conversion Completed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                              Pending Stage 3
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {!run ? (
                            hydrating && entry.conversionJob && !checkedJobIds[entry.conversionJob.id] ? (
                              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                                <LoaderCircle className="w-3 h-3 animate-spin" />
                                Checking…
                              </span>
                            ) : (
                              <span className="text-xs text-slate-600">Not started</span>
                            )
                          ) : run.stale ? (
                            <span className="text-xs text-amber-800">Outdated result</span>
                          ) : isActive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-link border border-blue-200">
                              {run.status === ValidationRunStatus.QUEUED ? (
                                <Clock3 className="w-3 h-3" />
                              ) : (
                                <LoaderCircle className="w-3 h-3 animate-spin" />
                              )}
                              {run.waitReason === 'AI_QUOTA' ? 'Waiting for quota' :
                                run.status === ValidationRunStatus.QUEUED ? 'Queued' : 'Processing'}
                            </span>
                          ) : run.status === ValidationRunStatus.COMPLETED && run.executionOutcome &&
                            run.executionOutcome !== 'AI_COMPLETED' ? (
                            <span
                              className="text-xs text-amber-800"
                              title={run.executionOutcome === 'HEURISTIC_FALLBACK' ? 'AI fell back to deterministic rules' : 'Deterministic rule engine only'}
                            >
                              {run.executionOutcome === 'HEURISTIC_FALLBACK' ? 'Rules only (AI fallback)' : 'Rules only'}
                            </span>
                          ) : run.status === ValidationRunStatus.COMPLETED && run.truncatedFileCount ? (
                            <span className="text-xs text-amber-800">Partial context</span>
                          ) : run.status === ValidationRunStatus.COMPLETED ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              {(run.findingCount ?? 0) > 0 ? 'Validation Issues Found' : 'Validation Completed'}
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200"
                              title={run.failureMessage}
                            >
                              <AlertCircle className="w-3 h-3" />
                              Failed
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {run?.status === ValidationRunStatus.COMPLETED && !run.stale ? (
                            <span
                              className={`font-semibold text-[11px] ${
                                (run.findingCount ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {run.findingCount ?? 0} issue{(run.findingCount ?? 0) === 1 ? '' : 's'}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onProceedToReview(entry.screenId)}
                            className="text-[11px] font-semibold text-link hover:underline cursor-pointer"
                          >
                            Open Review →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 pt-3 pb-1 border-t border-[#E5EAF0] flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-slate-600 font-medium">
              <div className="flex items-center space-x-3">
                <span>
                  Showing {totalEntries === 0 ? 0 : startIndex + 1}–{Math.min(startIndex + pageSize, totalEntries)} of {totalEntries} programs
                </span>
                <div className="flex items-center space-x-1.5">
                  <span className="text-xs text-slate-600 font-medium">Per page:</span>
                  <NativeSelect
                    aria-label="Programs per page"
                    value={pageSize}
                    onChange={(e) => changePageSize(Number(e.target.value))}
                    className="bg-white border border-[#D9E2EC] rounded-md px-2 py-1 text-xs font-semibold text-[#091E42]"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </NativeSelect>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={effectivePage <= 1}
                  className="text-xs px-2.5 py-1"
                >
                  Previous
                </Button>
                <span className="px-2 text-xs font-bold text-[#091E42]">
                  Page {effectivePage} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={effectivePage >= totalPages}
                  className="text-xs px-2.5 py-1"
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2">
        <Button
          type="button"
          onClick={() => onProceedToReview(preferredReviewScreenId)}
          className="bg-primary hover:bg-primary-hover text-white space-x-2 text-xs font-bold px-5 py-2.5 shadow-xs cursor-pointer"
        >
          <span>Proceed to Review Results</span>
          <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
};
