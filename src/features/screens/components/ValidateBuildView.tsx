import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  ShieldCheck,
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

export interface ValidateBuildViewProps {
  projectId?: string;
  projectName?: string;
  programs?: LegacyScreen[];
  onProceedToReview: (screenId?: string) => void;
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
  const [selectedScope, setSelectedScope] = useState<string>('ALL');

  const [completedJobsByScreen, setCompletedJobsByScreen] = useState<
    Record<string, ConversionJob>
  >({});
  const [runsByJobId, setRunsByJobId] = useState<Record<string, ValidationRun>>({});

  // Load completed conversion jobs & latest validation runs for this project
  useEffect(() => {
    if (!projectId) return;
    if (typeof conversionService?.getProjectConversions !== 'function') return;

    let cancelled = false;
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
          const results = await Promise.allSettled(
            uniqueJobs.map(async (job) => ({
              jobId: job.id,
              runs: await validationService.listValidationRuns(projectId, job.id),
            })),
          );
          if (cancelled) return;
          const nextRuns: Record<string, ValidationRun> = {};
          for (const res of results) {
            if (res.status === 'fulfilled') {
              const latest = selectLatestRun(res.value.runs);
              if (latest) {
                nextRuns[res.value.jobId] = latest;
              }
            }
          }
          setRunsByJobId(nextRuns);
        }
      } catch {
        // Keep UI resilient if conversion history fails to load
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

    const timer = setInterval(() => {
      void Promise.allSettled(
        activeRuns.map((run) => validationService.getValidationRun(projectId, run.id)),
      ).then((results) => {
        setRunsByJobId((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const res of results) {
            if (res.status === 'fulfilled' && res.value) {
              next[res.value.conversionJobId] = res.value;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      });
    }, 3000);

    return () => clearInterval(timer);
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

  const isAiRunning = isTriggeringAi || activeRuns.length > 0;

  const summaryStats = useMemo(() => {
    const runs = completedEntries
      .map((e) => e.run)
      .filter((r): r is ValidationRun => Boolean(r));
    const completed = runs.filter((r) => r.status === ValidationRunStatus.COMPLETED);
    const failed = runs.filter((r) => r.status === ValidationRunStatus.FAILED);
    const totalFindings = completed.reduce((sum, r) => sum + (r.findingCount ?? 0), 0);
    return {
      totalCompletedPrograms: completedEntries.length,
      startedCount: runs.length,
      completedCount: completed.length,
      failedCount: failed.length,
      totalFindings,
    };
  }, [completedEntries]);

  const handleRunAiValidation = async () => {
    if (isAiRunning) return;
    setAiError(null);

    if (onRunAiValidation) {
      setIsTriggeringAi(true);
      try {
        await onRunAiValidation();
      } catch (err) {
        setAiError(formatTriggerError(err));
      } finally {
        setIsTriggeringAi(false);
      }
      return;
    }

    if (!projectId) {
      setAiError('Project context is unavailable to run AI Code Validator.');
      return;
    }

    const targets =
      selectedScope === 'ALL'
        ? completedEntries
        : completedEntries.filter((e) => e.screenId === selectedScope);

    if (targets.length === 0) {
      setAiError(
        'No completed conversions found yet. Complete Stage 3 (Convert to Java) before running AI Code Validator.',
      );
      return;
    }

    setIsTriggeringAi(true);
    try {
      const results = await Promise.allSettled(
        targets.map((entry) =>
          validationService.triggerAiValidation(projectId, entry.conversionJob!.id),
        ),
      );

      let firstError: unknown = null;
      const triggeredRuns: Record<string, ValidationRun> = {};
      for (const res of results) {
        if (res.status === 'fulfilled' && res.value) {
          triggeredRuns[res.value.conversionJobId] = res.value;
        } else if (res.status === 'rejected' && !firstError) {
          firstError = res.reason;
        }
      }

      if (Object.keys(triggeredRuns).length > 0) {
        setRunsByJobId((prev) => ({ ...prev, ...triggeredRuns }));
      }
      if (firstError) {
        setAiError(formatTriggerError(firstError));
      }
    } finally {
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
      {/* Header Card */}
      <div className="bg-white border border-[#D9E2EC] rounded-2xl p-6 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2.5">
              <span className="p-2 bg-[#F0F4F8] text-[#244A70] rounded-xl border border-[#DCE3EC]">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-bold text-[#091E42] tracking-tight">
                Stage 4 — Validate Conversion
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#42526E] mt-1.5 max-w-2xl">
              Run AI validation on completed conversions and review the findings before export.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={handleRunAiValidation}
              disabled={isAiRunning}
              className="bg-[#244A70] hover:bg-[#1B3856] text-white space-x-2 text-xs font-bold shadow-xs cursor-pointer border-0 py-2.5 px-4 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isAiRunning && <LoaderCircle className="w-3.5 h-3.5 animate-spin" />}
              <span>{aiButtonLabel}</span>
            </Button>
            <Button
              type="button"
              onClick={() => onProceedToReview(preferredReviewScreenId)}
              className="bg-[#244A70] hover:bg-[#1B3856] text-white space-x-1.5 text-xs font-bold shadow-xs cursor-pointer py-2.5 px-4"
            >
              <span>Proceed to Review Results</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      <section aria-label="Build status" className="bg-white border border-[#D9E2EC] rounded-2xl p-4 shadow-2xs">
        <h3 className="text-sm font-bold text-[#17263A]">Build Not Executed</h3>
        <p className="mt-1 text-xs text-[#42526E]">
          This stage runs AI validation. Build the exported project to verify compilation and packaging.
        </p>
      </section>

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
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F0F4F8] text-[#244A70] border border-[#DCE3EC]">
                  Dual-Layer Rule + LLM
                </span>
                {isAiRunning ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#244A70] border border-blue-200">
                    <LoaderCircle className="w-3 h-3 animate-spin" />
                    Analyzing with AI…
                  </span>
                ) : summaryStats.completedCount > 0 ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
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
                ) : summaryStats.failedCount > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    <AlertCircle className="w-3 h-3" />
                    Validation Failed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    Not started
                  </span>
                )}
              </div>
              <p className="text-xs text-[#8491A3] mt-1 max-w-2xl">
                Validates semantic equivalence between COBOL data divisions (COMP-3 BigDecimal parity) and generated Spring Batch state machines right here in Stage 4, before you review findings in Stage 5.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {completedEntries.length > 1 && (
              <select
                aria-label="Select program scope for AI validation"
                value={selectedScope}
                disabled={isAiRunning}
                onChange={(e) => setSelectedScope(e.target.value)}
                className="h-9 px-3 text-xs bg-[#F8FAFC] border border-[#DCE3EC] rounded-lg text-[#17263A] outline-none focus:border-[#244A70]"
              >
                <option value="ALL">All Completed Programs ({completedEntries.length})</option>
                {completedEntries.map((entry) => (
                  <option key={entry.screenId} value={entry.screenId}>
                    {entry.name}
                  </option>
                ))}
              </select>
            )}

            <Button
              type="button"
              onClick={handleRunAiValidation}
              disabled={isAiRunning}
              className="bg-[#244A70] hover:bg-[#1B3856] text-white space-x-2 text-xs font-bold shadow-xs cursor-pointer border-0 py-2.5 px-4 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isAiRunning && <LoaderCircle className="w-3.5 h-3.5 animate-spin" />}
              <span>{isAiRunning ? 'Analyzing with AI…' : aiButtonLabel}</span>
            </Button>
          </div>
        </div>

        {aiError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 font-medium"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        {projectId && programEntries.length > 0 && (
          <div className="border border-[#E5EAF0] rounded-xl overflow-hidden">
            <div className="px-4 py-2 bg-[#F8FAFC] border-b border-[#E5EAF0] flex items-center justify-between text-[11px] text-[#42526E]">
              <span className="font-bold text-[#091E42]">
                Program Validation Coverage ({summaryStats.completedCount}/{completedEntries.length} completed programs validated)
              </span>
              {summaryStats.completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onProceedToReview(preferredReviewScreenId)}
                  className="font-semibold text-[#244A70] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Inspect Findings in Review Results</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-white text-[#8491A3] text-[10px] font-bold uppercase tracking-wider border-b border-[#E5EAF0]">
                  <tr>
                    <th className="py-2 px-4">Program</th>
                    <th className="py-2 px-3">Conversion</th>
                    <th className="py-2 px-3">AI Validator Status</th>
                    <th className="py-2 px-3">Findings</th>
                    <th className="py-2 px-4 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAF0]">
                  {programEntries.slice(0, 10).map((entry) => {
                    const run = entry.run;
                    const isActive = run && ACTIVE_RUN_STATUSES.has(run.status);

                    return (
                      <tr key={entry.screenId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#091E42]">
                          {entry.name}
                        </td>
                        <td className="py-2.5 px-3">
                          {entry.conversionJob ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Conversion Completed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                              Pending Stage 3
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {!run ? (
                            <span className="text-[11px] text-slate-500">Not started</span>
                          ) : isActive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#244A70] border border-blue-200">
                              {run.status === ValidationRunStatus.QUEUED ? (
                                <Clock3 className="w-3 h-3" />
                              ) : (
                                <LoaderCircle className="w-3 h-3 animate-spin" />
                              )}
                              {run.status === ValidationRunStatus.QUEUED ? 'Queued' : 'Processing'}
                            </span>
                          ) : run.status === ValidationRunStatus.COMPLETED ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              {(run.findingCount ?? 0) > 0 ? 'Validation Issues Found' : 'Validation Completed'}
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200"
                              title={run.failureMessage}
                            >
                              <AlertCircle className="w-3 h-3" />
                              Failed
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {run?.status === ValidationRunStatus.COMPLETED ? (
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
                            className="text-[11px] font-semibold text-[#244A70] hover:underline cursor-pointer"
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
            {programEntries.length > 10 && (
              <div className="px-4 py-2 bg-[#F8FAFC] border-t border-[#E5EAF0] text-[11px] text-[#6B778C]">
                Showing first 10 of {programEntries.length} programs. All completed programs are validated when &ldquo;All Completed Programs&rdquo; is selected.
              </div>
            )}
          </div>
        )}
      </div>

    </div>
  );
};
