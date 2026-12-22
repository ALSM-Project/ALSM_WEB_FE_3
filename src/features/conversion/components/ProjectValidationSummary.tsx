import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  LoaderCircle,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import { Pagination } from '@/shared/ui/Pagination';
import {
  useBulkTriggerAiValidation,
  useProjectValidationSummary,
  useRunProjectStaticValidation,
} from '../queries/useValidation';
import type { ProjectValidationProgramRow } from '../services/validation.service';

interface ProjectValidationSummaryProps {
  projectId: string;
  isCobol: boolean;
  onSelectProgram: (screenId: string) => void;
}

type SummaryFilter = 'ALL' | 'ISSUES' | 'PASSED' | 'FAILED' | 'IN_PROGRESS' | 'NOT_VALIDATED';

export const ProjectValidationSummary: React.FC<ProjectValidationSummaryProps> = ({
  projectId,
  isCobol,
  onSelectProgram,
}) => {
  const summaryQuery = useProjectValidationSummary(projectId);
  const bulkTrigger = useBulkTriggerAiValidation(projectId);
  const staticCheck = useRunProjectStaticValidation(projectId);
  const [filter, setFilter] = useState<SummaryFilter>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedJobIds, setSelectedJobIds] = useState<Record<string, boolean>>({});
  const pageSize = 10;

  const summary = summaryQuery.data;
  const rows: ProjectValidationProgramRow[] = summary?.programs ?? [];
  const activeCount = (summary?.processing ?? 0) + (summary?.queued ?? 0) + (summary?.waitingForRateLimit ?? 0);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.screenName.toLowerCase().includes(q)) return false;
      if (filter === 'ISSUES') return r.statusCategory === 'ISSUES_FOUND' || r.statusCategory === 'REQUIRES_REVIEW' || r.statusCategory === 'STATIC_ISSUES';
      if (filter === 'PASSED') return r.statusCategory === 'PASSED' || r.statusCategory === 'STATIC_PASSED';
      if (filter === 'FAILED') return r.statusCategory === 'FAILED' || r.conversionStatus === 'FAILED' || r.conversionStatus === 'DEAD';
      if (filter === 'IN_PROGRESS') {
        return (
          r.statusCategory === 'PROCESSING' ||
          r.statusCategory === 'QUEUED' ||
          r.statusCategory === 'WAITING_FOR_RATE_LIMIT'
        );
      }
      if (filter === 'NOT_VALIDATED') return r.statusCategory === 'NOT_VALIDATED' || r.statusCategory === 'STALE';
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

  const selectedIdsList = useMemo(
    () => Object.entries(selectedJobIds).filter(([, checked]) => checked).map(([id]) => id),
    [selectedJobIds],
  );

  const entityPlural = isCobol ? 'Programs' : 'Screens';

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Total {entityPlural}
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{summary?.totalPrograms ?? 0}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summaryQuery.isFetching && activeCount > 0
              ? `Syncing (${summary?.completedCount ?? 0}/${summary?.totalPrograms ?? 0} completed)…`
              : `${summary?.completedCount ?? 0} of ${summary?.totalPrograms ?? 0} validated`}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Passed (0 Issues)
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-800">{summary?.passed ?? 0}</p>
          <p className="mt-0.5 text-xs text-emerald-700">
            {summary?.fullyValidated ? 'Fully validated' : 'Full-coverage clean validation'}
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
            Files With Findings
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-900">{summary?.programsWithFindings ?? 0}</p>
          <p className="mt-0.5 text-xs text-amber-800">
            {summary?.totalFindings ?? 0} total finding{summary?.totalFindings === 1 ? '' : 's'}
            {(summary?.requiresReview ?? 0) > 0 ? ` · ${summary?.requiresReview} partial coverage` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Queue / Failed
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">
            {activeCount + (summary?.failed ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summary?.processing ?? 0} analyzing · {summary?.queued ?? 0} queued
            {(summary?.waitingForRateLimit ?? 0) > 0 ? ` · ${summary?.waitingForRateLimit} rate-limit` : ''}
            {` · ${summary?.failed ?? 0} failed`}
          </p>
        </div>
      </div>

      {/* Bulk Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="text-xs text-slate-600">
          {summary && !summary.fullyValidated ? (
            <span>
              {(summary.notValidated ?? 0) > 0 && `${summary.notValidated} not validated · `}
              {(summary.staleCount ?? 0) > 0 && `${summary.staleCount} stale · `}
              {(summary.waitingForRateLimit ?? 0) > 0 && 'Quota window active (20 req/min/org)'}
            </span>
          ) : (
            <span className="text-emerald-700 font-medium">All eligible programs validated.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={staticCheck.isPending || (summary?.eligibleForValidation ?? 0) === 0}
            onClick={() => staticCheck.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            {staticCheck.isPending ? (
              <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>Run Fast Static Check</span>
          </button>
          {(summary?.failed ?? 0) > 0 && (
            <button
              type="button"
              disabled={bulkTrigger.isPending}
              onClick={() => bulkTrigger.mutate({ mode: 'FAILED_ONLY' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Failed ({summary?.failed})</span>
            </button>
          )}
          {selectedIdsList.length > 0 && (
            <button
              type="button"
              disabled={bulkTrigger.isPending}
              onClick={() => {
                bulkTrigger.mutate({ mode: 'SELECTED', conversionJobIds: selectedIdsList });
                setSelectedJobIds({});
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Re-run Selected ({selectedIdsList.length})</span>
            </button>
          )}
          <button
            type="button"
            disabled={bulkTrigger.isPending || (summary?.eligibleForValidation ?? 0) === 0}
            onClick={() => bulkTrigger.mutate({ mode: 'ALL_ELIGIBLE' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#21476D] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Re-run All</span>
          </button>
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
                { id: 'ALL', label: `All (${summary?.totalPrograms ?? 0})` },
                { id: 'ISSUES', label: `Issues / Review (${(summary?.programsWithFindings ?? 0) + (summary?.requiresReview ?? 0)})` },
                { id: 'PASSED', label: `Passed (${summary?.passed ?? 0})` },
                { id: 'FAILED', label: `Failed (${summary?.failed ?? 0})` },
                { id: 'IN_PROGRESS', label: `Queue / Active (${activeCount})` },
                { id: 'NOT_VALIDATED', label: `Unvalidated (${(summary?.notValidated ?? 0) + (summary?.staleCount ?? 0)})` },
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

        {summaryQuery.isLoading ? (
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
                  <th className="py-2.5 px-3 w-8"></th>
                  <th className="py-2.5 px-4">{isCobol ? 'Program' : 'Screen'}</th>
                  <th className="py-2.5 px-4">Conversion</th>
                  <th className="py-2.5 px-4">AI Validation</th>
                  <th className="py-2.5 px-4">Findings</th>
                  <th className="py-2.5 px-4 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.map((row) => {
                  const convFailed = row.conversionStatus === 'FAILED' || row.conversionStatus === 'DEAD';
                  const jobId = row.conversionJobId;
                  return (
                    <tr
                      key={row.screenId}
                      onClick={() => onSelectProgram(row.screenId)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                        {jobId && row.conversionStatus === 'COMPLETED' && (
                          <input
                            type="checkbox"
                            checked={Boolean(selectedJobIds[jobId])}
                            onChange={(e) =>
                              setSelectedJobIds((prev) => ({ ...prev, [jobId]: e.target.checked }))
                            }
                            aria-label={`Select ${row.screenName}`}
                          />
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                        {row.screenName}
                      </td>
                      <td className="py-3 px-4">
                        {convFailed ? (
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
                        {row.statusCategory === 'PROCESSING' ? (
                          <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                            <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> Analyzing…
                          </span>
                        ) : row.statusCategory === 'WAITING_FOR_RATE_LIMIT' ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <Clock className="w-3.5 h-3.5" /> Waiting for Rate Limit
                          </span>
                        ) : row.statusCategory === 'QUEUED' ? (
                          <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                            <Clock className="w-3.5 h-3.5" /> Queued
                          </span>
                        ) : row.statusCategory === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                            <XCircle className="w-3.5 h-3.5" /> Validation Failed
                          </span>
                        ) : row.statusCategory === 'STALE' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-300 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" /> Stale
                          </span>
                        ) : row.statusCategory === 'REQUIRES_REVIEW' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" /> Requires Review (Partial)
                          </span>
                        ) : row.statusCategory === 'ISSUES_FOUND' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" /> Issues Found
                          </span>
                        ) : row.statusCategory === 'STATIC_PASSED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Static Verified (AI Pending)
                          </span>
                        ) : row.statusCategory === 'STATIC_ISSUES' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" /> Static Issues Found
                          </span>
                        ) : row.statusCategory === 'PASSED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Passed
                          </span>
                        ) : (
                          <span className="text-slate-400">Not Validated</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        {row.latestRun?.status === 'COMPLETED' ? (
                          <span className={row.latestRun.findingCount > 0 ? 'text-amber-800' : 'text-emerald-700'}>
                            {row.latestRun.findingCount} {row.latestRun.findingCount === 1 ? 'issue' : 'issues'}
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
                            onSelectProgram(row.screenId);
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-link hover:underline cursor-pointer"
                        >
                          <span>Open Review</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={safePage}
          pageSize={pageSize}
          total={filteredRows.length}
          totalPages={totalPages}
          onPageChange={setPage}
          itemLabel="items"
          className="border-slate-200"
        />
      </div>
    </div>
  );
};
