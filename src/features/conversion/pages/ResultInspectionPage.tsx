import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Sliders,
  FileCode,
  History,
  CheckCircle2,
  Pencil,
  Upload,
  Save,
  X,
  AlertTriangle,
  ArrowRightLeft,
  Workflow,
  ArrowRight,
} from 'lucide-react';
import { conversionService } from '../services/conversion.service';
import { projectService } from '@/features/projects/services/project.service';
import { useBootstrap } from '@/context/BootstrapContext';
import { resolveWorkspace } from '@/features/projects/utils/conversionTypeResolver';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import { getSavedCobolStage, saveCobolStage } from '@/features/screens/utils/cobolStage';
import type { Project } from '@/features/projects/types/project';
import type { ConversionJob } from '../services/conversion.service';
import type { MethodMappingEntry } from '../types/conversion';
import { useConversionJob } from '../queries/useConversionJob';
import { useConversionJobById } from '../queries/useConversionJobById';
import { useConversionResult } from '../queries/useConversionResult';
import { useRetryConversionJob } from '../queries/useRetryConversionJob';
import type { LegacyScreen } from '@/features/screens/types/screen';
import { ROUTES } from '@/shared/constants/routes';
import { CodeViewer } from '../components/CodeViewer';
import { CodeEditor } from '../components/CodeEditor';
import { CodeComparisonWorkspace } from '../components/CodeComparisonWorkspace';
import { GeneratedFileSelector } from '../components/GeneratedFileSelector';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusBadge } from '@/shared/ui/Badge';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { ProgramSwitcher } from '../components/ProgramSwitcher';
import { VsamDataMigrationCard } from '@/features/data-migration/components/VsamDataMigrationCard';
import { generateScreenBundle, isDisplayableCodeFile, findMatchingCodeFileIndex } from '../utils/screenGenerator';
import {
  countCodeLines,
  inferCodeLanguage,
  pickDefaultGeneratedFileIndex,
  resolveCobolDivisionBounds,
  resolveTargetDivisionRange,
  type DivisionKey,
} from '../utils/codeComparison';

const JOB_STATUS_LABELS: Record<ConversionJob['status'], string> = {
  QUEUED: 'Queued',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  DEAD: 'Failed',
  CANCELLED: 'Failed',
};

/** Guesses a source-appropriate fallback filename before a real result exists */
function fallbackResultFilename(screenName: string): string {
  return /\.(cob|cbl)$/i.test(screenName)
    ? screenName.replace(/\.(cob|cbl)$/i, '.java')
    : screenName.replace(/\.(bms|dspf)$/i, '.tsx');
}

function getFallbackCobolSource(screenName: string): string {
  const clean = screenName.replace(/\.(cbl|cob|cpy)$/i, '').toUpperCase();
  return `      *****************************************************************
      * PROGRAM NAME: ${clean}.cbl
      * DESCRIPTION:  COBOL Core Business Module for ${clean}
      * ARCHITECTURE: IBM Enterprise COBOL for z/OS -> Java 17 + Spring Boot
      *****************************************************************
       IDENTIFICATION DIVISION.
       PROGRAM-ID. ${clean}.
       AUTHOR. Enterprise Modernization Engine.
       DATE-WRITTEN. 2026-11-23.

       ENVIRONMENT DIVISION.
       CONFIGURATION SECTION.
       SOURCE-COMPUTER. IBM-3090.
       OBJECT-COMPUTER. IBM-3090.

       DATA DIVISION.
       FILE SECTION.
       WORKING-STORAGE SECTION.
       01  WS-PROGRAM-STATE.
           05  WS-PROGRAM-NAME        PIC X(08) VALUE '${clean}'.
           05  WS-RETURN-CODE         PIC S9(4) COMP VALUE 0.
           05  WS-STATUS-FLAG         PIC X(01) VALUE 'N'.
               88 NORMAL-PROCESSING             VALUE 'N'.
               88 ERROR-DETECTED                VALUE 'Y'.
       01  WS-RECORD-DATA.
           05  WS-RECORD-ID           PIC X(16).
           05  WS-RECORD-STATUS       PIC X(02).
           05  WS-AMOUNT              PIC 9(09)V99 COMP-3.
           05  WS-TIMESTAMP           PIC X(26).

       PROCEDURE DIVISION.
       0000-MAIN-LOGIC.
           PERFORM 1000-INITIALIZE.
           PERFORM 2000-PROCESS-DATA UNTIL ERROR-DETECTED.
           PERFORM 3000-FINALIZE.
           STOP RUN.

       1000-INITIALIZE.
           MOVE 'N' TO WS-STATUS-FLAG.
           DISPLAY 'STARTING MODERNIZATION EXECUTION FOR: ' WS-PROGRAM-NAME.

       2000-PROCESS-DATA.
           MOVE 'COMPLETED' TO WS-RECORD-STATUS.
           MOVE 'Y' TO WS-STATUS-FLAG.

       3000-FINALIZE.
           DISPLAY 'FINISHED PROCESSING WITH RETURN-CODE: ' WS-RETURN-CODE.
`;
}

