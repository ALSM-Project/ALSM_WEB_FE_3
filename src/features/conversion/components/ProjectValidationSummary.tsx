import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  LoaderCircle,
  Search,
  XCircle,
} from 'lucide-react';
import { conversionService } from '../services/conversion.service';
import { validationService } from '../services/validation.service';
import { selectLatestValidationRun } from '../pages/reviewFindingsState';
import { ValidationRunStatus, type ValidationRun } from '../types/validation';
import type { LegacyScreen } from '@/features/screens/types/screen';
type ConversionJob = Awaited<ReturnType<typeof conversionService.getProjectConversions>>[number];

interface ProjectValidationSummaryProps {
  projectId: string;
  isCobol: boolean;
  onSelectProgram: (screenId: string) => void;
}

type SummaryFilter = 'ALL' | 'ISSUES' | 'PASSED' | 'FAILED' | 'IN_PROGRESS';

const CONCURRENCY = 4;

export const ProjectValidationSummary: React.FC<ProjectValidationSummaryProps> = ({
  projectId,
  isCobol,
  onSelectProgram,
}) => {
  const [screens, setScreens] = useState<LegacyScreen[]>([]);
  const [latestJobByScreen, setLatestJobByScreen] = useState<Record<string, ConversionJob>>({});
  const [runsByJobId, setRunsByJobId] = useState<Record<string, ValidationRun | null>>({});
  const [loading, setLoading] = useState(true);
  const [hydratingRuns, setHydratingRuns] = useState(false);
  const [filter, setFilter] = useState<SummaryFilter>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      conversionService.getScreens(projectId),
      typeof conversionService.getProjectConversions === 'function'
        ? conversionService.getProjectConversions(projectId)
        : Promise.resolve([] as ConversionJob[]),
    ])
      .then(([screenList, jobs]) => {
        if (cancelled) return;
        setScreens(screenList);
        const sorted = [...(Array.isArray(jobs) ? jobs : [])].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
        const map: Record<string, ConversionJob> = {};
        for (const job of sorted) {
          const key = job.screenId || job.id;
          if (!map[key] || (map[key].status !== 'COMPLETED' && job.status === 'COMPLETED')) {
            map[key] = job;
          }
        }
        setLatestJobByScreen(map);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const completedJobIds = useMemo(() => {
    const ids = new Set<string>();
    for (const job of Object.values(latestJobByScreen)) {
      if (job.status === 'COMPLETED') {
        ids.add(job.id);
      }
    }
    return Array.from(ids);
  }, [latestJobByScreen]);

  const hydrateRuns = async (jobIds: string[], cancelledRef: { current: boolean }) => {
    if (jobIds.length === 0) return;
    setHydratingRuns(true);
    try {
      for (let i = 0; i < jobIds.length; i += CONCURRENCY) {
        if (cancelledRef.current) return;
        const batch = jobIds.slice(i, i + CONCURRENCY);
        const results = await Promise.allSettled(
          batch.map((jobId) => validationService.listValidationRuns(projectId, jobId)),
        );
        if (cancelledRef.current) return;
        const patch: Record<string, ValidationRun | null> = {};
        results.forEach((res, idx) => {
          const jobId = batch[idx];
          if (res.status === 'fulfilled') {
            patch[jobId] = selectLatestValidationRun(res.value) ?? null;
          } else {
            patch[jobId] = null;
          }
        });
        setRunsByJobId((prev) => ({ ...prev, ...patch }));
      }
    } finally {
      if (!cancelledRef.current) setHydratingRuns(false);
    }
  };

  useEffect(() => {
    if (!projectId || completedJobIds.length === 0) return;
    const cancelledRef = { current: false };
    void hydrateRuns(completedJobIds, cancelledRef);
    return () => {
      cancelledRef.current = true;
    };
  }, [projectId, completedJobIds]);

  const hasActiveRuns = useMemo(() => {
    return Object.values(runsByJobId).some(
      (r) =>
        r &&
        (r.status === ValidationRunStatus.QUEUED || r.status === ValidationRunStatus.PROCESSING),
    );
  }, [runsByJobId]);

  useEffect(() => {
    if (!hasActiveRuns || !projectId) return;
    const activeJobIds = completedJobIds.filter((id) => {
      const r = runsByJobId[id];
      return (
        r &&
        (r.status === ValidationRunStatus.QUEUED || r.status === ValidationRunStatus.PROCESSING)
      );
    });
    if (activeJobIds.length === 0) return;

    const cancelledRef = { current: false };
    const timer = window.setInterval(() => {
      void hydrateRuns(activeJobIds, cancelledRef);
    }, 3000);
    return () => {
      cancelledRef.current = true;
      window.clearInterval(timer);
    };
  }, [hasActiveRuns, projectId, completedJobIds, runsByJobId]);

  const rows = useMemo(() => {
    return screens.map((s) => {
      const job = latestJobByScreen[s.id];
      const conversionStatus = job?.status ?? s.status ?? 'UPLOADED';
      const run = job?.id ? runsByJobId[job.id] ?? null : null;
      const conversionFailed = conversionStatus === 'FAILED' || conversionStatus === 'DEAD';
      const isRunning =
        run?.status === ValidationRunStatus.QUEUED || run?.status === ValidationRunStatus.PROCESSING;
      const isValidationFailed = run?.status === ValidationRunStatus.FAILED;
      const isCompleted = run?.status === ValidationRunStatus.COMPLETED;
      const findingCount = run?.findingCount ?? 0;
      const hasIssues = isCompleted && findingCount > 0;
      const isPassed = isCompleted && findingCount === 0;

      return {
        screen: s,
        conversionStatus,
        run,
        conversionFailed,
        isRunning,
        isValidationFailed,
        isCompleted,
        findingCount,
        hasIssues,
        isPassed,
      };
    });
  }, [screens, latestJobByScreen, runsByJobId]);

  const stats = useMemo(() => {
    let passed = 0;
    let withIssues = 0;
    let totalFindings = 0;
    let failed = 0;
    let inProgress = 0;
    for (const r of rows) {
      if (r.isPassed) passed += 1;
      else if (r.hasIssues) {
        withIssues += 1;
        totalFindings += r.findingCount;
      } else if (r.isValidationFailed || r.conversionFailed) failed += 1;
      else if (r.isRunning) inProgress += 1;
    }
    return {
      total: rows.length,
      passed,
      withIssues,
      totalFindings,
      failed,
      inProgress,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.screen.name.toLowerCase().includes(q)) return false;
      if (filter === 'ISSUES') return r.hasIssues;
      if (filter === 'PASSED') return r.isPassed;
      if (filter === 'FAILED') return r.isValidationFailed || r.conversionFailed;
      if (filter === 'IN_PROGRESS') return r.isRunning;
      return true;
    });
  }, [rows, filter, search]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage]);

  const entityPlural = isCobol ? 'Programs' : 'Screens';

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Total {entityPlural}
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{stats.total}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {hydratingRuns ? 'Syncing AI status…' : 'In project workspace'}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Passed (0 Issues)
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-800">{stats.passed}</p>
          <p className="mt-0.5 text-xs text-emerald-700">Clean AI validation</p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
            Files With Findings
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-900">{stats.withIssues}</p>
          <p className="mt-0.5 text-xs text-amber-800">
            {stats.totalFindings} total finding{stats.totalFindings === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            In Progress / Failed
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">
            {stats.inProgress + stats.failed}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {stats.inProgress} running · {stats.failed} failed
          </p>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${entityPlural.toLowerCase()}…`}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-focus"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `All (${stats.total})` },
                { id: 'ISSUES', label: `Issues Found (${stats.withIssues})` },
                { id: 'PASSED', label: `Passed (${stats.passed})` },
                { id: 'FAILED', label: `Failed (${stats.failed})` },
                { id: 'IN_PROGRESS', label: `Running (${stats.inProgress})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-primary text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <LoaderCircle className="w-4 h-4 animate-spin" />
            <span>Loading {entityPlural.toLowerCase()} validation summary…</span>
          </div>
        ) : pagedRows.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No {entityPlural.toLowerCase()} match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">{isCobol ? 'Program' : 'Screen'}</th>
                  <th className="py-2.5 px-4">Conversion</th>
                  <th className="py-2.5 px-4">AI Validation</th>
                  <th className="py-2.5 px-4">Findings</th>
                  <th className="py-2.5 px-4 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.map((row) => (
                  <tr
                    key={row.screen.id}
                    onClick={() => onSelectProgram(row.screen.id)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      {row.screen.name}
                    </td>
                    <td className="py-3 px-4">
                      {row.conversionFailed ? (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <XCircle className="w-3.5 h-3.5" /> Failed
                        </span>
                      ) : row.conversionStatus === 'COMPLETED' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <Clock className="w-3.5 h-3.5" /> {row.conversionStatus}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {row.isRunning ? (
                        <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                          <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
                          {row.run?.status === ValidationRunStatus.QUEUED ? 'Queued' : 'Analyzing…'}
                        </span>
                      ) : row.isValidationFailed ? (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <XCircle className="w-3.5 h-3.5" /> Validation Failed
                        </span>
                      ) : row.hasIssues ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                          <AlertCircle className="w-3.5 h-3.5" /> Issues Found
                        </span>
                      ) : row.isPassed ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Passed
                        </span>
                      ) : (
                        <span className="text-slate-400">Not run</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      {row.isCompleted ? (
                        <span className={row.findingCount > 0 ? 'text-amber-800' : 'text-emerald-700'}>
                          {row.findingCount} {row.findingCount === 1 ? 'issue' : 'issues'}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectProgram(row.screen.id);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-link hover:underline cursor-pointer"
                      >
                        <span>Open Review</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {filteredRows.length > pageSize && (
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-slate-50/50">
            <span>
              Page <strong>{safePage}</strong> of <strong>{totalPages}</strong> ({filteredRows.length}{' '}
              items)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
