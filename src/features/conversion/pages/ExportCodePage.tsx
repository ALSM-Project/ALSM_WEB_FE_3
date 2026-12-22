import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Download,
  Package,
  Layers,
  BookOpen,
  Hammer,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  XCircle,
} from 'lucide-react';
import { ROUTES } from '@/shared/constants/routes';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Badge } from '@/shared/ui/Badge';
import { conversionService } from '../services/conversion.service';
import { exportService } from '../services/export.service';
import { dataMigrationService } from '@/features/data-migration/services/dataMigration.service';
import type { ProjectDataMigrationOverview } from '@/features/data-migration/types/dataMigration';
import { projectService } from '@/features/projects/services/project.service';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import { resolveWorkspace } from '@/features/projects/utils/conversionTypeResolver';
import { getSavedCobolStage, saveCobolStage } from '@/features/screens/utils/cobolStage';
import type { LegacyScreen } from '@/features/screens/types/screen';
import type { Project } from '@/features/projects/types/project';
import type {
  ExportConfiguration,
  ExportFileItem,
  ExportOutputOption,
  FrameworkTarget,
  BundleMetrics,
  ExportMode,
  BuildStatusResponse,
} from '../types/export';
import { ExportScreenSelector } from '../components/ExportScreenSelector';
import { ExportFileTree } from '../components/ExportFileTree';

import { ExportProgressModal } from '../components/ExportProgressModal';

import { EnsureQueryClient } from '@/shared/ui/EnsureQueryClient';

