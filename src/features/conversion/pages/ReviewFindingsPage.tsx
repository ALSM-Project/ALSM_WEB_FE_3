import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock3,
  Download,
  FileCode,
  History,
  LoaderCircle,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { ApiError } from '@/services/api/apiError';
import { ROUTES } from '@/shared/constants/routes';
import { Button } from '@/shared/ui/Button';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { StatusBadge } from '@/shared/ui/Badge';
import { useConversionJob } from '../queries/useConversionJob';
import { useConversionResult } from '../queries/useConversionResult';
import {
  useTriggerAiValidation,
  useReviewValidationFinding,
  useApplyAiFix,
  useValidationFindings,
  useValidationRun,
  useValidationRuns,
} from '../queries/useValidation';
import {
  ValidationFindingStatus,
  ValidationRunStatus,
  type HumanReviewTargetStatus,
  type ValidationFinding,
} from '../types/validation';
import { FindingCard } from '../components/FindingCard';
import { ProgramSwitcher } from '../components/ProgramSwitcher';
import { CodeViewer } from '../components/CodeViewer';
import { NotApplicableModal } from '../components/NotApplicableModal';
import { conversionService } from '../services/conversion.service';
import { projectService } from '@/features/projects/services/project.service';
import { resolveWorkspace } from '@/features/projects/utils/conversionTypeResolver';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import type { Project } from '@/features/projects/types/project';
import type { LegacyScreen } from '@/features/screens/types/screen';
import { EnsureQueryClient } from '@/shared/ui/EnsureQueryClient';
import {
  deriveReviewOperationState,
  deriveReviewFindingsPageState,
  findResultFileForLocation,
  selectLatestValidationRun,
} from './reviewFindingsState';
import { isDisplayableCodeFile } from '../utils/screenGenerator';

const CONVERSION_STATUS_MESSAGES = {
  QUEUED: 'Conversion is still in progress. AI validation will be available after it completes.',
  PROCESSING:
    'Conversion is still in progress. AI validation will be available after it completes.',
  FAILED: 'The conversion failed and is not eligible for AI validation.',
  DEAD: 'The conversion could not be completed and is not eligible for AI validation.',
  CANCELLED: 'The conversion was cancelled and is not eligible for AI validation.',
  COMPLETED: '',
} as const;

function triggerErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) return 'AI validation could not be started. Please try again.';
  const messages: Record<number, string> = {
    400: 'Conversion is not eligible for AI validation.',
    403: 'You do not have permission to run validation.',
    404: 'Conversion or project could not be found.',
    503: 'AI validation is currently unavailable.',
  };
  return messages[error.status] ?? 'AI validation could not be started. Please try again.';
}

function reviewErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) return 'The review decision could not be saved. Please try again.';
  const messages: Record<number, string> = {
    400: 'This review transition is no longer valid. The latest finding state has been reloaded.',
    403: 'You do not have permission to review this finding.',
    404: 'The validation finding could not be found.',
    409: 'This finding was updated by another reviewer. The latest state has been reloaded.',
  };
  return messages[error.status] ?? 'The review decision could not be saved. Please try again.';
}

