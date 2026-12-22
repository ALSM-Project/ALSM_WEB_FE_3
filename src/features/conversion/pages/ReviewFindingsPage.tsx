import React, { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CircleCheck,
  CircleX,
  Clock,
  Columns2,
  Download,
  FileCode,
  GitBranch,
  GitMerge,
  History,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  RotateCcw,
  ScanSearch,
  TriangleAlert,
  Workflow,
} from 'lucide-react';
import { CobolJavaValidationIllustration } from '../components/CobolJavaValidationIllustration';
import { ApiError } from '@/services/api/apiError';
import { ROUTES } from '@/shared/constants/routes';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { StatusBadge } from '@/shared/ui/Badge';
import { useConversionJob } from '../queries/useConversionJob';
import { useConversionResult } from '../queries/useConversionResult';
import {
  useTriggerAiValidation,
  useReviewValidationFinding,
  useValidationFindings,
  useValidationRun,
  useValidationRuns,
} from '../queries/useValidation';
import { AiSuggestedFixModal } from '../components/AiSuggestedFixModal';
import {
  ValidationFindingStatus,
  ValidationRunStatus,
  type HumanReviewTargetStatus,
  type ValidationFinding,
} from '../types/validation';
import { FindingCard } from '../components/FindingCard';
import { ProgramSwitcher } from '../components/ProgramSwitcher';
import { ProjectValidationSummary } from '../components/ProjectValidationSummary';
import { CodeViewer } from '../components/CodeViewer';
import { CodeContextModal, type GeneratedCodeFile } from '../components/CodeContextModal';
import { NotApplicableModal } from '../components/NotApplicableModal';
import { extractCodeSnippet, formatLineRange } from '../utils/codeSnippet';
import { conversionService } from '../services/conversion.service';
import { Pagination } from '@/shared/ui/Pagination';
import { projectService } from '@/features/projects/services/project.service';
import { resolveWorkspace } from '@/features/projects/utils/conversionTypeResolver';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import { getSavedCobolStage, saveCobolStage } from '@/features/screens/utils/cobolStage';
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
    <div className="rounded-xl border border-[#E2E8F0] bg-white px-6 py-12 text-center shadow-xs">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF1F6] text-[#21476D]">
        {icon}
      </div>
      <h2 className="text-base font-bold text-[#0F172A]">{title}</h2>
      <div className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-[#64748B]">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const VALIDATION_CAPABILITIES = [
  { label: 'Business logic', Icon: GitBranch },
  { label: 'Data flow', Icon: Workflow },
  { label: 'Edge cases', Icon: ListChecks },
] as const;

function ValidationEmptyState({
  action,
  triggerError,
}: {
  action: React.ReactNode;
  triggerError: string | null;
}) {
  return (
    <section
      aria-label="AI validation"
      className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs"
    >
      <div className="flex flex-col items-center px-6 py-8 text-center">
        <CobolJavaValidationIllustration className="mb-5" />

        <h2 className="text-base font-semibold text-[#0F172A]">Review AI findings</h2>

        <div className="mt-4 flex justify-center">{action}</div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
          <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" /> Read-only scan
        </p>
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold">What is checked?</summary>
          <ul aria-label="Validation analysis scope" className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {VALIDATION_CAPABILITIES.map(({ label, Icon }) => (
            <li
              key={label}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A]"
            >
              <Icon className="h-4 w-4 text-[#21476D]" strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </li>
          ))}
          </ul>
        </details>

        {triggerError && (
          <p className="mt-3 text-sm font-semibold text-[#DC2626]" role="alert">
            {triggerError}
          </p>
        )}
      </div>

    </section>
  );
}