function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const ExportCodeContent: React.FC = () => {
  const { projectId = 'proj-acme' } = useParams();
  const navigate = useNavigate();

  // State
  const [project, setProject] = useState<Project | null>(null);
  const [screens, setScreens] = useState<LegacyScreen[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const isCobolInit = isCobolProjectSync(projectId);
  const isCobol = Boolean(
    isCobolInit ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    resolveWorkspace(project?.conversionType) === 'PROGRAMS' ||
    project?.name?.toLowerCase().includes('cobol') ||
    screens.some((s) => s.sourceType === 'COBOL' || s.name?.toLowerCase().endsWith('.cbl'))
  );

  // Configuration options
  const [outputOption, setOutputOption] = useState<ExportOutputOption>('scaffold');
  const [frameworkTarget, setFrameworkTarget] = useState<FrameworkTarget>(
    // Java 17 matches the Ready-to-Run prebuild the backend starts after conversion.
    isCobolInit ? 'java-17' : 'react-19'
  );
  const [includeTypeScriptStrict, setIncludeTypeScriptStrict] = useState(true);
  const [includeUnitTests, setIncludeUnitTests] = useState(false);
  const [includeDocumentation, setIncludeDocumentation] = useState(true);
  const [includeMigratedData, setIncludeMigratedData] = useState(false);
  const [migrationOverview, setMigrationOverview] = useState<ProjectDataMigrationOverview | null>(null);
  const [checkingMigration, setCheckingMigration] = useState(false);
  const [selectedScreenIds, setSelectedScreenIds] = useState<string[]>([]);

  // Generation / Export modal state
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [stepLabel, setStepLabel] = useState('Initializing bundle...');
  const [isComplete, setIsComplete] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [generatedBlob, setGeneratedBlob] = useState<Blob | null>(null);

  // Load project & screens
  useEffect(() => {
    let mounted = true;
    (async () => {
      setIsLoading(true);
      try {
        const [projData, screensData, migData] = await Promise.all([
          projectService.getProjectById(projectId),
          conversionService.getScreens(projectId),
          dataMigrationService.getOverview(projectId).catch(() => null),
        ]);
        if (mounted) {
          setProject(projData);
          setScreens(screensData);
          setMigrationOverview(migData);
          const isCobolDetected = Boolean(
            isCobolProjectSync(projectId) ||
            projData?.conversionType === 'COBOL_TO_JAVA' ||
            resolveWorkspace(projData?.conversionType) === 'PROGRAMS' ||
            projData?.name?.toLowerCase().includes('cobol') ||
            screensData.some((s) => s.sourceType === 'COBOL' || s.name?.toLowerCase().endsWith('.cbl'))
          );
          if (isCobolDetected) {
            setFrameworkTarget((prev) => (prev.startsWith('java-') ? prev : 'java-17'));
            if (!getSavedCobolStage(projectId) || getSavedCobolStage(projectId) === 'ANALYZE') {
              saveCobolStage(projectId, 'VALIDATE');
            }
          }
          // Default select all completed screens
          const completedIds = screensData
            .filter((s) => s.status?.toLowerCase() === 'completed')
            .map((s) => s.id);
          setSelectedScreenIds(
            completedIds.length > 0 ? completedIds : screensData.map((s) => s.id)
          );
        }
      } catch (err) {
        console.error('Failed to load project export data', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [projectId]);

  // Current export configuration
  const exportConfig: ExportConfiguration = useMemo(() => {
    return {
      projectId,
      projectName: project?.name || 'Acme Modernization',
      outputOption,
      frameworkTarget,
      stylingOption: 'tailwind',
      includeTypeScriptStrict,
      includeUnitTests,
      includeStorybook: outputOption === 'storybook',
      includeDocumentation,
      ...(includeMigratedData ? { includeMigratedData: true } : {}),
      selectedScreenIds,
    };
  }, [
    projectId,
    project?.name,
    outputOption,
    frameworkTarget,
    includeTypeScriptStrict,
    includeUnitTests,
    includeDocumentation,
    includeMigratedData,
    selectedScreenIds,
  ]);

  // File tree preview and metrics come from the real backend (real generated code for
  // any screen with a completed conversion job) — exportService falls back to a local
  // mock only if the API call itself fails (offline/unreachable backend).
  const [fileTree, setFileTree] = useState<ExportFileItem[]>([]);
  const [metrics, setMetrics] = useState<BundleMetrics>({
    totalFiles: 0,
    totalLoc: 0,
    estimatedSizeKb: 0,
    selectedScreensCount: 0,
  });
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);

  // Ready-to-Run Build & Artifact Reuse state
  const [exportMode, setExportMode] = useState<ExportMode>('source');
  const [publicApiBaseUrl, setPublicApiBaseUrl] = useState('');
  const [buildStatus, setBuildStatus] = useState<BuildStatusResponse | null>(null);
  const [checkingBuild, setCheckingBuild] = useState(false);
  const [isBuildActionLoading, setIsBuildActionLoading] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [showBuildLogs, setShowBuildLogs] = useState(false);
  const [buildClock, setBuildClock] = useState(() => Date.now());
  const isBuildInProgress = buildStatus?.uiStatus === 'QUEUED' || buildStatus?.uiStatus === 'BUILDING';
  const canIncludeData = migrationOverview?.overallState === 'DATA_PREPARED' && Boolean(migrationOverview.manifest) && !migrationOverview.isTrial;
  const buildReady = !checkingBuild && buildStatus?.uiStatus === 'ARTIFACT_READY';
  const exportBlocker = selectedScreenIds.length === 0
    ? `Select at least one ${isCobol ? 'program' : 'screen'}.`
    : isCobol && !frameworkTarget ? 'Select a Java version.'
    : includeMigratedData && !canIncludeData ? 'Check the data bundle or select Source + schema.'
    : exportMode === 'ready-to-run' && !buildReady ? 'Build the application to download a runnable ZIP.'
    : null;

  useEffect(() => {
    if (!isBuildInProgress) return;
    setBuildClock(Date.now());
    const timer = window.setInterval(() => setBuildClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isBuildInProgress]);

  const buildStartedAtMs = buildStatus?.artifact?.createdAt ? Date.parse(buildStatus.artifact.createdAt) : NaN;
  const buildElapsedMs = Number.isFinite(buildStartedAtMs) ? Math.max(0, buildClock - buildStartedAtMs) : null;

  useEffect(() => {
    setPreviewError(false);
    if (selectedScreenIds.length === 0) {
      setFileTree([]);
      setMetrics({ totalFiles: 0, totalLoc: 0, estimatedSizeKb: 0, selectedScreensCount: 0 });
      return;
    }
    let cancelled = false;
    setIsPreviewLoading(true);
    exportService
      .fetchExportPreviewFromApi(exportConfig)
      .then((preview) => {
        if (cancelled) return;
        setFileTree(preview.fileTree);
        setMetrics(preview.metrics);
      })
      .catch(() => {
        if (cancelled) return;
        setFileTree([]);
        setMetrics({ totalFiles: 0, totalLoc: 0, estimatedSizeKb: 0, selectedScreensCount: selectedScreenIds.length });
        setPreviewError(true);
      })
      .finally(() => {
        if (!cancelled) setIsPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportConfig]);

  useEffect(() => {
    if (selectedScreenIds.length === 0 || (isCobol && !frameworkTarget)) {
      setBuildStatus(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || typeof exportService.getBuildStatus !== 'function') return;
      const configWithPublic = {
        ...exportConfig,
        ...(publicApiBaseUrl.trim() ? { publicApiBaseUrl: publicApiBaseUrl.trim() } : {}),
      };
      setCheckingBuild(true);
      exportService
        .getBuildStatus(configWithPublic)
        .then((res) => {
          if (!cancelled) {
            setBuildStatus(res);
          }
        })
        .catch(() => {
          if (!cancelled) setBuildStatus(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingBuild(false);
        });
    }, publicApiBaseUrl ? 250 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportConfig, publicApiBaseUrl]);

  useEffect(() => {
    if (buildStatus?.uiStatus !== 'QUEUED' && buildStatus?.uiStatus !== 'BUILDING') {
      return;
    }
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const configWithPublic = {
        ...exportConfig,
        ...(publicApiBaseUrl.trim() ? { publicApiBaseUrl: publicApiBaseUrl.trim() } : {}),
      };
      exportService
        .getBuildStatus(configWithPublic)
        .then((res) => {
          setBuildStatus(res);
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildStatus?.uiStatus, exportConfig, publicApiBaseUrl]);

  const handleTriggerBuild = async () => {
    if (selectedScreenIds.length === 0 || isBuildActionLoading) return;
    setIsBuildActionLoading(true);
    setBuildError(null);
    try {
      const res = await exportService.triggerBuild({
        ...exportConfig,
        ...(publicApiBaseUrl.trim() ? { publicApiBaseUrl: publicApiBaseUrl.trim() } : {}),
      });
      setBuildStatus(res);
      if (res.uiStatus === 'ARTIFACT_READY') {
        setExportMode('ready-to-run');
      }
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Failed to start Ready-to-Run build.');
    } finally {
      setIsBuildActionLoading(false);
    }
  };

  const handleCancelBuild = async () => {
    const artifactId = buildStatus?.artifact?.artifactId;
    if (!artifactId) return;
    setIsBuildActionLoading(true);
    try {
      await exportService.cancelBuild(projectId, artifactId);
      const res = await exportService.getBuildStatus(exportConfig);
      setBuildStatus(res);
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Failed to cancel build.');
    } finally {
      setIsBuildActionLoading(false);
    }
  };

  const bundleFilename = useMemo(() => {
    const slug = (project?.name || 'alsm')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    if (exportMode === 'ready-to-run') {
      return `${slug}-ready-to-run.zip`;
    }
    return `${slug}-${outputOption}-bundle.zip`;
  }, [project?.name, outputOption, exportMode]);

  // Screen selection toggles
  const handleToggleScreen = (screenId: string) => {
    setSelectedScreenIds((prev) =>
      prev.includes(screenId)
        ? prev.filter((id) => id !== screenId)
        : [...prev, screenId]
    );
  };

  const handleSelectAllConverted = () => {
    const completedIds = screens
      .filter((s) => s.status === 'Completed')
      .map((s) => s.id);
    setSelectedScreenIds(completedIds);
  };

  const handleDeselectAll = () => {
    setSelectedScreenIds([]);
  };

  // Start export bundle generation
  const handleStartExport = async () => {
    if (exportBlocker) return;

    setIsExportModalOpen(true);
    setExportProgress(10);
    setStepLabel(
      isCobol
        ? 'Validating export eligibility & COBOL programs...'
        : 'Validating export eligibility & screens...'
    );
    setIsComplete(false);
    setExportError(null);

    try {
      const finalConfig: ExportConfiguration =
        exportMode === 'ready-to-run'
          ? {
              ...exportConfig,
              exportMode: 'ready-to-run',
              ...(publicApiBaseUrl.trim() ? { publicApiBaseUrl: publicApiBaseUrl.trim() } : {}),
            }
          : exportConfig;
      const blob = await exportService.downloadZipBundleFromApi(finalConfig, (percent, label) => {
        setExportProgress(percent);
        setStepLabel(label);
      });

      setGeneratedBlob(blob);
      setIsComplete(true);
      // Trigger instant browser download
      exportService.downloadBlob(blob, bundleFilename);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while compiling your package.'
      );
    }
  };

  const handleDownloadAgain = () => {
    if (generatedBlob) {
      exportService.downloadBlob(generatedBlob, bundleFilename);
    }
  };

  const handleCloseModal = () => {
    setIsExportModalOpen(false);
  };

  const migrationState = migrationOverview?.overallState;
  const dataBundleHint = checkingMigration ? 'Checking data status…'
    : !migrationOverview ? 'Could not check data status.'
    : migrationOverview.isTrial ? 'Upgrade to include data.'
    : migrationState === 'PENDING_MAPPING' ? 'Finish dataset mapping.'
    : migrationState === 'READY_TO_TRANSFORM' ? 'Prepare CSV files first.'
    : migrationState === 'TRANSFORMING' ? 'CSV preparation in progress.'
    : migrationState === 'FAILED' ? 'CSV preparation failed.'
    : migrationState === 'DATA_PREPARED' ? 'CSV files are unavailable.'
    : 'Upload a dataset to include data.';

  const firstReviewScreenId =
    screens.find((s) => s.status === 'Completed')?.id || screens[0]?.id;

  if (isLoading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 rounded-full border-2 border-brand-600 border-t-transparent animate-spin" />
        <p className="text-xs text-slate-500 font-medium">
          Loading project export settings...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24">
      <PageHeader title="Export" />

      <ModernizationWorkflow
        workflowType={isCobol ? 'PROGRAMS' : 'SCREENS'}
        currentStep="export"
        completedSteps={
          isCobol
            ? ['upload', 'analyze', 'convert', 'validate', 'review']
            : ['upload', 'conversion', 'validation', 'result']
        }
        onStepClick={(stepId: string) => {
          if (isCobol) {
            if (stepId === 'upload') navigate(`${ROUTES.PROJECTS.UPLOAD(projectId)}?tab=programs`);
            if (stepId === 'analyze') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=analyze`);
            if (stepId === 'convert') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=convert`);
            if (stepId === 'validate') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=validate`);
            if (stepId === 'review') {
              navigate(
                firstReviewScreenId
                  ? ROUTES.PROJECTS.REVIEW(projectId, firstReviewScreenId)
                  : `${ROUTES.PROJECTS.SCREENS(projectId)}?stage=validate`,
              );
            }
            if (stepId === 'result') {
              navigate(
                firstReviewScreenId
                  ? ROUTES.PROJECTS.RESULT(projectId, firstReviewScreenId)
                  : `${ROUTES.PROJECTS.SCREENS(projectId)}?stage=validate`,
              );
            }
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          } else {
            if (stepId === 'upload') navigate(ROUTES.PROJECTS.UPLOAD(projectId));
            if (stepId === 'conversion') navigate(ROUTES.PROJECTS.SCREENS(projectId));
            if (stepId === 'result') {
              navigate(
                firstReviewScreenId
                  ? ROUTES.PROJECTS.RESULT(projectId, firstReviewScreenId)
                  : ROUTES.PROJECTS.SCREENS(projectId),
              );
            }
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          }
        }}
      />

      {/* Main Studio Grid: 2 Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (Configuration & Screen Selector) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Output Option Cards */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xs">
            <div>
              <h2 className="text-sm font-bold text-slate-700">Output format</h2>
            </div>

            <div className="divide-y divide-slate-200 border-t border-slate-200 -mx-5 -mb-5">
              {/* Option: Scaffold */}
              <div
                onClick={() => setOutputOption('scaffold')}
                className={`p-4 px-5 cursor-pointer transition-colors ${
                  outputOption === 'scaffold'
                    ? 'bg-blue-50/70'
                    : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-start space-x-3.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        outputOption === 'scaffold'
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Package className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-sm font-bold text-slate-900">
                            {isCobol ? 'Spring Boot project' : 'Full project scaffold'}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        {isCobol
                          ? 'Buildable Maven project with Spring Batch jobs.'
                          : 'Vite project with routing, Tailwind CSS and converted screens.'}
                      </p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="outputFormat"
                    checked={outputOption === 'scaffold'}
                    onChange={() => setOutputOption('scaffold')}
                    className="text-blue-600 mt-1 focus:ring-focus"
                  />
                </div>
              </div>

              {/* Option: Standalone Components */}
              <div
                onClick={() => setOutputOption('standalone')}
                className={`p-4 px-5 cursor-pointer transition-colors ${
                  outputOption === 'standalone'
                    ? 'bg-blue-50/70'
                    : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-start space-x-3.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        outputOption === 'standalone'
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {isCobol ? 'Java classes' : 'React components'}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1">
                        {isCobol
                          ? 'Jobs, tasklets and models for an existing project.'
                          : 'TSX components and index exports for an existing project.'}
                      </p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="outputFormat"
                    checked={outputOption === 'standalone'}
                    onChange={() => setOutputOption('standalone')}
                    className="text-blue-600 mt-1 focus:ring-focus"
                  />
                </div>
              </div>

              {/* Option: Storybook / Modular Suite */}
              <div
                onClick={() => setOutputOption('storybook')}
                className={`p-4 px-5 rounded-b-xl cursor-pointer transition-colors ${
                  outputOption === 'storybook'
                    ? 'bg-blue-50/70'
                    : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-start space-x-3.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        outputOption === 'storybook'
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {isCobol ? 'Spring Batch suite' : 'Storybook design system'}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1">
                        {isCobol
                          ? 'Batch jobs with database settings, execution properties and listeners.'
                          : 'Component library with Storybook configuration, stories and design tokens.'}
                      </p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="outputFormat"
                    checked={outputOption === 'storybook'}
                    onChange={() => setOutputOption('storybook')}
                    className="text-blue-600 mt-1 focus:ring-focus"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Framework Target & Customization Options */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xs">
            <h2 className="text-sm font-bold text-slate-700">Runtime</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="export-runtime" className="block text-xs font-semibold text-slate-700">
                  {isCobol ? 'Java version' : 'React version'}
                </label>
                {isCobol ? (
                  <NativeSelect
                    id="export-runtime"
                    value={frameworkTarget}
                    onChange={(e) => setFrameworkTarget(e.target.value as FrameworkTarget)}
                    wrapperClassName="block w-full"
                    className="bg-white border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 font-semibold focus:ring-2 focus:ring-focus focus:outline-none"
                  >
                    <option value="java-17">Java 17 (LTS)</option>
                    <option value="java-21">Java 21 (LTS)</option>
                  </NativeSelect>
                ) : (
                  <NativeSelect
                    id="export-runtime"
                    value={frameworkTarget}
                    onChange={(e) => setFrameworkTarget(e.target.value as FrameworkTarget)}
                    wrapperClassName="block w-full"
                    className="bg-white border border-slate-300 rounded-lg p-2.5 text-xs text-slate-900 font-semibold focus:ring-2 focus:ring-focus focus:outline-none"
                  >
                    <option value="react-19">React 19.x (Modern with Compiler)</option>
                    <option value="react-18">React 18.2.0 (Stable LTS)</option>
                  </NativeSelect>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  {isCobol ? 'Build tools' : 'Styling'}
                </span>
                <input
                  type="text"
                  disabled
                  value={
                    isCobol
                      ? 'Spring Boot 3.3.5 + Maven pom.xml (Spring Batch 5)'
                      : 'Tailwind CSS 3.4 (Pre-configured)'
                  }
                  className="w-full bg-slate-100 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-600 font-medium cursor-not-allowed"
                />
              </div>
            </div>

            {/* Additional Features Toggle */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              {isCobol ? (
                <>
                  <details className="space-y-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-700">Advanced</summary>
                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeUnitTests}
                      onChange={(e) => setIncludeUnitTests(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      Include unit tests
                    </span>
                  </label>

                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeTypeScriptStrict}
                      onChange={(e) => setIncludeTypeScriptStrict(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      Include Maven wrapper
                    </span>
                  </label>

                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeDocumentation}
                      onChange={(e) => setIncludeDocumentation(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      Include documentation
                    </span>
                  </label>
                  </details>

                  {/* Package Composition Option A vs Option B */}
                  <div className="pt-3 mt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        Bundle contents
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.PROJECTS.DATA_MIGRATION(projectId))}
                        className="text-[11px] font-semibold text-link underline cursor-pointer"
                      >
                        Open data migration
                      </button>
                    </div>

                    <label className="flex items-start space-x-2.5 p-2.5 rounded-lg border border-slate-200 cursor-pointer text-xs bg-white">
                      <input
                        type="radio"
                        name="cobolDataBundleMode"
                        checked={!includeMigratedData}
                        onChange={() => setIncludeMigratedData(false)}
                        className="mt-0.5 text-blue-600 focus:ring-focus"
                      />
                      <div>
                        <span className="font-bold text-slate-900">
                          Source + schema
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Java source and Flyway migrations.
                        </p>
                      </div>
                    </label>

                    <label
                      className={`flex items-start space-x-2.5 p-2.5 rounded-lg border text-xs ${
                        canIncludeData
                          ? 'border-slate-200 cursor-pointer bg-white'
                          : 'border-slate-200 bg-slate-50 opacity-75 cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="radio"
                        name="cobolDataBundleMode"
                        disabled={!canIncludeData}
                        aria-describedby="export-data-hint"
                        checked={includeMigratedData}
                        onChange={() => setIncludeMigratedData(true)}
                        className="mt-0.5 text-blue-600 focus:ring-focus"
                      />
                      <div>
                        <span className="font-bold text-slate-900">
                          Source + schema + data
                        </span>
                        <p id="export-data-hint" className="text-[11px] text-slate-500 mt-0.5">
                          {canIncludeData && migrationOverview.manifest
                            ? `${migrationOverview.manifest.tables.length} CSV files · ${migrationOverview.manifest.tables
                                .reduce((s, t) => s + t.preparedRecords, 0)
                                .toLocaleString()} prepared rows · import scripts`
                            : dataBundleHint}
                        </p>
                      </div>
                    </label>
                    {!migrationOverview && !checkingMigration && <button type="button" className="text-xs font-semibold text-link underline" onClick={async () => {
                      setCheckingMigration(true);
                      try {
                        setMigrationOverview(await dataMigrationService.getOverview(projectId));
                      } catch {
                        setMigrationOverview(null);
                      } finally {
                        setCheckingMigration(false);
                      }
                    }}>Retry data check</button>}
                    {migrationOverview?.isTrial && <button type="button" className="text-xs font-semibold text-link underline" onClick={() => navigate(ROUTES.BILLING.UPGRADE_ENTERPRISE)}>Upgrade plan</button>}
                  </div>
                </>
              ) : (
                <>
                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeTypeScriptStrict}
                      onChange={(e) => setIncludeTypeScriptStrict(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      TypeScript strict type-checking (`tsconfig.json` strict mode)
                    </span>
                  </label>

                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeUnitTests}
                      onChange={(e) => setIncludeUnitTests(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      Include automated unit tests (`*.test.tsx` with Vitest & RTL)
                    </span>
                  </label>

                  <label className="flex items-center space-x-2.5 cursor-pointer text-xs select-none">
                    <input
                      type="checkbox"
                      checked={includeDocumentation}
                      onChange={(e) => setIncludeDocumentation(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-focus"
                    />
                    <span className="text-slate-800 font-medium">
                      Include Quickstart documentation (`README.md`)
                    </span>
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Included Screens Checklist */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs">
            <ExportScreenSelector
              screens={screens}
              selectedScreenIds={selectedScreenIds}
              onToggleScreen={handleToggleScreen}
              onSelectAllConverted={handleSelectAllConverted}
              onDeselectAll={handleDeselectAll}
              isCobol={isCobol}
            />
          </div>
        </div>

        {/* Right Column (Live File Tree Preview & Bundle Summary) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Bundle Metrics Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-700">Bundle details</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/70 rounded-lg py-3 text-center">
              <div className="px-3 py-1">
                <p className="text-[11px] uppercase font-bold text-slate-600">
                  {isCobol ? 'Programs' : 'Screens'}
                </p>
                <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                  {metrics.selectedScreensCount}
                </p>
              </div>

              <div className="px-3 py-1">
                <p className="text-[11px] uppercase font-bold text-slate-600">
                  Generated LOC
                </p>
                <p className="text-lg font-extrabold text-blue-600 font-mono mt-0.5">
                  {metrics.totalLoc}
                </p>
              </div>

              <div className="px-3 py-1">
                <p className="text-[11px] uppercase font-bold text-slate-600">
                  Est. Size
                </p>
                <p className="text-lg font-extrabold text-slate-900 font-mono mt-0.5">
                  {metrics.estimatedSizeKb > 1024
                    ? `${(metrics.estimatedSizeKb / 1024).toFixed(1)} MB`
                    : `${metrics.estimatedSizeKb} KB`}
                </p>
              </div>
            </div>

            <div className="text-xs text-slate-500 space-y-1.5 pt-2 border-t border-slate-100">
              <div className="flex justify-between">
                <span>Total Generated Files:</span>
                <strong className="text-slate-800 font-mono">
                  {metrics.totalFiles} files
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Output Format:</span>
                <strong className="text-slate-800 capitalize">
                  {isCobol
                    ? outputOption === 'scaffold'
                      ? 'Maven Spring Boot Scaffold'
                      : outputOption === 'standalone'
                      ? 'Standalone Java Classes'
                      : 'Spring Batch Suite'
                    : outputOption}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Runtime Target:</span>
                <strong className="text-slate-800">
                  {isCobol
                    ? frameworkTarget === 'java-21'
                      ? 'Java 21 + Spring Boot 3.3 (Maven)'
                      : 'Java 17 + Spring Boot 3.3 (Maven)'
                    : frameworkTarget === 'react-19'
                    ? 'React 19'
                    : 'React 18'}
                </strong>
              </div>
            </div>
          </div>

          {/* Ready-to-Run Build & Export Mode */}
          {buildStatus?.readyToRunEnabled !== false && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    {isBuildInProgress ? (
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                    ) : buildStatus?.uiStatus === 'ARTIFACT_READY' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : buildStatus?.uiStatus === 'BUILD_FAILED' ? (
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                    ) : (
                      <Hammer className="w-4 h-4 text-[#244A70]" />
                    )}
                    <h3 className="text-sm font-bold text-slate-900">Ready-to-Run Build & Artifact Reuse</h3>
                    {buildStatus?.uiStatus === 'ARTIFACT_READY' && (
                      <Badge variant="success">Artifact Ready</Badge>
                    )}
                    {buildStatus?.uiStatus === 'ARTIFACT_OUTDATED' && (
                      <Badge variant="warning">Artifact Outdated</Badge>
                    )}
                    {(buildStatus?.uiStatus === 'QUEUED' || buildStatus?.uiStatus === 'BUILDING') && (
                      <Badge variant="info">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {buildStatus.uiStatus === 'QUEUED' ? 'Queued' : 'Building...'}
                        {buildElapsedMs !== null && (
                          <span className="font-mono tabular-nums">{formatElapsed(buildElapsedMs)}</span>
                        )}
                      </Badge>
                    )}
                    {buildStatus?.uiStatus === 'BUILD_FAILED' && (
                      <Badge variant="danger">Build Failed</Badge>
                    )}
                    {(!buildStatus || buildStatus.uiStatus === 'BUILD_NOT_EXECUTED') && (
                      <Badge variant="neutral">Build Not Executed</Badge>
                    )}
                    {buildStatus?.uiStatus === 'CANCELLED' && (
                      <Badge variant="neutral">Cancelled</Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 mt-1 text-pretty">
                    {buildStatus?.uiStatus === 'ARTIFACT_READY'
                      ? `Pre-built artifact verified (${buildStatus.artifact?.sizeBytes ? `${(buildStatus.artifact.sizeBytes / (1024 * 1024)).toFixed(2)} MB` : 'ready'}). Ready-to-Run ZIP skips recompilation.`
                      : buildStatus?.uiStatus === 'ARTIFACT_OUTDATED'
                        ? 'Source or configuration changed since the last build. Rebuild to refresh the Ready-to-Run artifact.'
                        : buildStatus?.uiStatus === 'QUEUED'
                          ? 'Waiting for a build worker on ALSM. Compilation starts automatically.'
                          : buildStatus?.uiStatus === 'BUILDING'
                            ? 'ALSM is compiling and packaging the application on the server.'
                            : buildStatus?.uiStatus === 'BUILD_FAILED'
                              ? 'The last build failed. Check the error and logs below, then rebuild.'
                              : 'Optional: compile the runnable JAR or React dist bundle on ALSM before exporting.'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(buildStatus?.uiStatus === 'QUEUED' || buildStatus?.uiStatus === 'BUILDING') ? (
                    <Button
                      variant="outline"
                      onClick={handleCancelBuild}
                      disabled={isBuildActionLoading}
                      className="text-xs font-semibold text-rose-600 border-rose-200 hover:bg-rose-50 space-x-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel Build</span>
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={handleTriggerBuild}
                      disabled={
                        isBuildActionLoading ||
                        selectedScreenIds.length === 0 ||
                        (isCobol && !frameworkTarget) ||
                        buildStatus?.supported === false
                      }
                      className="text-xs font-semibold space-x-1.5"
                    >
                      {isBuildActionLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : buildStatus?.uiStatus === 'ARTIFACT_READY' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Hammer className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {buildStatus?.uiStatus === 'ARTIFACT_OUTDATED' || buildStatus?.uiStatus === 'BUILD_FAILED'
                          ? 'Rebuild Application'
                          : buildStatus?.uiStatus === 'ARTIFACT_READY'
                            ? 'Verify / Reuse Artifact'
                            : 'Build Application'}
                      </span>
                    </Button>
                  )}
                </div>
              </div>

              {isBuildInProgress && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 space-y-3" role="status" aria-live="polite">
                  <ol className="flex items-center gap-2 text-[11px] font-semibold">
                    {[
                      { key: 'QUEUED', label: 'Queued' },
                      { key: 'BUILDING', label: isCobol ? 'Compiling (Maven)' : 'Building (npm)' },
                      { key: 'READY', label: 'Artifact ready' },
                    ].map((step, idx, all) => {
                      const currentIdx = buildStatus?.uiStatus === 'QUEUED' ? 0 : 1;
                      const state = idx < currentIdx ? 'done' : idx === currentIdx ? 'active' : 'todo';
                      return (
                        <li key={step.key} className="flex items-center gap-2">
                          <span
                            className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 border ${
                              state === 'active'
                                ? 'bg-primary text-primary-foreground border-primary'
                                : state === 'done'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-slate-400 border-slate-200'
                            }`}
                          >
                            {state === 'active' ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : state === 'done' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <span className="w-3 text-center">{idx + 1}</span>
                            )}
                            {step.label}
                          </span>
                          {idx < all.length - 1 && <span className="w-4 h-px bg-slate-300" />}
                        </li>
                      );
                    })}
                  </ol>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
                    <div className="h-full w-1/3 rounded-full bg-blue-600 animate-[alsm-build-progress_1.4s_ease-in-out_infinite]" />
                  </div>
                  <style>{`@keyframes alsm-build-progress { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      Elapsed:{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {buildElapsedMs !== null ? formatElapsed(buildElapsedMs) : '--:--'}
                      </span>
                      {isCobol && <span className="text-slate-500"> · usually 1–5 minutes for large projects</span>}
                    </span>
                    <span className="text-slate-500">Status refreshes every 2 seconds</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Keep the options above unchanged while building: any change makes this artifact outdated.
                    {includeUnitTests && ' Unit tests are enabled, which makes the build noticeably slower.'}
                  </p>
                </div>
              )}

              {buildStatus?.uiStatus === 'ARTIFACT_READY' && buildStatus.artifact && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-900 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <span className="block text-emerald-700">Artifact</span>
                    <span className="font-semibold">
                      {buildStatus.artifact.artifactType === 'JAVA_JAR' ? 'application.jar' : 'dist bundle'}
                      {buildStatus.artifact.sizeBytes
                        ? ` · ${(buildStatus.artifact.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                        : ''}
                    </span>
                  </div>
                  <div>
                    <span className="block text-emerald-700">Build time</span>
                    <span className="font-semibold font-mono tabular-nums">
                      {buildStatus.artifact.durationMs ? formatElapsed(buildStatus.artifact.durationMs) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-emerald-700">Completed</span>
                    <span className="font-semibold">
                      {buildStatus.artifact.completedAt
                        ? new Date(buildStatus.artifact.completedAt).toLocaleString()
                        : '—'}
                    </span>
                  </div>
                  <p className="sm:col-span-3 text-emerald-800">
                    Select <strong>Ready-to-Run Export</strong> below, then Generate &amp; Download Bundle.
                  </p>
                </div>
              )}

              {!isCobol && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Public API Base URL (VITE_API_BASE_URL, optional)
                  </label>
                  <input
                    type="text"
                    value={publicApiBaseUrl}
                    onChange={(e) => setPublicApiBaseUrl(e.target.value)}
                    placeholder="http://localhost:3000/api/v1"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-focus/30"
                  />
                </div>
              )}

              {(buildError || buildStatus?.artifact?.failureReason) && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{buildError || buildStatus?.artifact?.failureReason}</p>
                    <p className="text-[11px] text-rose-600 mt-0.5">
                      You can still export Source Code below while resolving build issues.
                    </p>
                  </div>
                </div>
              )}

              {buildStatus?.artifact?.buildLogs && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowBuildLogs((v) => !v)}
                    className="text-[11px] font-semibold text-link hover:underline"
                  >
                    {showBuildLogs ? 'Hide Build Logs' : 'View Build Logs'}
                  </button>
                  {showBuildLogs && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] font-mono text-slate-100 whitespace-pre-wrap">
                      {buildStatus.artifact.buildLogs}
                    </pre>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                    exportMode === 'source'
                      ? 'border-[#244A70] bg-slate-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="exportMode"
                    value="source"
                    checked={exportMode === 'source'}
                    onChange={() => setExportMode('source')}
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-slate-900">Source code</p>
                    <p className="text-slate-500 mt-0.5">
                      Build locally with {isCobol ? 'Maven' : 'npm'}.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                    !buildReady
                      ? 'border-slate-200 bg-slate-50/70 cursor-not-allowed'
                      : exportMode === 'ready-to-run'
                        ? 'border-[#244A70] bg-slate-50 cursor-pointer'
                        : 'border-slate-200 hover:border-slate-300 cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="exportMode"
                    value="ready-to-run"
                    disabled={!buildReady}
                    aria-describedby="export-build-hint"
                    checked={exportMode === 'ready-to-run'}
                    onChange={() => setExportMode('ready-to-run')}
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <p className={`font-bold ${!buildReady ? 'text-slate-600' : 'text-slate-900'}`}>Ready to run</p>
                    <p id="export-build-hint" className="text-slate-600 mt-0.5">
                      {buildReady ? `Includes source, ${isCobol ? 'built JAR' : 'built assets'} and Docker Compose.`
                        : checkingBuild ? 'Checking build status…'
                        : isBuildInProgress ? 'Build in progress.'
                        : buildStatus?.uiStatus === 'ARTIFACT_OUTDATED' ? 'Settings changed. Rebuild to continue.'
                        : 'Build the application to enable this export.'}
                    </p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* Interactive File Tree */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs">
            {isPreviewLoading ? (
              <p className="text-xs text-slate-500 py-4 text-center">Loading real conversion output…</p>
            ) : previewError ? (
              <p role="alert" className="text-xs text-slate-600 py-4 text-center">Export preview unavailable. Reopen Export to retry.</p>
            ) : (
              <ExportFileTree
                files={fileTree}
                projectName={project?.name || 'ALSM'}
              />
            )}
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar (matching the design system shown in Image 2) */}
      <div className="fixed bottom-0 left-0 lg:left-[var(--sidebar-width,15rem)] right-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 py-3.5 px-4 sm:px-6 lg:px-8 shadow-lg transition-[left] duration-300">
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center space-x-2 text-xs text-slate-600 text-center sm:text-left">
            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0"></span>
            <span>
              <strong>{metrics.selectedScreensCount}</strong>{' '}
              {isCobol ? 'programs' : 'screens'} selected •{' '}
              <strong>{metrics.totalFiles}</strong> files in bundle • Est. size:{' '}
              <strong className="font-mono text-slate-800">
                {metrics.estimatedSizeKb > 1024
                  ? `${(metrics.estimatedSizeKb / 1024).toFixed(1)} MB`
                  : `${metrics.estimatedSizeKb} KB`}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2 sm:gap-3 shrink-0">
            {exportBlocker && <span id="export-blocker" className="text-xs text-slate-600">{exportBlocker}</span>}
            <Button
              onClick={handleStartExport}
              disabled={Boolean(exportBlocker)}
              aria-describedby={exportBlocker ? 'export-blocker' : undefined}
              className="space-x-1.5 text-xs font-semibold px-5"
            >
              <Download className="w-4 h-4" />
              <span>Download ZIP</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Export Progress / Success Modal */}
      <ExportProgressModal
        isOpen={isExportModalOpen}
        progressPercent={exportProgress}
        currentStepLabel={stepLabel}
        isComplete={isComplete}
        error={exportError}
        bundleFilename={bundleFilename}
        bundleSizeKb={metrics.estimatedSizeKb}
        screensCount={metrics.selectedScreensCount}
        onDownloadAgain={handleDownloadAgain}
        onClose={handleCloseModal}
        onBackToWorkspace={() =>
          navigate(
            isCobol
              ? `${ROUTES.PROJECTS.SCREENS(projectId)}?stage=${(getSavedCobolStage(projectId) || 'VALIDATE').toLowerCase()}`
              : ROUTES.PROJECTS.SCREENS(projectId),
          )
        }
        onRetry={handleStartExport}
        isCobol={isCobol}
      />
    </div>
  );
};

export const ExportCodePage: React.FC = () => (
  <EnsureQueryClient>
    <ExportCodeContent />
  </EnsureQueryClient>
);

export default ExportCodePage;
