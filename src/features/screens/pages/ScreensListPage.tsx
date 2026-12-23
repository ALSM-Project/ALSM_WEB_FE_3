import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';
import {
  Search,
  FileCode,
  Layers,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Play,
  Eye,
  Code2,
  Stethoscope,
  Trash2,
  GitBranch,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { conversionService } from '@/features/conversion/services/conversion.service';
import { projectService } from '@/features/projects/services/project.service';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import type { Project } from '@/features/projects/types/project';
import type { LegacyScreen } from '../types/screen';
import { ROUTES } from '@/shared/constants/routes';
import { StatusBadge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Pagination } from '@/shared/ui/Pagination';
import {
  WorkspaceHeader,
  type WorkspaceHeaderAction,
  type WorkspaceStatusTone,
} from '@/shared/ui/WorkspaceHeader';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { DependencyDiagnosticsModal } from '../components/DependencyDiagnosticsModal';
import { CobolTranspilerPipeline } from '../components/CobolTranspilerPipeline';
import { ValidateBuildView } from '../components/ValidateBuildView';
import { BulkConvertModal } from '../components/BulkConvertModal';
import {
  FULL_REFRESH_EVERY,
  LARGE_LIST_THRESHOLD,
  latestUpdatedAt,
  mergeChangedScreens,
  pollIntervalFor,
  reconcileTracked,
  sameScreens,
  shouldPoll,
  trackConversions,
  withQueuedStatus,
  type TrackedConversions,
} from '../utils/conversionPolling';
import {
  getSavedCobolStage,
  inferCobolStageFromAssets,
  saveCobolStage,
  type CobolStage,
} from '../utils/cobolStage';
import { usePersistedPagination } from '@/shared/hooks/usePersistedPagination';

const PROGRAM_SOURCE_TYPES = new Set(['COBOL', 'RPG']);
type SortOrder = 'UPDATED_DESC' | 'UPDATED_ASC' | 'NAME_ASC';

function parseLastUpdatedMs(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  const vnMatch = trimmed.match(/^(\d{1,2}):(\d{2}):(\d{2})\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (vnMatch) {
    const [, hh, mm, ss, dd, mo, yyyy] = vnMatch;
    return new Date(Number(yyyy), Number(mo) - 1, Number(dd), Number(hh), Number(mm), Number(ss)).getTime();
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export const ScreensListPage: React.FC = () => {
  const { projectId = 'proj-acme' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [project, setProject] = useState<Project | null>(null);
  const [allAssets, setAllAssets] = useState<LegacyScreen[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('UPDATED_DESC');
  const [dependencyModalScreenId, setDependencyModalScreenId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LegacyScreen | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasLoadedScreens, setHasLoadedScreens] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState<Error | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Sub-stage for COBOL workspace: Stage 2 (Analyze & Prepare), Stage 3 (Convert to Java), Stage 4 (Validate Conversion)
  const parseExplicitStage = (param: string | null): CobolStage | null => {
    const s = param?.toLowerCase();
    if (s === 'analyze') return 'ANALYZE';
    if (s === 'convert') return 'CONVERT';
    if (s === 'validate') return 'VALIDATE';
    return null;
  };

  const explicitStage = parseExplicitStage(searchParams.get('stage'));
  const [cobolStage, setCobolStage] = useState<CobolStage>(
    () => explicitStage ?? getSavedCobolStage(projectId) ?? 'ANALYZE',
  );

  useEffect(() => {
    if (explicitStage) {
      setCobolStage(explicitStage);
      saveCobolStage(projectId, explicitStage);
      return;
    }
    const saved = getSavedCobolStage(projectId);
    if (saved) {
      setCobolStage(saved);
    }
  }, [explicitStage, projectId]);

  const updateCobolStage = (stage: CobolStage) => {
    const stageChanged = stage !== cobolStage;
    setCobolStage(stage);
    saveCobolStage(projectId, stage);
    if (stageChanged) {
      resetPage(true);
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('stage', stage.toLowerCase());
      if (stageChanged) {
        next.delete('page');
      }
      return next;
    });
  };

  useEffect(() => {
    if (projectId) {
      projectService.getProjectById(projectId).then((p) => {
        if (p) setProject(p);
      });
    }
  }, [projectId]);

  const [trackedConversions, setTrackedConversions] = useState<TrackedConversions>({});

  const loadScreens = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    conversionService
      .getScreens(projectId)
      .then((data) => {
        setAllAssets(data);
        setTrackedConversions((prev) => reconcileTracked(prev, data, Date.now()));
        setHasLoadedScreens(true);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(err?.message || 'Failed to load project assets');
        setLoading(false);
      });
  }, [projectId]);

  // The list the refresh starts from; a ref, so a refresh does not restart the polling timer.
  const assetsRef = useRef<typeof allAssets>([]);
  useEffect(() => {
    assetsRef.current = allAssets;
  }, [allAssets]);

  /** `changedOnly` asks the backend just for the screens changed since the newest one already on the page. */
  const refreshScreens = useCallback(
    async (changedOnly = false) => {
      try {
        const current = assetsRef.current;
        const since = changedOnly ? latestUpdatedAt(current) : undefined;
        const data = since
          ? mergeChangedScreens(current, await conversionService.getScreens(projectId, since))
          : await conversionService.getScreens(projectId);
        setAllAssets((prev) => (sameScreens(prev, data) ? prev : data));
        setTrackedConversions((prev) => reconcileTracked(prev, data, Date.now()));
      } catch {
        // the next refresh tries again
      }
    },
    [projectId],
  );

  useEffect(() => {
    loadScreens();
  }, [loadScreens]);

  const pollingActive = shouldPoll(allAssets, trackedConversions);

  useEffect(() => {
    if (!pollingActive) return;
    let stopped = false;
    let timer: number | undefined;
    let round = 0;
    // The next refresh is scheduled when the previous one has finished, so slow answers never pile up, and
    // nothing is asked while the tab is hidden. A big list is refreshed less often and, between full
    // refreshes, only for the screens that changed.
    const schedule = () => {
      if (stopped) return;
      timer = window.setTimeout(() => void run(), pollIntervalFor(assetsRef.current.length));
    };
    const run = async () => {
      if (stopped) return;
      if (!document.hidden) {
        const large = assetsRef.current.length > LARGE_LIST_THRESHOLD;
        round += 1;
        await refreshScreens(large && round % FULL_REFRESH_EVERY !== 0);
      }
      schedule();
    };
    const onVisible = () => {
      if (document.hidden || stopped) return;
      window.clearTimeout(timer);
      void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pollingActive, refreshScreens]);

  // Uploaded files are registered in the background after the upload is finalized, so a workspace
  // opened right after an upload can first see an empty or partial list. Keep refreshing until the
  // count stops changing (at most ~2 minutes), but only for an empty list or a very new project.
  const assetCountRef = useRef(0);
  assetCountRef.current = allAssets.length;
  const projectCreatedAt = project?.createdAt;
  useEffect(() => {
    if (!hasLoadedScreens || loadError || !projectCreatedAt) return;
    const isNewProject = Date.now() - Date.parse(projectCreatedAt) < 5 * 60_000;
    if (assetCountRef.current > 0 && !isNewProject) return;
    let attempts = 0;
    let lastCount = -1;
    let stableRounds = 0;
    let cancelled = false;
    const timer = window.setInterval(() => {
      attempts += 1;
      conversionService
        .getScreens(projectId)
        .then((data) => {
          if (cancelled) return;
          setAllAssets((prev) => (sameScreens(prev, data) ? prev : data));
          stableRounds = data.length > 0 && data.length === lastCount ? stableRounds + 1 : 0;
          lastCount = data.length;
          if (stableRounds >= 2 || attempts >= 40) window.clearInterval(timer);
        })
        .catch(() => {});
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasLoadedScreens, loadError, projectCreatedAt, projectId]);

  const handleDeleteScreen = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const ok = await conversionService.deleteScreen(projectId, deleteTarget.id);
      setIsDeleting(false);
      if (ok) {
        setAllAssets((prev) => prev.filter((s) => s.id !== deleteTarget.id));
        setDeleteTarget(null);
      } else {
        setDeleteError(`Failed to delete ${isProgramProject ? 'program' : 'screen'}. Please try again.`);
      }
    } catch {
      setIsDeleting(false);
      setDeleteError(`Failed to delete ${isProgramProject ? 'program' : 'screen'}. Please try again.`);
    }
  };

  // Screens (BMS/DSPF/TXT) vs Programs (COBOL/RPG) split by sourceType
  const displayAssets = withQueuedStatus(allAssets, trackedConversions, Date.now());
  const screens = displayAssets.filter((a) => !PROGRAM_SOURCE_TYPES.has(a.sourceType));
  const programs = displayAssets.filter((a) => PROGRAM_SOURCE_TYPES.has(a.sourceType));

  const isCobolInit = isCobolProjectSync(projectId);

  // A project is dedicated either to screens OR to programs
  const isProgramProject =
    isCobolInit ||
    searchParams.get('tab') === 'programs' ||
    searchParams.get('type') === 'programs' ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    (allAssets.length > 0 && allAssets.every((a) => PROGRAM_SOURCE_TYPES.has(a.sourceType))) ||
    (programs.length > 0 && screens.length === 0);

  useEffect(() => {
    const navState = location.state as { startPolling?: boolean; screenIds?: string[] } | null;
    if (navState?.startPolling && Array.isArray(navState.screenIds) && navState.screenIds.length > 0) {
      setTrackedConversions((prev) => trackConversions(prev, navState.screenIds!, allAssets, Date.now()));
      setToast(`Bulk conversion started for ${navState.screenIds.length} ${isProgramProject ? 'program(s)' : 'screen(s)'}.`);
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, navigate, allAssets, isProgramProject]);

  const applyFilters = (items: LegacyScreen[]) => {
    const filtered = items.filter((item) => {
      const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase());
      const itemStatus = item.status.toUpperCase();
      const targetFilter = statusFilter.toUpperCase();
      const matchesStatus =
        statusFilter === 'ALL' ||
        itemStatus === targetFilter ||
        (targetFilter === 'PROCESSING' && (itemStatus === 'PROCESSING' || itemStatus === 'QUEUED')) ||
        (targetFilter === 'COMPLETED' && (itemStatus === 'CONVERTED' || itemStatus === 'COMPLETED')) ||
        (targetFilter === 'CONVERTED' && (itemStatus === 'CONVERTED' || itemStatus === 'COMPLETED'));
      return matchesSearch && matchesStatus;
    });
    return [...filtered].sort((a, b) => {
      if (sortOrder === 'NAME_ASC') {
        return a.name.localeCompare(b.name);
      }
      const diff = parseLastUpdatedMs(a.lastUpdated) - parseLastUpdatedMs(b.lastUpdated);
      if (diff !== 0) {
        return sortOrder === 'UPDATED_DESC' ? -diff : diff;
      }
      return a.name.localeCompare(b.name);
    });
  };

  const filteredScreens = applyFilters(screens);
  const filteredPrograms = applyFilters(programs);
  const activeList = isProgramProject
    ? filteredPrograms.length > 0
      ? filteredPrograms
      : applyFilters(allAssets)
    : filteredScreens.length > 0
    ? filteredScreens
    : applyFilters(allAssets);
  const activeFullList = isProgramProject
    ? programs.length > 0
      ? programs
      : allAssets
    : screens.length > 0
    ? screens
    : allAssets;

  const hasConvertedProgram = activeFullList.some((a) =>
    ['COMPLETED', 'CONVERTED'].includes((a.status || '').toUpperCase()),
  );

  useEffect(() => {
    if (!isProgramProject || explicitStage || getSavedCobolStage(projectId)) return;
    const inferred = inferCobolStageFromAssets(activeFullList);
    if (inferred) {
      setCobolStage(inferred);
      saveCobolStage(projectId, inferred);
    }
  }, [isProgramProject, explicitStage, projectId, activeFullList]);

  useEffect(() => {
    if (!hasLoadedScreens || loadError || !isProgramProject) return;
    if (cobolStage === 'VALIDATE' && !hasConvertedProgram) {
      setCobolStage('CONVERT');
      saveCobolStage(projectId, 'CONVERT');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('stage', 'convert');
          return next;
        },
        { replace: true },
      );
      setToast('Convert at least one program before proceeding to Validate Conversion.');
    }
  }, [
    hasLoadedScreens,
    loadError,
    isProgramProject,
    cobolStage,
    hasConvertedProgram,
    projectId,
    setSearchParams,
  ]);

  const totalCount = activeList.length;
  const {
    currentPage,
    pageSize,
    setCurrentPage,
    changePageSize,
    resetPage,
  } = usePersistedPagination({
    storageKey: `screens_${projectId}`,
    defaultPageSize: 20,
    validPageSizes: [10, 20, 50],
    totalItems: totalCount,
    hasLoaded: hasLoadedScreens,
  });

  const handleSearchChange = (value: string) => {
    setSearch(value);
    resetPage();
  };

  const handleStatusFilterChange = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    resetPage();
  };

  const handleSortOrderChange = (nextSort: SortOrder) => {
    setSortOrder(nextSort);
    resetPage();
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const effectivePage = hasLoadedScreens ? Math.min(currentPage, totalPages) : currentPage;
  const startIndex = (effectivePage - 1) * pageSize;
  const paginatedList = activeList.slice(startIndex, startIndex + pageSize);

  const pendingPrograms = activeFullList.filter(
    (p) => !['completed', 'converted'].includes(p.status.toLowerCase()),
  );

  const handleBulkConvertClick = () => {
    if (!hasLoadedScreens) {
      setToast('Programs are still loading. Please try again in a moment.');
      return;
    }
    setBulkModalOpen(true);
  };

  const handleBulkConvertConfirm = async (selectedIds: string[]) => {
    if (selectedIds.length === 0) return;
    setIsBulkSubmitting(true);
    setBulkError(null);
    try {
      await conversionService.bulkConvertScreens(projectId, selectedIds);
      setTrackedConversions((prev) => trackConversions(prev, selectedIds, allAssets, Date.now()));
      setBulkModalOpen(false);
      if (isProgramProject && cobolStage !== 'CONVERT') {
        updateCobolStage('CONVERT');
      }
      setToast(`Bulk conversion started for ${selectedIds.length} ${isProgramProject ? 'program(s)' : 'screen(s)'}.`);
      refreshScreens();
    } catch (err) {
      setBulkError(err instanceof Error ? err : new Error('Bulk conversion failed'));
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const metrics = {
    total: activeFullList.length,
    converted: activeFullList.filter(
      (a) => a.status === 'Completed' || a.status === 'Converted' || (a.status as string) === 'COMPLETED',
    ).length,
    reviewRequired: activeFullList.filter((a) => a.status === 'Review Required').length,
    failed: activeFullList.filter((a) => a.status === 'Failed').length,
    processing: activeFullList.filter((a) => a.status === 'Processing' || a.status === 'Queued').length,
  };

  const navigateToUpload = () => {
    navigate(
      isProgramProject
        ? `${ROUTES.PROJECTS.UPLOAD(projectId)}?tab=programs`
        : ROUTES.PROJECTS.UPLOAD(projectId),
      {
        state: {
          workspace: isProgramProject ? 'PROGRAMS' : 'SCREENS',
          tab: isProgramProject ? 'programs' : 'screens',
        },
      }
    );
  };

  const handleWorkflowStepClick = (stepId: string) => {
    const firstCompleted =
      activeFullList.find(
        (a) =>
          a.status === 'Completed' ||
          a.status === 'Converted' ||
          (a.status as string) === 'COMPLETED',
      ) ?? activeList[0] ?? activeFullList[0];
    const targetId = firstCompleted?.id || '1';

    if (isProgramProject) {
      if (stepId === 'upload') navigateToUpload();
      if (stepId === 'analyze') updateCobolStage('ANALYZE');
      if (stepId === 'convert') updateCobolStage('CONVERT');
      if (stepId === 'validate') {
        if (!hasConvertedProgram) {
          setToast('Convert at least one program before proceeding to Validate Conversion.');
          updateCobolStage('CONVERT');
          return;
        }
        updateCobolStage('VALIDATE');
      }
      if (stepId === 'review') {
        if (!hasConvertedProgram) {
          setToast('Convert at least one program before reviewing results.');
          updateCobolStage('CONVERT');
          return;
        }
        navigate(ROUTES.PROJECTS.REVIEW(projectId, targetId));
      }
      if (stepId === 'result') {
        if (!hasConvertedProgram) {
          setToast('Convert at least one program before viewing generated code.');
          updateCobolStage('CONVERT');
          return;
        }
        navigate(ROUTES.PROJECTS.RESULT(projectId, targetId));
      }
      if (stepId === 'export') {
        if (!hasConvertedProgram) {
          setToast('Convert at least one program before exporting.');
          updateCobolStage('CONVERT');
          return;
        }
        navigate(ROUTES.PROJECTS.EXPORT(projectId));
      }
    } else {
      if (stepId === 'upload') navigateToUpload();
      if (stepId === 'mapping') navigate(ROUTES.PROJECTS.MAPPING(projectId, targetId));
      if (stepId === 'conversion' || stepId === 'convert') navigate(ROUTES.PROJECTS.SCREENS(projectId));
      if (stepId === 'validation' || stepId === 'validate' || stepId === 'review') navigate(ROUTES.PROJECTS.REVIEW(projectId, targetId));
      if (stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(projectId, targetId));
      if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
    }
  };

  const workspaceStatus = (() => {
    if (activeFullList.some((a) => a.status === 'Failed')) {
      return { label: 'Failed', tone: 'danger' as WorkspaceStatusTone };
    }
    if (activeFullList.some((a) => a.status === 'Review Required')) {
      return { label: 'Review Required', tone: 'warning' as WorkspaceStatusTone };
    }
    if (activeFullList.some((a) => a.status === 'Processing')) {
      return { label: 'Processing', tone: 'info' as WorkspaceStatusTone };
    }
    if (metrics.total > 0 && metrics.converted === metrics.total) {
      return { label: 'Completed', tone: 'success' as WorkspaceStatusTone };
    }
    if (metrics.converted > 0) {
      return { label: 'Processing', tone: 'info' as WorkspaceStatusTone };
    }
    return { label: 'Not Started', tone: 'neutral' as WorkspaceStatusTone };
  })();

  const currentStageLabel = isProgramProject
    ? cobolStage === 'ANALYZE'
      ? 'Analyze & Prepare'
      : cobolStage === 'CONVERT'
      ? 'Convert to Java'
      : 'Validate Conversion'
    : 'Convert';

  const workspaceActions: WorkspaceHeaderAction[] = [
    {
      key: 'upload',
      label: 'Upload',
      fullLabel: 'Upload Source File',
      onClick: navigateToUpload,
    },
    ...(isProgramProject
      ? [
          {
            key: 'dataMigration' as const,
            label: 'Data Migration',
            fullLabel: 'Legacy Data Migration',
            onClick: () =>
              navigate(`${ROUTES.PROJECTS.DATA_MIGRATION(projectId)}?stage=${cobolStage.toLowerCase()}`),
          },
        ]
      : []),
    {
      key: 'convert',
      label: 'Convert All',
      fullLabel: 'Bulk Convert',
      onClick: handleBulkConvertClick,
    },
    {
      key: 'export',
      label: 'Export',
      fullLabel: 'Export Code Bundle',
      onClick: () => navigate(ROUTES.PROJECTS.EXPORT(projectId)),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Compact Enterprise Workspace Header */}
      <WorkspaceHeader
        title={isProgramProject ? 'Programs Workspace' : 'Screens Workspace'}
        statusLabel={workspaceStatus.label}
        statusTone={workspaceStatus.tone}
        organizationName={(project as { organizationName?: string } | null)?.organizationName}
        serviceModelShort="Self-Service"
        serviceModelFull="Contract 1: Platform-Based Modernization"
        conversionFlow={isProgramProject ? 'COBOL → Java' : 'BMS/DSPF → React'}
        projectName={project?.name}
        details={[
          ...(project?.name ? [{ label: 'Project', value: project.name }] : []),
          { label: 'Service Model', value: 'Contract 1: Platform-Based Modernization' },
          { label: 'Current Stage', value: currentStageLabel },
          {
            label: 'Target Stack',
            value: isProgramProject ? 'Java • Spring Boot 3' : 'React 19 • TypeScript',
          },
          { label: 'Assets', value: `${metrics.converted}/${metrics.total} Converted` },
        ]}
        actions={workspaceActions}
        primaryActionKey={
          metrics.total === 0
            ? 'upload'
            : metrics.converted === metrics.total
            ? 'export'
            : 'convert'
        }
      />

      {toast && (
        <div
          role="status"
          className="p-4 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 flex items-center justify-between"
        >
          <div className="flex items-center space-x-2 text-xs font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
            className="text-xs font-bold text-slate-400 hover:text-slate-600 ml-4 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center space-y-3">
          <p className="text-sm font-bold text-rose-900">Failed to load project assets</p>
          <p className="text-xs text-rose-700">{loadError}</p>
          <Button onClick={loadScreens} size="sm" variant="outline" className="text-xs">
            Retry
          </Button>
        </div>
      )}

      {/* Modernization Workflow Step Banner */}
      <ModernizationWorkflow
        workflowType={isProgramProject ? 'COBOL_TO_JAVA' : 'SCREENS'}
        currentStep={
          isProgramProject
            ? cobolStage === 'ANALYZE'
              ? 'analyze'
              : cobolStage === 'CONVERT'
              ? 'convert'
              : 'validate'
            : 'convert'
        }
        completedSteps={
          isProgramProject
            ? cobolStage === 'ANALYZE'
              ? hasConvertedProgram
                ? ['upload', 'analyze', 'convert']
                : ['upload']
              : cobolStage === 'CONVERT'
              ? hasConvertedProgram
                ? ['upload', 'analyze', 'convert']
                : ['upload', 'analyze']
              : ['upload', 'analyze', 'convert']
            : ['upload']
        }
        skippableSteps={isProgramProject && hasConvertedProgram ? ['validate'] : []}
        onStepClick={handleWorkflowStepClick}
      />

      {/* STAGE 2: Analyze & Prepare Transpiler Passes */}
      {isProgramProject && cobolStage === 'ANALYZE' && (
        <div className="space-y-6">
          <CobolTranspilerPipeline
            programsCount={programs.length}
            convertedCount={metrics.converted}
            failedCount={metrics.failed}
            processingCount={metrics.processing}
            loading={!hasLoadedScreens && !loadError}
          />

          <div className="flex justify-end pt-2">
            <Button
              onClick={() => updateCobolStage('CONVERT')}
              className="bg-primary hover:bg-primary-hover text-white space-x-2 text-xs font-bold px-5 py-2.5 shadow-xs cursor-pointer"
            >
              <span>Proceed to Convert to Java</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STAGE 4: Validate Conversion */}
      {isProgramProject && cobolStage === 'VALIDATE' && (
        <ValidateBuildView
          projectId={projectId}
          projectName={project?.name || 'Modernized Spring Batch Project'}
          programs={activeFullList}
          onProceedToReview={(targetScreenId, options) => {
            const base = ROUTES.PROJECTS.REVIEW(
              projectId,
              targetScreenId || activeList[0]?.id || programs[0]?.id || '1',
            );
            void navigate(options?.summary ? `${base}?view=summary` : base);
          }}
        />
      )}

      {/* Data Table & Metrics (Rendered on Stage 3 for COBOL, or always for Screens) */}
      {(!isProgramProject || cobolStage === 'CONVERT') && (
        <div className="space-y-6">
          {/* Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => handleStatusFilterChange('ALL')}
              className={`text-left bg-white border p-4 rounded-xl flex items-center space-x-4 cursor-pointer transition-colors hover:border-brand-accent ${
                statusFilter === 'ALL'
                  ? 'border-[#244A70] ring-2 ring-blue-100 bg-blue-50/20'
                  : 'border-[#D9E2EC]'
              }`}
              title="Click to view all assets"
            >
              <div className="w-11 h-11 bg-[#E8F1FF] text-[#244A70] rounded-xl flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#42526E]">
                  {isProgramProject ? 'Total Programs' : 'Total Assets'}
                </p>
                <p className="text-2xl font-extrabold text-[#091E42] mt-0.5">
                  {metrics.total} {isProgramProject ? 'Programs' : 'Screens'}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleStatusFilterChange('COMPLETED')}
              className={`text-left bg-white border p-4 rounded-xl flex items-center space-x-4 cursor-pointer transition-colors hover:border-emerald-500 ${
                statusFilter === 'COMPLETED'
                  ? 'border-emerald-500 ring-2 ring-emerald-100 bg-emerald-50/20'
                  : 'border-[#D9E2EC]'
              }`}
              title="Click to filter by Converted status"
            >
              <div className="w-11 h-11 bg-emerald-50 text-emerald-700 rounded-xl flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#42526E]">Converted</p>
                <p className="text-2xl font-extrabold text-emerald-800 mt-0.5">{metrics.converted}</p>
              </div>
            </button>

            {isProgramProject ? (
              <button
                type="button"
                onClick={() => handleStatusFilterChange('PROCESSING')}
                className={`text-left bg-white border p-4 rounded-xl flex items-center space-x-4 cursor-pointer transition-colors hover:border-brand-muted ${
                  statusFilter === 'PROCESSING'
                    ? 'border-blue-500 ring-2 ring-blue-100 bg-blue-50/20'
                    : 'border-[#D9E2EC]'
                }`}
                title="Click to filter by Processing status"
              >
                <div className="w-11 h-11 bg-blue-50 text-[#244A70] rounded-xl flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-[#42526E]">In Progress</p>
                  <p className="text-2xl font-extrabold text-[#244A70] mt-0.5">{metrics.processing}</p>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleStatusFilterChange('REVIEW REQUIRED')}
                className={`text-left bg-white border p-4 rounded-xl flex items-center space-x-4 cursor-pointer transition-colors hover:border-amber-500 ${
                  statusFilter === 'REVIEW REQUIRED'
                    ? 'border-amber-500 ring-2 ring-amber-100 bg-amber-50/20'
                    : 'border-[#D9E2EC]'
                }`}
                title="Click to filter by Review Required status"
              >
                <div className="w-11 h-11 bg-amber-50 text-amber-700 rounded-xl flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-[#42526E]">Review Required</p>
                  <p className="text-2xl font-extrabold text-amber-800 mt-0.5">{metrics.reviewRequired}</p>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleStatusFilterChange('FAILED')}
              className={`text-left bg-white border p-4 rounded-xl flex items-center space-x-4 hover:border-rose-400 transition-colors cursor-pointer group ${
                statusFilter === 'FAILED'
                  ? 'border-rose-500 ring-2 ring-rose-100 bg-rose-50/20'
                  : 'border-[#D9E2EC]'
              }`}
              title="Click to filter by Failed status"
            >
              <div className="w-11 h-11 bg-rose-50 text-rose-700 rounded-xl flex items-center justify-center shrink-0">
                <XCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#42526E]">Failed (Diagnostics)</p>
                <p className="text-2xl font-extrabold text-rose-800 mt-0.5">{metrics.failed}</p>
              </div>
            </button>
          </div>

          {/* Filter Row */}
          <div className="flex flex-col sm:flex-row gap-3 justify-between bg-white p-4 rounded-xl border border-[#D9E2EC]">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
              <input
                type="text"
                placeholder={`Search ${isProgramProject ? 'COBOL programs' : 'legacy screens'} by name...`}
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="w-full h-8 pl-10 pr-4 py-0 bg-[#F7F9FC] border border-[#D9E2EC] rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-focus text-[#091E42] placeholder-slate-600"
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <NativeSelect variant="compact"
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => handleStatusFilterChange(e.target.value)}
                className="font-semibold"
              >
                <option value="ALL">Status: All</option>
                <option value="READY">Ready</option>
                <option value="COMPLETED">Completed</option>
                <option value="PROCESSING">Processing / Converting</option>
                <option value="REVIEW REQUIRED">Needs Review</option>
                <option value="FAILED">Failed</option>
              </NativeSelect>
              <NativeSelect variant="compact"
                aria-label="Sort by time"
                value={sortOrder}
                onChange={(e) => handleSortOrderChange(e.target.value as SortOrder)}
                className="font-semibold"
              >
                <option value="UPDATED_DESC">Updated: Newest</option>
                <option value="UPDATED_ASC">Updated: Oldest</option>
                <option value="NAME_ASC">Name: A → Z</option>
              </NativeSelect>
            </div>
          </div>

          {/* Enterprise Data Table */}
          <div className="bg-white border border-[#D9E2EC] rounded-xl p-3 sm:p-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-slate-600 font-semibold uppercase tracking-wider text-[11px] border-b border-[#E5EAF0]">
                <tr>
                  <th className="py-3 px-2.5 xl:px-4 text-left whitespace-nowrap">{isProgramProject ? 'PROGRAM NAME' : 'SCREEN NAME'}</th>
                  <th className="hidden lg:table-cell py-3 px-2.5 xl:px-4 text-left whitespace-nowrap">LEGACY SOURCE TYPE</th>
                  <th className="py-3 px-2.5 xl:px-4 text-center whitespace-nowrap">STATUS</th>
                  <th className="hidden xl:table-cell py-3 px-2.5 xl:px-4 text-left whitespace-nowrap">LAST UPDATED</th>
                  <th className="py-3 px-2.5 xl:px-4 text-center whitespace-nowrap">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0]">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                      <div className="inline-flex items-center space-x-2">
                        <div className="w-4 h-4 border-2 border-[#244A70] border-t-transparent rounded-full animate-spin" />
                        <span>Loading assets...</span>
                      </div>
                    </td>
                  </tr>
                ) : paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                      No {isProgramProject ? 'programs' : 'screens'} match your filters yet. Upload a source file to get started.
                    </td>
                  </tr>
                ) : (
                  paginatedList.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => navigate(ROUTES.PROJECTS.CONVERT(projectId, item.id))}
                      className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                    >
                      {/* 1. NAME */}
                      <td className="py-3 px-2.5 xl:px-4 font-mono text-xs font-bold text-[#091E42]">
                        <div className="flex items-center space-x-2 min-w-0">
                          <FileCode className="w-4 h-4 text-[#244A70] flex-shrink-0" />
                          <div className="min-w-0">
                            <span className="group-hover:text-[#244A70] group-hover:underline truncate block">
                              {item.name}
                            </span>
                            <span className="lg:hidden text-[10px] font-normal text-slate-500 block">
                              {item.sourceType ?? (isProgramProject ? 'COBOL' : 'BMS/DSPF')}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 2. LEGACY SOURCE TYPE */}
                      <td className="hidden lg:table-cell py-3 px-2.5 xl:px-4 text-xs font-semibold text-[#42526E] font-mono truncate">
                        {item.sourceType ?? (isProgramProject ? 'COBOL' : 'BMS/DSPF')}
                      </td>

                      {/* 3. STATUS */}
                      <td className="py-3 px-2.5 xl:px-4 align-middle text-center whitespace-nowrap">
                        <StatusBadge status={item.status} />
                      </td>

                      {/* 4. LAST UPDATED */}
                      <td className="hidden xl:table-cell py-3 px-2.5 xl:px-4 align-middle text-left text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {item.lastUpdated}
                      </td>

                      {/* 5. ACTIONS */}
                      <td className="py-3 px-2.5 xl:px-4 align-middle text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center space-x-1.5 shrink-0 whitespace-nowrap">
                          {item.status === 'Failed' ? (
                            <>
                              <Link
                                to={ROUTES.PROJECTS.CONVERT(projectId, item.id)}
                                className="inline-flex items-center space-x-1 text-xs text-link font-semibold hover:bg-blue-100 bg-[#E8F1FF] px-2.5 py-1 rounded-md transition-colors"
                                title="Open Conversion & AI Fix"
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>Convert</span>
                              </Link>
                              <Link
                                to={`${ROUTES.PROJECTS.DIAGNOSTICS(projectId)}?file=${encodeURIComponent(item.name)}`}
                                className="inline-flex items-center space-x-1 text-xs text-rose-700 font-semibold bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-md transition-colors"
                              >
                                <Stethoscope className="w-3.5 h-3.5" />
                                <span>Diagnostics</span>
                              </Link>
                              {PROGRAM_SOURCE_TYPES.has(item.sourceType) && (
                                <button
                                  onClick={() => setDependencyModalScreenId(item.id)}
                                  className="inline-flex items-center space-x-1 text-xs text-[#42526E] font-semibold hover:bg-slate-100 px-2.5 py-1 rounded-md transition-colors"
                                  title="View copybook dependency diagnostics"
                                >
                                  <GitBranch className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Dependencies</span>
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              {isProgramProject || PROGRAM_SOURCE_TYPES.has(item.sourceType) ? (
                                <Link
                                  to={ROUTES.PROJECTS.METHOD_MAPPING(projectId, item.id)}
                                  className="inline-flex items-center space-x-1 text-xs text-link font-semibold hover:bg-blue-100 bg-[#E8F1FF] px-2.5 py-1 rounded-md transition-colors"
                                  title="Inspect Paragraph-to-Method Mapping"
                                >
                                  <Code2 className="w-3.5 h-3.5" />
                                  <span>Method Mapping</span>
                                </Link>
                              ) : (
                                <Link
                                  to={ROUTES.PROJECTS.MAPPING(projectId, item.id)}
                                  className="inline-flex items-center space-x-1 text-xs text-[#42526E] font-semibold hover:text-link-hover hover:bg-slate-100 px-2.5 py-1 rounded-md transition-colors"
                                  title="Inspect Field Mapping"
                                >
                                  <Code2 className="w-3.5 h-3.5" />
                                  <span>Mapping</span>
                                </Link>
                              )}

                              <Link
                                to={ROUTES.PROJECTS.CONVERT(projectId, item.id)}
                                className="inline-flex items-center space-x-1 text-xs text-link font-semibold hover:bg-blue-100 bg-[#E8F1FF] px-2.5 py-1 rounded-md transition-colors"
                                title="Algorithm Conversion Engine"
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>Convert</span>
                              </Link>

                              <Link
                                to={ROUTES.PROJECTS.RESULT(projectId, item.id)}
                                className="inline-flex items-center space-x-1 text-xs text-emerald-700 font-semibold hover:bg-emerald-100 bg-emerald-50 px-2.5 py-1 rounded-md transition-colors"
                                title="View Modernized Output"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Result</span>
                              </Link>
                            </>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(item);
                            }}
                            className="inline-flex items-center space-x-1 text-xs text-rose-600 font-semibold hover:bg-rose-100 px-2 py-1 rounded-md transition-colors"
                            title="Delete this item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Standalone Pagination Footer */}
          <Pagination
            page={effectivePage}
            pageSize={pageSize}
            total={totalCount}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            onPageSizeChange={changePageSize}
            itemLabel={isProgramProject ? 'COBOL programs' : 'legacy screens'}
            className="mt-3 rounded-xl border border-[#D9E2EC]"
          />

          {/* Bottom CTA for COBOL stage 3 */}
          {isProgramProject && cobolStage === 'CONVERT' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3 pt-4 border-t border-[#E2E8F0]">
              {!hasConvertedProgram && (
                <span className="text-xs font-medium text-amber-700">
                  {metrics.processing > 0
                    ? 'Conversion in progress — Validate Conversion will unlock once a program finishes.'
                    : 'Convert at least one program before proceeding to Validate Conversion.'}
                </span>
              )}
              <Button
                variant="outline"
                disabled={!hasConvertedProgram}
                onClick={() => {
                  const targetId =
                    activeFullList.find((s) => s.status === 'Completed')?.id ||
                    activeList[0]?.id ||
                    programs[0]?.id ||
                    '1';
                  void navigate(ROUTES.PROJECTS.REVIEW(projectId, targetId));
                }}
                title={!hasConvertedProgram ? 'Convert at least one program first' : 'Skip AI validation and go directly to Review Results'}
                className="border-[#DCE3EC] bg-white hover:bg-[#F8FAFC] text-[#0F172A] space-x-2 text-xs font-semibold px-4 py-2.5 shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Proceed to Review Results</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button
                disabled={!hasConvertedProgram}
                onClick={() => updateCobolStage('VALIDATE')}
                title={!hasConvertedProgram ? 'Convert at least one program first' : undefined}
                className="bg-primary hover:bg-primary-hover text-white space-x-2 text-xs font-bold px-5 py-2.5 shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Proceed to Validate Conversion</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          )}

          {/* Bottom CTA for BMS/DSPF Screens Stage 2 */}
          {!isProgramProject && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3 pt-4 border-t border-[#E2E8F0]">
              {metrics.converted === 0 && (
                <span className="text-xs font-medium text-amber-700">
                  {metrics.processing > 0
                    ? 'Conversion in progress — Validate will unlock once a screen finishes.'
                    : 'Convert at least one screen before proceeding to Validate.'}
                </span>
              )}
              <Button
                variant="outline"
                disabled={metrics.converted === 0}
                onClick={() => void navigate(ROUTES.PROJECTS.EXPORT(projectId))}
                title={metrics.converted === 0 ? 'Convert at least one screen first' : 'Go directly to Export'}
                className="border-[#DCE3EC] bg-white hover:bg-[#F8FAFC] text-[#0F172A] space-x-2 text-xs font-semibold px-4 py-2.5 shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Proceed to Export</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button
                disabled={metrics.converted === 0}
                onClick={() => {
                  const targetId =
                    activeFullList.find((s) => s.status === 'Completed')?.id ||
                    activeList[0]?.id ||
                    screens[0]?.id ||
                    '1';
                  void navigate(ROUTES.PROJECTS.REVIEW(projectId, targetId));
                }}
                title={metrics.converted === 0 ? 'Convert at least one screen first' : 'Proceed to Validate'}
                className="bg-primary hover:bg-primary-hover text-white space-x-2 text-xs font-bold px-5 py-2.5 shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Proceed to Validate</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Bulk Convert Modal */}
      <BulkConvertModal
        isOpen={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        projectId={projectId}
        isPrograms={isProgramProject}
        programs={pendingPrograms}
        onConfirm={handleBulkConvertConfirm}
        isSubmitting={isBulkSubmitting}
        error={bulkError}
      />

      {/* Copybook Dependency Diagnostics Modal */}
      <DependencyDiagnosticsModal
        isOpen={dependencyModalScreenId !== null}
        onClose={() => setDependencyModalScreenId(null)}
        screenId={dependencyModalScreenId}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] transition-opacity"
            onClick={() => !isDeleting && setDeleteTarget(null)}
          />
          <div className="relative bg-white rounded-xl shadow-2xl border border-slate-200 p-6 w-full max-w-md mx-auto space-y-4 z-10 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-rose-50 rounded-xl border border-rose-200">
                <Trash2 className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Delete {isProgramProject ? 'Program' : 'Screen'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">This action cannot be undone.</p>
              </div>
            </div>
            <p className="text-sm text-slate-700">
              Are you sure you want to delete{' '}
              <strong className="font-mono text-rose-700">{deleteTarget.name}</strong>? All
              associated conversion results and data will be permanently removed.
            </p>
            {deleteError && <p className="text-xs text-rose-600 font-medium">{deleteError}</p>}
            <div className="flex justify-end space-x-3 pt-2">
              <Button
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                onClick={handleDeleteScreen}
                isLoading={isDeleting}
                className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold space-x-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete {isProgramProject ? 'Program' : 'Screen'}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ScreensListPage;