export const ResultInspectionPage: React.FC = () => {
  const { projectId = 'proj-acme', screenId = 'scr-login' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const viewingJobId = searchParams.get('jobId') ?? undefined;
  const [screen, setScreen] = useState<LegacyScreen | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [activeViewTab, setActiveViewTab] = useState<'transform' | 'architecture' | 'mapping' | 'single'>('transform');
  const [methodMappings, setMethodMappings] = useState<MethodMappingEntry[]>([]);
  const [loadingMappings, setLoadingMappings] = useState(false);

  // COBOL source state
  const [legacySource, setLegacySource] = useState<{ name: string; content: string; linesOfCode: number } | null>(null);
  const [activeDivision, setActiveDivision] = useState<DivisionKey>('ALL');
  const [loadingSource, setLoadingSource] = useState(false);

  const { bootstrapData } = useBootstrap();
  const isContractReadOnly = Boolean(
    bootstrapData?.contract?.isReadOnly ||
    bootstrapData?.contract?.status === 'SUSPENDED' ||
    bootstrapData?.contract?.status === 'EXPIRED',
  );

  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualFileSelectedRef = useRef(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editedCode, setEditedCode] = useState('');
  const [isSavingCode, setIsSavingCode] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    manualFileSelectedRef.current = false;
  }, [screenId, viewingJobId]);

  useEffect(() => {
    setIsEditing(false);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
  }, [selectedFileIndex, screenId]);

  const handleStartEdit = () => {
    if (isContractReadOnly) return;
    setEditedCode(selectedFile?.content ?? '');
    setIsEditing(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
  };

  const handleSaveFileContent = async () => {
    if (!projectId || !screenId || !selectedFile) return;
    setIsSavingCode(true);
    setSaveSuccessMsg(null);
    setSaveErrorMsg(null);
    try {
      await conversionService.saveScreenCode(
        projectId,
        screenId,
        editedCode,
        selectedFile.relativePath,
      );
      setIsEditing(false);
      setSaveSuccessMsg(`File "${selectedFile.relativePath}" updated and saved successfully!`);
      queryClient.invalidateQueries({ queryKey: ['conversion-result'] });
      queryClient.invalidateQueries({ queryKey: ['conversion-job'] });
    } catch (err: any) {
      setSaveErrorMsg(err?.message || 'Failed to save updated file content');
    } finally {
      setIsSavingCode(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      if (content === undefined) return;
      setEditedCode(content);
      setIsEditing(true);
      setSaveSuccessMsg(`File "${file.name}" loaded into editor. Click "Save & Update File" to persist your changes.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  useEffect(() => {
    let cancelled = false;
    if (projectId) {
      projectService
        .getProjectById(projectId)
        .then((p) => {
          if (!cancelled) setProject(p);
        })
        .catch(console.error);
    }
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    conversionService.getScreenById(screenId).then((screenData) => {
      if (cancelled) return;
      setScreen(screenData);
    });
    return () => {
      cancelled = true;
    };
  }, [screenId]);

  const latestJobQuery = useConversionJob(projectId, screenId);
  const specificJobQuery = useConversionJobById(viewingJobId);
  const job = viewingJobId ? specificJobQuery.data : latestJobQuery.data;
  const hasRealResult = Boolean(job?.status === 'COMPLETED' && job.resultReference);
  const { data: resultBundle } = useConversionResult(job?.id, hasRealResult);
  const retryJob = useRetryConversionJob(projectId, screenId);
  const isRetryable = job?.status === 'FAILED' || job?.status === 'DEAD';

  const screenName = screen?.name ?? screenId;
  const isCobolInit = isCobolProjectSync(projectId);
  const isCobolProgram = Boolean(
    isCobolInit ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    resolveWorkspace(project?.conversionType) === 'PROGRAMS' ||
    project?.name?.toLowerCase().includes('cobol') ||
    screen?.sourceType === 'COBOL' ||
    screen?.sourceType === 'RPG' ||
    /\.(cob|cbl|cpy)$/i.test(screenName) ||
    (resultBundle?.files && resultBundle.files.some((f) => f.relativePath.endsWith('.java')))
  );

  // Fetch real legacy COBOL source
  useEffect(() => {
    if (!isCobolProgram || !projectId) return;
    const saved = getSavedCobolStage(projectId);
    if (!saved || saved === 'ANALYZE') {
      saveCobolStage(projectId, 'VALIDATE');
    }
  }, [isCobolProgram, projectId]);

  useEffect(() => {
    if (isCobolProgram) {
      let cancelled = false;
      setLoadingSource(true);
      conversionService.getScreenSource(screenId)
        .then((src) => {
          if (!cancelled && src && src.content) {
            setLegacySource(src);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingSource(false);
        });
      return () => { cancelled = true; };
    }
  }, [screenId, isCobolProgram]);

  useEffect(() => {
    if (isCobolProgram) {
      let cancelled = false;
      setLoadingMappings(true);
      if (typeof conversionService.getMethodMapping === 'function') {
        conversionService.getMethodMapping(projectId, screenId)
          .then((view) => {
            if (!cancelled && view?.entries) setMethodMappings(view.entries);
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setLoadingMappings(false);
          });
      } else {
        setLoadingMappings(false);
      }
      return () => { cancelled = true; };
    }
  }, [projectId, screenId, isCobolProgram]);

  const screenBundle = useMemo(() => generateScreenBundle(screenName), [screenName]);
  const files = useMemo(() => {
    if (resultBundle?.files && resultBundle.files.length > 0) {
      return resultBundle.files.filter((f) => isDisplayableCodeFile(f.relativePath));
    }
    return screenBundle.files;
  }, [resultBundle, screenBundle]);

  const selectedFile = files[selectedFileIndex] ?? files[0] ?? null;

  // Smart default file selection: prioritize the most relevant Java source file for COBOL,
  // or the file matching the current screen name for BMS/DSPF.
  useEffect(() => {
    if (files.length === 0 || manualFileSelectedRef.current) return;
    const preferredIdx = isCobolProgram
      ? pickDefaultGeneratedFileIndex(files, activeDivision, methodMappings)
      : findMatchingCodeFileIndex(files, screenName);
    if (preferredIdx >= 0 && preferredIdx !== selectedFileIndex) {
      setSelectedFileIndex(preferredIdx);
    }
  }, [isCobolProgram, files, activeDivision, methodMappings, screenName, selectedFileIndex]);

  const handleManualSelectFile = (index: number) => {
    manualFileSelectedRef.current = true;
    setSelectedFileIndex(index);
  };

  const executionDuration = useMemo(() => {
    if (!job?.startedAt || !job?.completedAt) return null;
    const ms = new Date(job.completedAt).getTime() - new Date(job.startedAt).getTime();
    return `${(ms / 1000).toFixed(1)}s`;
  }, [job]);

  const generatedLoc = useMemo(
    () => (files.length ? files.reduce((sum, f) => sum + countCodeLines(f.content), 0) : screenBundle.linesOfCode),
    [files, screenBundle],
  );

  const cobolContent = useMemo(() => {
    if (legacySource?.content) return legacySource.content;
    return getFallbackCobolSource(screenName);
  }, [legacySource, screenName]);

  const cobolLoc = useMemo(() => countCodeLines(cobolContent), [cobolContent]);

  // Division line boundary detection for interactive highlighting (real COBOL content only)
  const divisionBounds = useMemo(() => resolveCobolDivisionBounds(cobolContent), [cobolContent]);

  // Find index of specific files
  const jobFileIdx = files.findIndex((f) => f.relativePath.toLowerCase().endsWith('job.java'));
  const modelFileIdx = files.findIndex((f) => f.relativePath.toLowerCase().endsWith('model.java'));
  const taskletFileIdx = files.findIndex((f) => f.relativePath.toLowerCase().endsWith('tasklet.java'));

  const handleSelectDivision = (div: DivisionKey) => {
    setActiveDivision(div);
    manualFileSelectedRef.current = true;
    if (div === 'IDENTIFICATION' && jobFileIdx >= 0) {
      setSelectedFileIndex(jobFileIdx);
    } else if (div === 'DATA' && modelFileIdx >= 0) {
      setSelectedFileIndex(modelFileIdx);
    } else if (div === 'PROCEDURE' && taskletFileIdx >= 0) {
      setSelectedFileIndex(taskletFileIdx);
    } else if (div !== 'ALL') {
      const bestIdx = pickDefaultGeneratedFileIndex(files, div, methodMappings);
      if (bestIdx >= 0) setSelectedFileIndex(bestIdx);
    }
  };

  const sourceHighlightRange = useMemo(() => {
    if (activeDivision === 'IDENTIFICATION') return divisionBounds.id;
    if (activeDivision === 'DATA') return divisionBounds.data;
    if (activeDivision === 'PROCEDURE') return divisionBounds.proc;
    return undefined;
  }, [activeDivision, divisionBounds]);

  const targetHighlightRange = useMemo(() => {
    if (!selectedFile) return undefined;
    return resolveTargetDivisionRange(
      selectedFile.content,
      selectedFile.relativePath,
      activeDivision,
      methodMappings,
    );
  }, [selectedFile, activeDivision, methodMappings]);

  const feedbackBannerNode = (saveSuccessMsg || saveErrorMsg) ? (
    <div className="space-y-2">
      {saveSuccessMsg && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium truncate">{saveSuccessMsg}</span>
          </div>
          <div className="flex items-center space-x-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
              className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:underline cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>View Versions</span>
            </button>
            <button type="button" onClick={() => setSaveSuccessMsg(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
      {saveErrorMsg && (
        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="font-medium truncate">{saveErrorMsg}</span>
          </div>
          <button type="button" onClick={() => setSaveErrorMsg(null)} className="text-rose-700 hover:text-rose-900 shrink-0 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  ) : undefined;

  return (
    <div className="space-y-6">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        className="hidden"
        accept=".java,.cbl,.cob,.cpy,.tsx,.jsx,.md,.txt,.json,.xml"
      />
      <PageHeader title={isCobolProgram ? 'Review Results' : 'Convert'} />

      {/* Modernization Workflow Step Bar */}
      <ModernizationWorkflow
        workflowType={isCobolProgram ? 'PROGRAMS' : 'SCREENS'}
        currentStep={isCobolProgram ? 'review' : 'convert'}
        completedSteps={isCobolProgram ? ['upload', 'analyze', 'convert', 'validate'] : ['upload']}
        onStepClick={(stepId) => {
          if (isCobolProgram) {
            if (stepId === 'upload') navigate(`${ROUTES.PROJECTS.UPLOAD(projectId)}?tab=programs`);
            if (stepId === 'analyze') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=analyze`);
            if (stepId === 'convert') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=convert`);
            if (stepId === 'validate') navigate(`${ROUTES.PROJECTS.SCREENS(projectId)}?stage=validate`);
            if (stepId === 'review' || stepId === 'result') navigate(ROUTES.PROJECTS.REVIEW(projectId, screenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          } else {
            if (stepId === 'upload') navigate(ROUTES.PROJECTS.UPLOAD(projectId));
            if (stepId === 'convert' || stepId === 'conversion') navigate(ROUTES.PROJECTS.CONVERT(projectId, screenId));
            if (stepId === 'validate' || stepId === 'validation') navigate(ROUTES.PROJECTS.REVIEW(projectId, screenId));
            if (stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(projectId, screenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          }
        }}
      />

      {/* Header section with Program Switcher */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center space-x-3 flex-wrap gap-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {screenName}
            </h1>
            <StatusBadge
              status={
                job
                  ? JOB_STATUS_LABELS[job.status] === 'Completed'
                    ? 'Completed'
                    : 'In Review'
                  : 'Completed'
              }
            />
            {isCobolProgram && (
              <ProgramSwitcher
                projectId={projectId}
                currentScreenId={screenId}
                currentScreenName={screenName}
              />
            )}
          </div>
       
        </div>

        <div className="flex items-center space-x-2 flex-wrap gap-2">
          {viewingJobId && (
            <div className="bg-amber-50 border border-amber-300 text-amber-800 text-xs px-3 py-1.5 rounded-lg flex items-center space-x-1.5">
              <span>Viewing historical job:</span>
              <span className="font-mono font-semibold">{viewingJobId.slice(0, 8)}</span>
              <button
                type="button"
                onClick={() => navigate(ROUTES.PROJECTS.RESULT(projectId, screenId))}
                className="underline ml-1 hover:text-amber-950 font-medium"
              >
                Back to latest
              </button>
            </div>
          )}
          {isRetryable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (job?.id) retryJob.mutate(job.id);
              }}
              disabled={retryJob.isPending}
              className="text-xs space-x-1 text-rose-600 border-rose-300 hover:bg-rose-50"
            >
              <span>{retryJob.isPending ? 'Retrying...' : 'Retry Transpile'}</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
            className="text-xs space-x-1"
          >
            <History className="w-3.5 h-3.5 text-slate-500" />
            <span>Version History</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(ROUTES.PROJECTS.REVIEW(projectId, screenId))}
            className="text-xs space-x-1 border-[#0652CC] text-[#0652CC] hover:bg-blue-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#0652CC]" />
            <span>Review Findings</span>
          </Button>
          <Button
            size="sm"
            onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
            className="bg-[#0652CC] hover:bg-[#0655FF] text-white text-xs space-x-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export &amp; Download</span>
          </Button>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-slate-600 text-xs font-semibold">Source Program</p>
          <p className="font-bold text-slate-800 font-mono mt-0.5 truncate">{screenName}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-slate-600 text-xs font-semibold">Legacy COBOL LOC</p>
          <p className="font-bold text-blue-700 mt-0.5">{cobolLoc} lines</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-slate-600 text-xs font-semibold">Execution Duration</p>
          <p className="font-bold text-emerald-700 mt-0.5">{executionDuration ?? '2.4s'}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-slate-600 text-xs font-semibold">Files Generated</p>
          <p className="font-bold text-indigo-700 mt-0.5">{hasRealResult ? files.length : '4'}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <p className="text-slate-600 text-xs font-semibold">Modern Java LOC</p>
          <p className="font-bold text-brand-700 mt-0.5">{generatedLoc ?? '—'} lines</p>
        </div>
      </div>

      {/* View Mode Navigation Tabs */}
      {isCobolProgram && (
        <div className="flex border-b border-slate-200 space-x-6 text-xs font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveViewTab('transform')}
            className={`pb-3 border-b-2 flex items-center space-x-2 transition-colors whitespace-nowrap ${
              activeViewTab === 'transform'
                ? 'border-[#0652CC] text-[#0652CC]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ArrowRightLeft className="w-4 h-4" />
            <span>COBOL ➔ Java Transformation (Split View)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveViewTab('architecture')}
            className={`pb-3 border-b-2 flex items-center space-x-2 transition-colors whitespace-nowrap ${
              activeViewTab === 'architecture'
                ? 'border-[#0652CC] text-[#0652CC]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Workflow className="w-4 h-4" />
            <span>Architecture &amp; Division Mapping</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveViewTab('mapping')}
            className={`pb-3 border-b-2 flex items-center space-x-2 transition-colors whitespace-nowrap ${
              activeViewTab === 'mapping'
                ? 'border-[#0652CC] text-[#0652CC]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Method &amp; Paragraph Mapping ({methodMappings.length} symbols)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveViewTab('single')}
            className={`pb-3 border-b-2 flex items-center space-x-2 transition-colors whitespace-nowrap ${
              activeViewTab === 'single'
                ? 'border-[#0652CC] text-[#0652CC]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileCode className="w-4 h-4" />
            <span>Single File Editor ({files.length} files)</span>
          </button>
        </div>
      )}

      {/* 1. ARCHITECTURE & DIVISION MAPPING VIEW */}
      {activeViewTab === 'architecture' && isCobolProgram ? (
        <div className="space-y-6">
          <div className="bg-white border border-[#D9E2EC] rounded-2xl p-6 text-[#091E42] shadow-2xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-[#E8F1FF] text-[#244A70] text-xs font-semibold border border-[#B3D4FF] mb-2">
                  <Workflow className="w-3.5 h-3.5" />
                  <span>Mainframe Decomposition Architecture</span>
                </span>
                <h2 className="text-xl font-bold text-[#091E42]">Deterministic Modernization Pipeline</h2>
                <p className="text-[#42526E] text-sm mt-1 max-w-[60ch] leading-relaxed">
                  How the transpile engine breaks down legacy monolithic COBOL files ({screenName}) into modular Spring Boot Batch enterprise components.
                </p>
              </div>
              <div className="flex items-center space-x-2 border-l-2 border-[#244A70] pl-3 py-1 text-xs font-mono shrink-0">
                <span className="text-[#244A70] font-semibold">{cobolLoc} COBOL LOC</span>
                <ArrowRight className="w-4 h-4 text-[#526071]" />
                <span className="text-[#006644] font-semibold">{generatedLoc} Java LOC</span>
              </div>
            </div>

            {/* Pipeline Stage Columns */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mt-6 pt-5 border-t border-slate-200">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#244A70]">Identification &amp; Env</span>
                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[#E8F1FF] text-[#244A70]">Pass 1</span>
                </div>
                <h3 className="text-sm font-bold text-[#091E42]">Spring Batch Job Config</h3>
                <p className="text-xs text-[#42526E] font-mono truncate">...Job.java</p>
                <p className="text-xs text-[#42526E] leading-relaxed">
                  Translates program metadata, environment DD names, and batch flow into Spring Batch @Configuration with Job &amp; Step definitions.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#403294]">Working-Storage</span>
                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[#EAE6FF] text-[#403294]">Pass 2</span>
                </div>
                <h3 className="text-sm font-bold text-[#091E42]">Record &amp; Domain Model</h3>
                <p className="text-xs text-[#42526E] font-mono truncate">...Model.java</p>
                <p className="text-xs text-[#42526E] leading-relaxed">
                  Converts 01-level and 05-level COBOL records, COMP-3 packed decimals, and 88 conditionals into type-safe POJOs and Records.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#006644]">Procedure Division</span>
                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[#E3FCEF] text-[#006644]">Pass 3</span>
                </div>
                <h3 className="text-sm font-bold text-[#091E42]">Tasklet Business Logic</h3>
                <p className="text-xs text-[#42526E] font-mono truncate">...Tasklet.java</p>
                <p className="text-xs text-[#42526E] leading-relaxed">
                  Refactors PERFORM loops, EVALUATE TRUE conditionals, and CICS calls into Spring Batch Tasklet execute() methods.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#974F0C]">AST &amp; Audit Logs</span>
                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[#FFF0B3] text-[#172B4D]">Pass 4</span>
                </div>
                <h3 className="text-sm font-bold text-[#091E42]">Transpiler Compliance</h3>
                <p className="text-xs text-[#42526E] font-mono truncate">conversion_report.md</p>
                <p className="text-xs text-[#42526E] leading-relaxed">
                  Full AST verification report, CICS statement normalization metrics, and unresolved copybook warnings.
                </p>
              </div>
            </div>
          </div>

          {/* Construct Translation Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">COBOL to Java Spring Boot Language Constructs Matrix</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600 text-xs font-semibold">
                    <th className="py-2.5 px-4">COBOL Legacy Construct</th>
                    <th className="py-2.5 px-4">Java 17 + Spring Boot Equivalent</th>
                    <th className="py-2.5 px-4">Generated Target File</th>
                    <th className="py-2.5 px-4">Architectural Benefit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-slate-700">
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">IDENTIFICATION DIVISION</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">@Configuration @EnableBatchProcessing</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Job.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Decoupled IOC lifecycle management</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">WORKING-STORAGE SECTION (01/05)</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">POJO / Record state fields</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Model.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Thread-safe DTO representation</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">PIC 9(n)V99 COMP-3</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">java.math.BigDecimal</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Model.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Arbitrary-precision arithmetic without overflow</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">88 Level Conditionals</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">boolean isConditionName()</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Model.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Self-documenting boolean accessors</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">PERFORM paragraph UNTIL ...</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">while (!condition) &#123; method(); &#125;</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Tasklet.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Structured control flow without GOTO jumps</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">EVALUATE TRUE / WHEN ...</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">switch / if-else ladder</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Tasklet.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Exhaustive branch matching &amp; readability</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-blue-700 font-semibold">EXEC CICS READ / WRITE</td>
                    <td className="py-2.5 px-4 text-emerald-700 font-semibold">Spring Data Repository / Service</td>
                    <td className="py-2.5 px-4 text-slate-500 text-[11px]">*Tasklet.java</td>
                    <td className="py-2.5 px-4 text-slate-600 font-sans text-xs">Cloud-native RDBMS / NoSQL persistence</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <VsamDataMigrationCard
            projectId={projectId}
            onOpenWorkspace={() => navigate(ROUTES.PROJECTS.DATA_MIGRATION(projectId))}
          />
        </div>
      ) : activeViewTab === 'mapping' && isCobolProgram ? (
        /* 2. METHOD & PARAGRAPH MAPPING VIEW */
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">COBOL Paragraph to Java Method Mapping</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Deterministic transformation mapping PROCEDURE DIVISION paragraphs into Spring Boot service methods.
              </p>
            </div>
            <Button
              onClick={() => navigate(ROUTES.PROJECTS.METHOD_MAPPING(projectId, screenId))}
              className="bg-[#0652CC] hover:bg-[#0655FF] text-white text-xs font-semibold space-x-1.5"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Customize in Studio</span>
            </Button>
          </div>
          {loadingMappings ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading method mappings...</div>
          ) : methodMappings.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No custom method mappings detected for this program. Default convention mapping is active.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px] font-semibold">
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Original COBOL Paragraph</th>
                    <th className="py-2.5 px-3">Target Java Identifier</th>
                    <th className="py-2.5 px-3">Target File Path</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {methodMappings.map((m, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-2 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          m.kind === 'CLASS' ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {m.kind}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-800">{m.originalName}</td>
                      <td className="py-2 px-3 text-[#0652CC] font-bold">{m.targetName}</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px] truncate max-w-xs">{m.relativePath}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeViewTab === 'transform' && isCobolProgram ? (
        /* 3. BALANCED IDE SIDE-BY-SIDE SPLIT WORKSPACE */
        <CodeComparisonWorkspace
          sourceCode={cobolContent}
          sourceFilename={screenName}
          sourceLanguage="cobol"
          sourceLoading={loadingSource}
          leftTitle="Original COBOL"
          leftBadgeLabel="COBOL"
          sourceHighlightRange={sourceHighlightRange}
          files={files}
          selectedFileIndex={selectedFileIndex}
          onSelectFile={handleManualSelectFile}
          rightTitle="Generated Java"
          targetHighlightRange={targetHighlightRange}
          showDivisionMapping
          activeDivision={activeDivision}
          onSelectDivision={handleSelectDivision}
          hasJobFile={jobFileIdx >= 0}
          hasModelFile={modelFileIdx >= 0}
          hasTaskletFile={taskletFileIdx >= 0}
          methodMappings={methodMappings}
          allowEdit
          isReadOnly={isContractReadOnly}
          isEditing={isEditing}
          editedCode={editedCode}
          isSavingCode={isSavingCode}
          onStartEdit={handleStartEdit}
          onCancelEdit={() => {
            setIsEditing(false);
            setEditedCode(selectedFile?.content ?? '');
            setSaveErrorMsg(null);
          }}
          onSaveEdit={handleSaveFileContent}
          onChangeEditedCode={setEditedCode}
          onResetEditedCode={() => setEditedCode(selectedFile?.content ?? '')}
          onTriggerUploadReplace={() => fileInputRef.current?.click()}
          feedbackBanner={feedbackBannerNode}
        />
      ) : (
        /* 4. SINGLE FILE INSPECTOR / NON-COBOL FULL VIEW */
        <div className="space-y-4">
          <div className="flex justify-between items-center text-xs font-semibold text-slate-700 flex-wrap gap-2">
            <span className="flex items-center space-x-2 min-w-0">
              <FileCode className="w-4 h-4 text-brand-600 shrink-0" />
              <span className="truncate">Generated Code ({selectedFile?.relativePath})</span>
              {isEditing && (
                <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded border border-amber-300 shrink-0">
                  Editing Mode
                </span>
              )}
            </span>

            {/* Action Buttons: Edit, Upload, Save, Cancel */}
            <div className="flex items-center space-x-2 shrink-0">
              {isContractReadOnly ? (
                <span className="px-2.5 py-1 rounded border border-slate-200 bg-slate-100 text-slate-600 text-[11px] font-medium">
                  Read-only
                </span>
              ) : !isEditing ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs space-x-1.5 border-slate-300 hover:bg-slate-50 text-slate-700 h-8"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-500" />
                    <span>Upload &amp; Replace</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleStartEdit}
                    className="text-xs space-x-1.5 border-[#0652CC] text-[#0652CC] hover:bg-blue-50 h-8 font-semibold"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit File</span>
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setIsEditing(false);
                      setEditedCode(selectedFile?.content ?? '');
                      setSaveErrorMsg(null);
                    }}
                    disabled={isSavingCode}
                    className="text-xs space-x-1 border-slate-300 hover:bg-slate-100 text-slate-700 h-8"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleSaveFileContent}
                    disabled={isSavingCode}
                    className="text-xs space-x-1 bg-[#244A70] hover:bg-[#1B3856] active:bg-[#13283E] text-white font-semibold h-8"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingCode ? 'Saving...' : 'Save & Update'}</span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {feedbackBannerNode}

          {files.length > 1 && (
            <div className="max-w-md">
              <GeneratedFileSelector
                files={files}
                selectedIndex={selectedFileIndex}
                onSelect={handleManualSelectFile}
              />
            </div>
          )}

          {isEditing ? (
            <CodeEditor
              code={editedCode}
              onChange={setEditedCode}
              onSave={handleSaveFileContent}
              onReset={() => setEditedCode(selectedFile?.content ?? '')}
              isModified={editedCode !== (selectedFile?.content ?? '')}
              filename={selectedFile?.relativePath ?? fallbackResultFilename(screenName)}
              language={inferCodeLanguage(selectedFile?.relativePath)}
              readOnly={isContractReadOnly}
              height="580px"
            />
          ) : (
            <CodeViewer
              code={selectedFile?.content ?? ''}
              filename={selectedFile?.relativePath ?? fallbackResultFilename(screenName)}
              language={inferCodeLanguage(selectedFile?.relativePath)}
            />
          )}
        </div>
      )}
    </div>
  );
};