const ReviewFindingsContent: React.FC = () => {
  const { projectId = '', screenId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSummaryView = searchParams.get('view') === 'summary';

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

  React.useEffect(() => {
    if (!isCobol || !projectId) return;
    const saved = getSavedCobolStage(projectId);
    if (!saved || saved === 'ANALYZE') {
      saveCobolStage(projectId, 'VALIDATE');
    }
  }, [isCobol, projectId]);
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
  const [aiSuggestionFinding, setAiSuggestionFinding] = useState<ValidationFinding | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [findingsPage, setFindingsPage] = useState(1);
  const [findingsPageSize, setFindingsPageSize] = useState(10);
  const [selectedGeneratedFilePath, setSelectedGeneratedFilePath] = useState<string | null>(null);
  const [notApplicableFinding, setNotApplicableFinding] = useState<ValidationFinding | null>(null);
  const [codeModalOpen, setCodeModalOpen] = useState(false);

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

  const resolveGeneratedFileContent = (file: GeneratedCodeFile): string =>
    (file.relativePath.toLowerCase().endsWith('.tsx') &&
      localStorage.getItem(`alsm_custom_code_${projectId}_${screenId}`)) ||
    file.content;

  const openCodeComparison = (finding?: ValidationFinding) => {
    if (finding) {
      setSelectedFindingId(finding.id);
      setSelectedGeneratedFilePath(null);
    }
    setCodeModalOpen(true);
  };

  const submitReview = (finding: ValidationFinding, status: HumanReviewTargetStatus) => {
    reviewFinding.mutate({ findingId: finding.id, input: { status } });
  };

  const handleAcceptAiFix = (finding: ValidationFinding) => {
    setAiSuggestionFinding(finding);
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

  const runValidationButton = (label: string, variant: 'primary' | 'secondary' = 'secondary') => {
    const isRunning = triggerValidation.isPending || validationActive;
    if (variant === 'primary') {
      return (
        <Button
          type="button"
          onClick={() => triggerValidation.mutate()}
          disabled={!conversionCompleted || isRunning}
          className="h-[42px] gap-2 rounded-lg bg-[#21476D] px-5 text-sm font-semibold text-white hover:bg-[#193B5E] active:bg-primary-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus shadow-none disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
        >
          {isRunning ? (
            <LoaderCircle className="h-4 w-4 animate-spin text-current" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ScanSearch className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isRunning ? 'Running AI…' : label}</span>
        </Button>
      );
    }

    return (
      <Button
        type="button"
        onClick={() => triggerValidation.mutate()}
        disabled={!conversionCompleted || isRunning}
        className="h-9 gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#21476D] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] active:bg-brand-subtle shadow-none disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
      >
        {isRunning ? (
          <LoaderCircle className="h-4 w-4 animate-spin text-current" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <RotateCcw className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{isRunning ? 'Re-running AI…' : label}</span>
      </Button>
    );
  };

  const renderState = () => {
    if (runsQuery.isError || runQuery.isError || findingsQuery.isError) {
      return (
        <StatePanel icon={<TriangleAlert className="h-5 w-5 text-[#D97706]" strokeWidth={1.75} />} title="Validation data unavailable">
          The latest validation state could not be loaded. Refresh the page to try again.
        </StatePanel>
      );
    }

    switch (pageState) {
      case 'LOADING_CONVERSION':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" strokeWidth={1.75} />}
            title="Loading conversion"
          >
            Resolving the latest conversion for this screen.
          </StatePanel>
        );
      case 'NO_CONVERSION':
        return (
          <StatePanel icon={<TriangleAlert className="h-5 w-5 text-[#D97706]" strokeWidth={1.75} />} title="No conversion available">
            Run a conversion for this screen before starting AI validation.
          </StatePanel>
        );
      case 'CONVERSION_NOT_READY':
        return (
          <StatePanel
            icon={<Clock className="h-5 w-5" strokeWidth={1.75} />}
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
            icon={<LoaderCircle className="h-5 w-5 animate-spin" strokeWidth={1.75} />}
            title="Loading validation history"
          >
            Checking for validation runs associated with this conversion.
          </StatePanel>
        );
      case 'NO_VALIDATION_RUN':
        return (
          <ValidationEmptyState
            action={runValidationButton('Run AI validation', 'primary')}
            triggerError={triggerError}
          />
        );
      case 'VALIDATION_QUEUED':
        return (
          <StatePanel icon={<Clock className="h-5 w-5" strokeWidth={1.75} />} title="Status: Queued">
            The validation request is waiting to be processed.
          </StatePanel>
        );
      case 'VALIDATION_PROCESSING':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" strokeWidth={1.75} />}
            title="Status: Processing"
          >
            AI-assisted semantic comparison is in progress.
          </StatePanel>
        );
      case 'LOADING_FINDINGS':
        return (
          <StatePanel
            icon={<LoaderCircle className="h-5 w-5 animate-spin" strokeWidth={1.75} />}
            title="Loading findings"
          >
            Loading the persisted findings for this validation run.
          </StatePanel>
        );
      case 'VALIDATION_COMPLETED_EMPTY':
        return (
          <StatePanel
            icon={<CircleCheck className="h-5 w-5 text-[#059669]" strokeWidth={1.75} />}
            title="AI validation completed"
            action={runValidationButton('Re-run AI Validation')}
          >
            <p>No semantic findings were detected in this validation run.</p>
            <p className="mt-2 font-medium text-[#0F172A]">
              AI validation does not guarantee semantic equivalence. If you modified the screen code, click Re-run AI Validation to analyze your changes.
            </p>
            {triggerError && (
              <p className="mt-3 font-semibold text-[#DC2626]" role="alert">
                {triggerError}
              </p>
            )}
          </StatePanel>
        );
      case 'VALIDATION_FAILED':
        return (
          <StatePanel
            icon={<CircleX className="h-5 w-5 text-[#DC2626]" strokeWidth={1.75} />}
            title="AI validation failed"
            action={runValidationButton('Run Validation Again')}
          >
            <p>{currentRun?.failureMessage ?? 'The validation run could not be completed.'}</p>
            {currentRun?.failureCode && (
              <p className="mt-2 font-mono text-xs text-[#64748B]">{currentRun.failureCode}</p>
            )}
            {triggerError && (
              <p className="mt-3 font-semibold text-[#DC2626]" role="alert">
                {triggerError}
              </p>
            )}
          </StatePanel>
        );
      case 'VALIDATION_COMPLETED_WITH_FINDINGS': {
        const legacyLineRange = formatLineRange(
          selectedFinding?.sourceLocation?.startLine,
          selectedFinding?.sourceLocation?.endLine,
        );
        const targetLineRange = formatLineRange(
          selectedFinding?.targetLocation?.startLine,
          selectedFinding?.targetLocation?.endLine,
        );
        const legacySnippet = legacySource?.content
          ? extractCodeSnippet(
              legacySource.content,
              selectedFinding?.sourceLocation?.startLine,
              selectedFinding?.sourceLocation?.endLine,
              4,
            )
          : null;
        const generatedCodeText = selectedGeneratedFile
          ? resolveGeneratedFileContent(selectedGeneratedFile)
          : null;
        const generatedSnippet = generatedCodeText
          ? extractCodeSnippet(
              generatedCodeText,
              locationMatchesSelectedFile
                ? selectedFinding?.targetLocation?.startLine
                : undefined,
              locationMatchesSelectedFile
                ? selectedFinding?.targetLocation?.endLine
                : undefined,
              5,
            )
          : null;

        return (
          <div className="grid min-w-0 gap-6 lg:grid-cols-12">
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm lg:col-span-7">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="min-w-0">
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
              <div className="space-y-3 min-w-0">
                {findings
                  .slice((findingsPage - 1) * findingsPageSize, findingsPage * findingsPageSize)
                  .map((finding) => (
                  <FindingCard
                    key={finding.id}
                    finding={finding}
                    isSelected={finding.id === selectedFinding?.id}
                    isSubmitting={reviewFinding.isPending}
                    isFixing={aiSuggestionFinding?.id === finding.id}
                    onSelect={() => {
                      setSelectedFindingId(finding.id);
                      setSelectedGeneratedFilePath(null);
                    }}
                    onReview={submitReview}
                    onMarkNotApplicable={setNotApplicableFinding}
                    onAcceptAiFix={handleAcceptAiFix}
                    onInspectCode={openCodeComparison}
                  />
                ))}
                <Pagination
                  page={Math.min(findingsPage, Math.max(1, Math.ceil(findings.length / findingsPageSize)))}
                  pageSize={findingsPageSize}
                  total={findings.length}
                  onPageChange={setFindingsPage}
                  onPageSizeChange={(next) => {
                    setFindingsPageSize(next);
                    setFindingsPage(1);
                  }}
                  itemLabel="findings"
                  className="rounded-xl border border-slate-200"
                />
              </div>
            </div>

            <aside className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm lg:col-span-5 lg:sticky lg:top-20 lg:self-start">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <FileCode className="h-4 w-4 text-brand-600 shrink-0" />
                    Code context
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Focused around finding lines. Open side-by-side to compare full files.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openCodeComparison()}
                  className="h-8 gap-1.5 rounded-lg border-[#0652CC] bg-white px-2.5 text-xs font-semibold text-link hover:bg-blue-50 shadow-none shrink-0"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>View Side-by-Side</span>
                </Button>
              </div>

              <div className="space-y-2 border-b border-slate-200 pb-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Original legacy source
                    </p>
                    {legacyLineRange && (
                      <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                        {legacyLineRange}
                      </span>
                    )}
                  </div>
                  {legacySource?.linesOfCode ? (
                    <span className="text-xs font-mono text-slate-600 font-medium">
                      {legacySource.linesOfCode} lines
                    </span>
                  ) : null}
                </div>
                {legacySnippet ? (
                  <div className="min-w-0 rounded-xl">
                    <CodeViewer
                      code={legacySnippet.snippet}
                      filename={legacySource?.name || screen?.name || 'legacy-source.cbl'}
                      language="cobol"
                      startLineNumber={legacySnippet.startLine}
                      defaultWrapLines
                      highlightStartLine={selectedFinding?.sourceLocation?.startLine}
                      highlightEndLine={selectedFinding?.sourceLocation?.endLine}
                      maxHeightClassName="max-h-[210px]"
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

              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Generated code
                  </p>
                  {targetLineRange && (
                    <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                      {targetLineRange}
                    </span>
                  )}
                </div>
                {generatedFiles.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {generatedFiles.map((file) => (
                      <button
                        key={file.relativePath}
                        type="button"
                        onClick={() => setSelectedGeneratedFilePath(file.relativePath)}
                        className={`max-w-full text-left [overflow-wrap:anywhere] rounded-lg border px-2.5 py-1 text-xs font-mono ${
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
                <div className="mt-3 min-w-0">
                  {conversionResultQuery.isLoading ? (
                    <p className="rounded-lg border border-slate-200 p-4 text-sm text-slate-500">
                      Loading generated code…
                    </p>
                  ) : selectedGeneratedFile && generatedSnippet ? (
                    <CodeViewer
                      code={generatedSnippet.snippet}
                      filename={selectedGeneratedFile.relativePath}
                      language={selectedGeneratedFile.relativePath.toLowerCase().endsWith('.tsx') ? 'tsx' : 'java'}
                      startLineNumber={generatedSnippet.startLine}
                      defaultWrapLines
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
                      maxHeightClassName="max-h-[240px]"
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
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-5rem)] min-w-0 flex-col space-y-6 bg-slate-50/30 pb-40 sm:pb-32 lg:pb-24">
      <PageHeader title={isCobol ? 'Review Results' : 'Validate'} />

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

      <header className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                {isCobol ? 'Transpilation Review & Findings' : 'Validation & Human Review'}
              </h1>

              <ProgramSwitcher
                projectId={projectId}
                currentScreenId={screenId}
                currentScreenName={screen?.name}
                targetMode="review"
              />

              <Button
                type="button"
                variant="outline"
                onClick={() => setSearchParams(isSummaryView ? {} : { view: 'summary' })}
                className="h-8 gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#21476D] hover:bg-[#F8FAFC] shadow-none"
              >
                <ListChecks className="h-3.5 w-3.5 text-[#21476D]" aria-hidden="true" />
                <span>{isSummaryView ? `Back to ${screen?.name || 'Program'}` : 'Validation Summary'}</span>
              </Button>


            </div>
            <p className="mt-2 text-sm text-slate-600">
              {isCobol
                ? 'Review generated Spring Boot classes, method mappings, and transpiler findings.'
                : 'AI-generated findings are advisory. Final review decisions are made by human reviewers.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isCobol && (
              <Button
                variant="outline"
                onClick={() => navigate(ROUTES.PROJECTS.RESULT(projectId, screenId))}
                className="h-9 gap-2 rounded-lg border border-[#21476D] bg-white px-3.5 text-xs font-semibold text-[#21476D] hover:bg-[#EEF1F6] shadow-none"
              >
                <FileCode className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
                <span>View Generated Java Code</span>
              </Button>
            )}
            {conversionCompleted && currentRun && (
              <Button
                type="button"
                onClick={() => triggerValidation.mutate()}
                disabled={validationActive || triggerValidation.isPending}
                className="h-9 gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#21476D] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] active:bg-brand-subtle shadow-none disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
              >
                {validationActive || triggerValidation.isPending ? (
                  <LoaderCircle className="h-4 w-4 animate-spin text-current" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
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
              className="h-9 gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-none"
            >
              <History className="h-4 w-4 text-[#64748B]" strokeWidth={1.75} aria-hidden="true" />
              <span>Version History</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate(mappingRoute)}
              className="h-9 gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-none"
            >
              <GitMerge className="h-4 w-4 text-[#21476D]" strokeWidth={1.75} aria-hidden="true" />
              <span>{isCobol ? 'Edit Method Mapping' : 'Edit Mapping & Code'}</span>
            </Button>
          </div>
        </div>
      </header>

      {isSummaryView ? (
        <ProjectValidationSummary
          projectId={projectId}
          isCobol={isCobol}
          onSelectProgram={(targetScreenId) => navigate(ROUTES.PROJECTS.REVIEW(projectId, targetScreenId))}
        />
      ) : (
        renderState()
      )}

      {notApplicableFinding && (
        <NotApplicableModal
          findingTitle={notApplicableFinding.title}
          onClose={() => setNotApplicableFinding(null)}
          onConfirm={submitNotApplicable}
          isSubmitting={reviewFinding.isPending}
          errorMessage={reviewError}
        />
      )}

      {aiSuggestionFinding && (
        <AiSuggestedFixModal
          isOpen
          onClose={() => setAiSuggestionFinding(null)}
          projectId={projectId}
          validationRunId={currentRun?.id}
          finding={aiSuggestionFinding}
          onDeliverableUpdated={() => {
            conversionResultQuery.refetch();
          }}
        />
      )}

      <CodeContextModal
        isOpen={codeModalOpen}
        onClose={() => setCodeModalOpen(false)}
        isCobol={isCobol}
        finding={selectedFinding}
        legacySource={legacySource}
        fallbackSourceName={screen?.name}
        generatedFiles={generatedFiles}
        selectedGeneratedFile={selectedGeneratedFile}
        onSelectGeneratedFile={(path) => setSelectedGeneratedFilePath(path)}
        resolveFileContent={resolveGeneratedFileContent}
        locationMatchesSelectedFile={locationMatchesSelectedFile}
        onOpenFullInspector={() => {
          setCodeModalOpen(false);
          navigate(ROUTES.PROJECTS.RESULT(projectId, screenId));
        }}
      />

      <div className="sticky bottom-3 z-30 mt-6 rounded-2xl border border-[#DCE3EC] bg-white/95 backdrop-blur px-4 sm:px-6 py-3.5 shadow-sm">
        <div className="flex flex-col items-stretch justify-between gap-3 md:flex-row md:items-center">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-2 gap-y-1 text-xs font-semibold text-[#0F172A]">
            <CircleCheck className="h-4 w-4 text-[#059669] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{reviewedCount} of {findings.length} findings reviewed</span>
            <span className="font-normal text-[#64748B]">Review decisions are saved automatically.</span>
            {findings.some((f) => f.severity === 'CRITICAL' && f.status === ValidationFindingStatus.PENDING) && (
              <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 border border-rose-200">
                <TriangleAlert className="h-3 w-3" /> Unreviewed critical findings
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center md:justify-end gap-2 sm:gap-2.5">
            <Button
              variant="outline"
              onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
              className="h-9 gap-2 rounded-lg border border-[#DCE3EC] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-none"
            >
              <History className="h-4 w-4 text-[#64748B]" strokeWidth={1.75} aria-hidden="true" />
              <span>Version History</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate(mappingRoute)}
              className="h-9 gap-2 rounded-lg border border-[#DCE3EC] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-none"
            >
              <GitMerge className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
              <span>{isCobol ? 'Edit Method Mapping' : 'Correct Mapping & Re-convert'}</span>
            </Button>
            <Button
              onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
              disabled={continueDisabled}
              className="h-9 gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-primary-hover active:bg-primary-active shadow-none disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Download className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
              <span>Finalize &amp; Export</span>
              <ArrowRight className="h-4 w-4 text-current" strokeWidth={1.75} aria-hidden="true" />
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