function StatePanel({
  icon,
  title,
  children,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600">
        {icon}
      </div>
      <h2 className="text-base font-bold text-slate-900">{title}</h2>
      <div className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-slate-600">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const ReviewFindingsContent: React.FC = () => {
  const { projectId = '', screenId = '' } = useParams();
  const navigate = useNavigate();

  const [screen, setScreen] = useState<LegacyScreen | null>(null);
  const [project, setProject] = useState<Project | null>(null);

  React.useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    projectService
      .getProjectById(projectId)
      .then((p) => {
        if (!cancelled) setProject(p);
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  React.useEffect(() => {
    if (!screenId) return;
    let cancelled = false;
    conversionService.getScreenById(screenId).then((screenData) => {
      if (cancelled) return;
      setScreen(screenData);
    });
    return () => {
      cancelled = true;
    };
  }, [screenId]);

  const [legacySource, setLegacySource] = useState<{ name: string; content: string; linesOfCode: number } | null>(null);

  React.useEffect(() => {
    if (!screenId) return;
    let cancelled = false;
    conversionService.getScreenSource(screenId).then((src) => {
      if (!cancelled && src && src.content) {
        setLegacySource(src);
      }
    });
    return () => { cancelled = true; };
  }, [screenId]);

  const isCobolInit = isCobolProjectSync(projectId);
  const isCobol = Boolean(
    isCobolInit ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    resolveWorkspace(project?.conversionType) === 'PROGRAMS' ||
    project?.name?.toLowerCase().includes('cobol') ||
    screen?.sourceType === 'COBOL' ||
    screen?.name?.toLowerCase().endsWith('.cbl') ||
    screen?.name?.toLowerCase().endsWith('.cob')
  );
  const mappingRoute = isCobol
    ? ROUTES.PROJECTS.METHOD_MAPPING(projectId, screenId)
    : ROUTES.PROJECTS.MAPPING(projectId, screenId);
  const conversionQuery = useConversionJob(projectId, screenId);
  const conversion = conversionQuery.data;
  const conversionCompleted = conversion?.status === 'COMPLETED';
  const conversionResultQuery = useConversionResult(
    conversion?.id,
    Boolean(conversionCompleted && conversion?.resultReference),
  );
  const runsQuery = useValidationRuns(projectId, conversion?.id, conversionCompleted);
  const triggerValidation = useTriggerAiValidation(projectId, conversion?.id);

  const latestListedRun = useMemo(
    () => selectLatestValidationRun(runsQuery.data ?? []),
    [runsQuery.data],
  );
  const selectedRun = triggerValidation.data ?? latestListedRun;
  const runQuery = useValidationRun(projectId, selectedRun?.id, Boolean(selectedRun));
  const currentRun = runQuery.data ?? selectedRun;
  const completedRun = currentRun?.status === ValidationRunStatus.COMPLETED;
  const findingsQuery = useValidationFindings(projectId, currentRun?.id, completedRun);
  const reviewFinding = useReviewValidationFinding(projectId, currentRun?.id);
  const applyAiFix = useApplyAiFix(projectId, currentRun?.id);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [selectedGeneratedFilePath, setSelectedGeneratedFilePath] = useState<string | null>(null);
  const [notApplicableFinding, setNotApplicableFinding] = useState<ValidationFinding | null>(null);

  const pageState = deriveReviewFindingsPageState({
    conversion,
    conversionLoading: conversionQuery.isLoading,
    validationRunsLoading: runsQuery.isLoading,
    validationRun: currentRun,
    findings: findingsQuery.data,
    findingsLoading: findingsQuery.isLoading,
  });
  const findings = findingsQuery.data ?? [];
  const reviewedCount = findings.filter(
    (finding) => finding.status !== ValidationFindingStatus.PENDING,
  ).length;
  const validationActive =
    currentRun?.status === ValidationRunStatus.QUEUED ||
    currentRun?.status === ValidationRunStatus.PROCESSING;
  const reviewConflict = reviewFinding.error instanceof ApiError && reviewFinding.error.status === 409;
  const reviewOperationState = deriveReviewOperationState(reviewFinding.isPending, reviewConflict);
  const continueDisabled = validationActive || triggerValidation.isPending || reviewFinding.isPending;
  const triggerError = triggerErrorMessage(triggerValidation.error);
  const reviewError = reviewErrorMessage(reviewFinding.error);
  const selectedFinding =
    findings.find((finding) => finding.id === selectedFindingId) ?? findings[0];
  const generatedFiles = (conversionResultQuery.data?.files ?? []).filter((f) =>
    isDisplayableCodeFile(f.relativePath),
  );
  const locationGeneratedFile = findResultFileForLocation(
    generatedFiles,
    selectedFinding?.targetLocation,
  );
  const manuallySelectedGeneratedFile = generatedFiles.find(
    (file) => file.relativePath === selectedGeneratedFilePath,
  );
  const selectedGeneratedFile =
    manuallySelectedGeneratedFile ?? locationGeneratedFile ?? generatedFiles[0];
  const locationMatchesSelectedFile =
    Boolean(locationGeneratedFile) &&
    locationGeneratedFile?.relativePath === selectedGeneratedFile?.relativePath;

  const submitReview = (finding: ValidationFinding, status: HumanReviewTargetStatus) => {
    reviewFinding.mutate({ findingId: finding.id, input: { status } });
  };

  const handleAcceptAiFix = (finding: ValidationFinding) => {
    applyAiFix.mutate(finding.id, {
      onSuccess: () => {
        conversionResultQuery.refetch();
      },
    });
  };

  const submitNotApplicable = (reason: string) => {
    if (!notApplicableFinding) return;
    reviewFinding.mutate(
      {
        findingId: notApplicableFinding.id,
        input: { status: ValidationFindingStatus.NOT_APPLICABLE, reviewNote: reason },
      },
      { onSuccess: () => setNotApplicableFinding(null) },
    );
  };

  const runValidationButton = (label: string) => {
    const isRunning = triggerValidation.isPending || validationActive;
    return (
      <Button
        type="button"
        onClick={() => triggerValidation.mutate()}
        disabled={!conversionCompleted || isRunning}
        className="space-x-1.5 text-xs font-medium rounded-full bg-white border border-[#D7E2F0] text-[#0B2B5B] hover:bg-[#F0F6FF] hover:border-[#B8D0EB] active:bg-[#E5EFFF] shadow-none disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-all"
      >
        {isRunning ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#0B2B5B]" />
        ) : (
          <RotateCcw className="h-3.5 w-3.5 text-[#0B2B5B]" />
        )}
        <span>{isRunning ? 'Re-running AI…' : label}</span>
      </Button>
    );
  };

  const renderState = () => {
    if (runsQuery.isError || runQuery.isError || findingsQuery.isError) {
      return (
        <StatePanel icon={<AlertCircle className="h-5 w-5" />} title="Validation data unavailable">
          The latest validation state could not be loaded. Refresh the page to try again.
        </StatePanel>
      );
    }

    switch (pageState) {
      case 'LOADING_CONVERSION':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" />}
            title="Loading conversion"
          >
            Resolving the latest conversion for this screen.
          </StatePanel>
        );
      case 'NO_CONVERSION':
        return (
          <StatePanel icon={<AlertCircle className="h-5 w-5" />} title="No conversion available">
            Run a conversion for this screen before starting AI validation.
          </StatePanel>
        );
      case 'CONVERSION_NOT_READY':
        return (
          <StatePanel
            icon={<Clock3 className="h-5 w-5" />}
            title={
              conversion?.status === 'QUEUED' || conversion?.status === 'PROCESSING'
                ? 'Conversion is still in progress'
                : 'Conversion unavailable'
            }
          >
            {conversion ? CONVERSION_STATUS_MESSAGES[conversion.status] : ''}
          </StatePanel>
        );
      case 'LOADING_VALIDATION':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" />}
            title="Loading validation history"
          >
            Checking for validation runs associated with this conversion.
          </StatePanel>
        );
      case 'NO_VALIDATION_RUN':
        return (
          <StatePanel
            icon={<Bot className="h-5 w-5" />}
            title="AI Validation has not been run for this conversion"
            action={runValidationButton('Run AI Validation')}
          >
            Start an asynchronous AI-assisted semantic comparison when you are ready.
            {triggerError && (
              <p className="mt-3 font-semibold text-rose-700" role="alert">
                {triggerError}
              </p>
            )}
          </StatePanel>
        );
      case 'VALIDATION_QUEUED':
        return (
          <StatePanel icon={<Clock3 className="h-5 w-5" />} title="Status: Queued">
            The validation request is waiting to be processed.
          </StatePanel>
        );
      case 'VALIDATION_PROCESSING':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" />}
            title="Status: Processing"
          >
            AI-assisted semantic comparison is in progress.
          </StatePanel>
        );
      case 'LOADING_FINDINGS':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" />}
            title="Loading findings"
          >
            Loading the persisted findings for this validation run.
          </StatePanel>
        );
      case 'VALIDATION_COMPLETED_EMPTY':
        return (
          <StatePanel
            icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
            title="AI validation completed"
            action={runValidationButton('Re-run AI Validation')}
          >
            <p>No semantic findings were detected in this validation run.</p>
            <p className="mt-2 font-medium text-slate-700">
              AI validation does not guarantee semantic equivalence. If you modified the screen code, click Re-run AI Validation to analyze your changes.
            </p>
            {triggerError && (
              <p className="mt-3 font-semibold text-rose-700" role="alert">
                {triggerError}
              </p>
            )}
          </StatePanel>
        );
      case 'VALIDATION_FAILED':
        return (
          <StatePanel
            icon={<AlertCircle className="h-5 w-5" />}
            title="AI validation failed"
            action={runValidationButton('Run Validation Again')}
          >
            <p>{currentRun?.failureMessage ?? 'The validation run could not be completed.'}</p>
            {currentRun?.failureCode && (
              <p className="mt-2 font-mono text-xs text-slate-500">{currentRun.failureCode}</p>
            )}
            {triggerError && (
              <p className="mt-3 font-semibold text-rose-700" role="alert">
                {triggerError}
              </p>
            )}
          </StatePanel>
        );
      case 'VALIDATION_COMPLETED_WITH_FINDINGS':
        return (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Validation Finding Summary</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {reviewedCount} of {findings.length} findings reviewed
                  </p>
                </div>
                <StatusBadge status="Completed" />
              </div>
              {reviewOperationState === 'REVIEW_MUTATING' && (
                <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-700" role="status">
                  Saving review decision…
                </p>
              )}
              {reviewError && (
                <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700" role="alert">
                  {reviewError}
                </p>
              )}
              <div className="space-y-3">
                {findings.map((finding) => (
                  <FindingCard
                    key={finding.id}
                    finding={finding}
                    isSelected={finding.id === selectedFinding?.id}
                    isSubmitting={reviewFinding.isPending}
                    isFixing={applyAiFix.isPending && (applyAiFix.variables as string) === finding.id}
                    onSelect={() => {
                      setSelectedFindingId(finding.id);
                      setSelectedGeneratedFilePath(null);
                    }}
                    onReview={submitReview}
                    onMarkNotApplicable={setNotApplicableFinding}
                    onAcceptAiFix={handleAcceptAiFix}
                  />
                ))}
              </div>
            </div>

            <aside className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FileCode className="h-4 w-4 text-brand-600" />
                  Code context
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Locations come from the persisted finding. No code snippets are fabricated.
                </p>
              </div>

              <div className="space-y-2 border-b border-slate-200 pb-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Original legacy source
                  </p>
                  {legacySource?.linesOfCode ? (
                    <span className="text-xs font-mono text-slate-600 font-medium">
                      {legacySource.linesOfCode} lines
                    </span>
                  ) : null}
                </div>
                {legacySource?.content ? (
                  <div className="max-h-[340px] overflow-hidden rounded-xl">
                    <CodeViewer
                      code={legacySource.content}
                      filename={legacySource.name || screen?.name || 'legacy-source.cbl'}
                      language="cobol"
                      highlightStartLine={selectedFinding?.sourceLocation?.startLine}
                      highlightEndLine={selectedFinding?.sourceLocation?.endLine}
                    />
                  </div>
                ) : (
                  <>
                    <p className="mt-2 text-sm font-semibold text-slate-800">Source preview unavailable</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      No authorized source-file read endpoint is available. Use the source file and line
                      metadata shown on the finding.
                    </p>
                  </>
                )}
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Generated code
                </p>
                {generatedFiles.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {generatedFiles.map((file) => (
                      <button
                        key={file.relativePath}
                        type="button"
                        onClick={() => setSelectedGeneratedFilePath(file.relativePath)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-mono ${
                          file.relativePath === selectedGeneratedFile?.relativePath
                            ? 'border-brand-300 bg-brand-50 font-semibold text-brand-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {file.relativePath}
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-3">
                  {conversionResultQuery.isLoading ? (
                    <p className="rounded-lg border border-slate-200 p-4 text-sm text-slate-500">
                      Loading generated code…
                    </p>
                  ) : selectedGeneratedFile ? (
                    <CodeViewer
                      code={
                        (selectedGeneratedFile.relativePath.toLowerCase().endsWith('.tsx') &&
                         localStorage.getItem(`alsm_custom_code_${projectId}_${screenId}`)) ||
                        selectedGeneratedFile.content
                      }
                      filename={selectedGeneratedFile.relativePath}
                      language={selectedGeneratedFile.relativePath.toLowerCase().endsWith('.tsx') ? 'tsx' : 'java'}
                      highlightStartLine={
                        locationMatchesSelectedFile
                          ? selectedFinding?.targetLocation?.startLine
                          : undefined
                      }
                      highlightEndLine={
                        locationMatchesSelectedFile
                          ? selectedFinding?.targetLocation?.endLine
                          : undefined
                      }
                    />
                  ) : (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
                      Generated code preview is unavailable for this conversion.
                    </p>
                  )}
                </div>
              </div>
            </aside>
          </div>
        );
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-5rem)] flex-col space-y-6 bg-slate-50/30 pb-24">
      <ModernizationWorkflow
        workflowType={isCobol ? 'PROGRAMS' : 'SCREENS'}
        currentStep={isCobol ? 'review' : 'validation'}
        completedSteps={isCobol ? ['upload', 'analyze', 'convert', 'validate'] : ['upload', 'conversion']}
        onStepClick={(stepId) => {
          if (isCobol) {
            if (stepId === 'upload') navigate(`${ROUTES.PROJECTS.UPLOAD(projectId)}?tab=programs`);
            if (stepId === 'analyze') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=analyze`);
            if (stepId === 'convert') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=convert`);
            if (stepId === 'validate') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=validate`);
            if (stepId === 'review' || stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(projectId, screenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          } else {
            if (stepId === 'upload') navigate(ROUTES.PROJECTS.UPLOAD(projectId));
            if (stepId === 'conversion') navigate(ROUTES.PROJECTS.CONVERT(projectId, screenId));
            if (stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(projectId, screenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          }
        }}
      />

      <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {isCobol ? 'Transpilation Review & Findings' : 'Validation & Human Review'}
              </h1>

              <ProgramSwitcher
                projectId={projectId}
                currentScreenId={screenId}
                currentScreenName={screen?.name}
                targetMode="review"
              />


            </div>
            <p className="mt-2 text-sm text-slate-600">
              {isCobol
                ? 'Review generated Spring Boot classes, method mappings, and transpiler findings.'
                : 'AI-generated findings are advisory. Final review decisions are made by human reviewers.'}
            </p>
          </div>
          <div className="flex items-center space-x-2">
            {isCobol && (
              <Button
                variant="outline"
                onClick={() => navigate(ROUTES.PROJECTS.RESULT(projectId, screenId))}
                className="space-x-1.5 text-xs font-semibold rounded-full border-[#0652CC] text-[#0652CC] hover:bg-[#F0F6FF]"
              >
                <FileCode className="h-3.5 w-3.5" />
                <span>View Generated Java Code</span>
              </Button>
            )}
            {conversionCompleted && currentRun && (
              <Button
                type="button"
                onClick={() => triggerValidation.mutate()}
                disabled={validationActive || triggerValidation.isPending}
                className="space-x-1.5 text-xs font-medium rounded-full bg-white border border-[#D7E2F0] text-[#0B2B5B] hover:bg-[#F0F6FF] hover:border-[#B8D0EB] active:bg-[#E5EFFF] shadow-none disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-all"
              >
                {validationActive || triggerValidation.isPending ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#0B2B5B]" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5 text-[#0B2B5B]" />
                )}
                <span>
                  {validationActive || triggerValidation.isPending
                    ? 'Re-running AI…'
                    : 'Re-run AI Validation'}
                </span>
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
              className="space-x-1.5 text-xs font-medium rounded-full border-[#D7E2F0] text-[#0B2B5B] hover:bg-[#F0F6FF] shadow-none"
            >
              <History className="h-3.5 w-3.5 text-slate-500" />
              <span>Version History</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate(mappingRoute)}
              className="space-x-1.5 text-xs font-medium rounded-full border-[#D7E2F0] text-[#0B2B5B] hover:bg-[#F0F6FF] shadow-none"
            >
              <Sliders className="h-3.5 w-3.5 text-brand-600" />
              <span>{isCobol ? 'Edit Method Mapping' : 'Edit Mapping & Code'}</span>
            </Button>
          </div>
        </div>
      </header>

      {renderState()}

      {notApplicableFinding && (
        <NotApplicableModal
          findingTitle={notApplicableFinding.title}
          onClose={() => setNotApplicableFinding(null)}
          onConfirm={submitNotApplicable}
          isSubmitting={reviewFinding.isPending}
          errorMessage={reviewError}
        />
      )}

      <div style={{ left: 'var(--sidebar-width, 15rem)' }} className="fixed bottom-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur px-6 lg:px-8 py-4 shadow-2xl transition-[left] duration-300">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{reviewedCount} of {findings.length} findings reviewed</span>
            <span className="text-slate-400">Review decisions are saved automatically.</span>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
              className="space-x-1.5 text-xs font-medium rounded-full border-[#D7E2F0] text-[#0B2B5B] hover:bg-[#F0F6FF] shadow-none"
            >
              <History className="h-3.5 w-3.5 text-slate-500" />
              <span>Version History</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate(mappingRoute)}
              className="space-x-1.5 text-xs"
            >
              <Sliders className="h-3.5 w-3.5 text-brand-600" />
              <span>{isCobol ? 'Edit Method Mapping' : 'Correct Mapping & Re-convert'}</span>
            </Button>
            <Button
              onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
              disabled={continueDisabled}
              className="space-x-1.5 text-xs"
            >
              <Download className="h-4 w-4" />
              <span>Finalize &amp; Export</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ReviewFindingsPage: React.FC = () => {
  return (
    <EnsureQueryClient>
      <ReviewFindingsContent />
    </EnsureQueryClient>
  );
};

export default ReviewFindingsPage;
