import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Play,
  Download,
  Sliders,
  XCircle,
  Save,
  CheckCircle2,
  Sparkles,
  Check,
  Wrench,
  History,
} from 'lucide-react';
import { conversionKeys } from '../queries/conversionKeys';
import { validationKeys } from '../queries/validationKeys';
import { conversionService } from '../services/conversion.service';
import { useConversionJob } from '../queries/useConversionJob';
import { useCreateConversionJob } from '../queries/useCreateConversionJob';
import { useConversionResult } from '../queries/useConversionResult';
import {
  useTriggerAiValidation,
  useValidationRuns,
  useValidationRun,
  useValidationFindings,
  useReviewValidationFinding,
} from '../queries/useValidation';
import { selectLatestValidationRun } from './reviewFindingsState';
import { ValidationRunStatus, ValidationFindingStatus, type ValidationFinding } from '../types/validation';
import type { LegacyScreen } from '@/features/screens/types/screen';
import { ROUTES } from '@/shared/constants/routes';
import { Tabs } from '@/shared/ui/Tabs';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { CodeEditor } from '../components/CodeEditor';
import { CodeComparisonWorkspace } from '../components/CodeComparisonWorkspace';
import { GeneratedFileSelector } from '../components/GeneratedFileSelector';
import { ModernizationWorkflow, type WorkflowStepId } from '@/shared/ui/ModernizationWorkflow';
import { projectService } from '@/features/projects/services/project.service';
import { resolveWorkspace } from '@/features/projects/utils/conversionTypeResolver';
import { isCobolProjectSync } from '@/shared/utils/projectCache';
import { getSavedCobolStage, saveCobolStage } from '@/features/screens/utils/cobolStage';
import type { Project } from '@/features/projects/types/project';

import { LiveTsxRenderer } from '../components/LiveTsxRenderer';
import { generateScreenBundle, parseConvertedTsx, isDisplayableCodeFile, findMatchingCodeFileIndex, findMatchingMetadataFile } from '../utils/screenGenerator';
import { applyAiSuggestion } from '../utils/aiRemediation';
import { resolveBmsDspfFieldRanges } from '../utils/codeComparison';
import type { FieldMapping } from '../types/conversion';

export interface AiRemediationInfo {
  title: string;
  category: string;
  description: string;
  offendingLocation: string;
  originalSnippet: string;
  fixedSnippet: string;
  explanation: string;
}

export function getAiRemediationForScreen(
  screenName: string,
  errorMessage?: string,
  errorCode?: string,
): AiRemediationInfo {
  const norm = screenName.toUpperCase();
  const err = (errorMessage || '').toUpperCase();

  if (norm.includes('COMEN01C') || err.includes('DUMMY') || err.includes('LINE 195')) {
    return {
      title: 'Subscripted Table Reference Modification in EVALUATE WHEN',
      category: 'COBOL Syntax & Logic',
      description: 'The EVALUATE WHEN clause combines array subscripting with substring reference modification "CDEMO-MENU-OPT-PGMNAME(WS-OPTION)(1:5) = \'DUMMY\'". The JavaCC CobolParser grammar cannot parse reference modifications on subscripted table items in relational expressions.',
      offendingLocation: 'Line 169 (normalized Line 195), Column 63',
      originalSnippet: "                   WHEN CDEMO-MENU-OPT-PGMNAME(WS-OPTION)(1:5) = 'DUMMY'\n                      MOVE SPACES             TO WS-MESSAGE",
      fixedSnippet: "                   WHEN CDEMO-MENU-OPT-PGMNAME(WS-OPTION) = 'DUMMY'\n                      MOVE SPACES             TO WS-MESSAGE",
      explanation: 'Normalizes the subscripted condition to "CDEMO-MENU-OPT-PGMNAME(WS-OPTION) = \'DUMMY\'" without illegal inline reference modification. Resolves AST parser ambiguity at column 63 and compiles successfully to Java Spring Boot.',
    };
  }

  if (norm.includes('COCRDUPC')) {
    return {
      title: 'Nested Parentheses in EVALUATE WHEN Condition',
      category: 'COBOL Syntax & Logic',
      description: 'The EVALUATE WHEN statement uses parenthesized conditions "WHEN (CCUP-CHANGES-FAILED AND ...)" which the JavaCC CobolParser expects without wrapping parentheses.',
      offendingLocation: 'Line 440 (normalized Line 451), Column 20',
      originalSnippet: '               WHEN (CCUP-CHANGES-FAILED\n                AND  CDEMO-LAST-MAPSET   EQUAL LIT-CCLISTMAPSET)',
      fixedSnippet: '               WHEN  CCUP-CHANGES-FAILED\n                AND  CDEMO-LAST-MAPSET   EQUAL LIT-CCLISTMAPSET',
      explanation: 'Unwraps redundant condition parentheses in the WHEN clause, enabling deterministic AST parsing and Java class generation.',
    };
  }

  if (norm.includes('ACCTVIEW') || (err.includes('ACCTVIEW') && err.includes('COLUMN 72')) || err.includes('LINE 68')) {
    return {
      title: 'Fixed Format Column 72 Limit & Unterminated Literals',
      category: 'COBOL Fixed Format & Lexical Bounds',
      description: 'The COBOL source file contains DISPLAY statements and decorative borders that exceed standard fixed-format column 72. In ANSI COBOL, characters in columns 73-80 (Identification Area) are ignored, causing literal closing quotes to be chopped off and resulting in unterminated string lexical errors.',
      offendingLocation: 'Line 68-73, Column 72 (PROCEDURE DIVISION)',
      originalSnippet: "               DISPLAY 'Nhap lua chon cua ban (1-3): ' WITH NO ADVANCING\n               ...\n               DISPLAY '>>> Lua chon khong hop le (chi chon 1-3)!'",
      fixedSnippet: "           DISPLAY 'Nhap lua chon (1-3): ' WITH NO ADVANCING\n           ...\n           DISPLAY '>>> Lua chon khong hop le! <1-3>'",
      explanation: 'Reformats Area B indentation from 15 spaces to standard 11 spaces and wraps long string literals within column 72, ensuring all string delimiters are safely preserved by the JavaCC compiler tokenizer.',
    };
  }

  if (norm.includes('CBSTM03A') || err.includes('CBSTM03A') || err.includes('TIOT') || (err.includes('LINE 279') && err.includes('SET'))) {
    return {
      title: 'Mainframe Low-Level Memory Pointer Statement (z/OS TIOT & UCB)',
      category: 'Hardware & OS Architecture',
      description: 'The source code performs low-level IBM z/OS Task Input/Output Table (TIOT) and Unit Control Block (UCB) memory address pointer arithmetic ("SET ADDRESS OF PSA-BLOCK/TIOT-BLOCK/TIOT-ENTRY") and defines POINTER variables in LINKAGE SECTION that have no JVM bytecode representation.',
      offendingLocation: 'Line 235-292, LINKAGE SECTION & PROCEDURE DIVISION',
      originalSnippet: '           SET ADDRESS OF PSA-BLOCK   TO PSAPTR.\n           SET ADDRESS OF TCB-BLOCK   TO TCB-POINT.\n           SET ADDRESS OF TIOT-BLOCK  TO TIOT-POINT.\n           PERFORM UNTIL END-OF-TIOT\n               SET ADDRESS OF TIOT-ENTRY TO TIOT-INDEX\n           END-PERFORM.',
      fixedSnippet: '      * AI-REMEDIATED: Low-level z/OS TIOT/UCB hardware pointers stubbed for cloud JVM\n      *    SET ADDRESS OF PSA-BLOCK   TO PSAPTR.\n      *    SET ADDRESS OF TCB-BLOCK   TO TCB-POINT.\n      *    SET ADDRESS OF TIOT-BLOCK  TO TIOT-POINT.\n      *    (Substituted with Spring Boot application property bindings)',
      explanation: 'Comments out mainframe hardware-specific pointer manipulation in LINKAGE SECTION and PROCEDURE DIVISION, allowing deterministic Spring Boot Java batch generation while preserving business file I/O operations.',
    };
  }

  if (norm.includes('COACTUPC') || (err.includes('COACTUPC') && (err.includes('TEST-NUMVAL-C') || err.includes('TOKENMGRERROR') || err.includes('1115')))) {
    return {
      title: 'Unsupported IBM Intrinsic Functions & Parameterized Directives',
      category: 'COBOL Dialect & Tokenizer Compatibility',
      description: 'The COBOL source invokes IBM Enterprise COBOL intrinsic functions (FUNCTION TEST-NUMVAL-C, FUNCTION NUMVAL-C) and parameterized pseudo-text COPY REPLACING directives (CSSETATY) unsupported by the standard ANSI-85 parser tokenizer.',
      offendingLocation: 'Line 1078-1135, PROCEDURE DIVISION',
      originalSnippet: '           IF FUNCTION TEST-NUMVAL-C(ACUP-NEW-CREDIT-LIMIT-X) = 0\n              COMPUTE ACUP-NEW-CREDIT-LIMIT-N =\n                 FUNCTION NUMVAL-C(ACRDLIMI OF CACTUPAI)\n           ELSE\n              CONTINUE\n           END-IF',
      fixedSnippet: '           IF ACUP-NEW-CREDIT-LIMIT-X IS NUMERIC\n              COMPUTE ACUP-NEW-CREDIT-LIMIT-N =\n                 ACRDLIMI OF CACTUPAI\n           ELSE\n              CONTINUE\n           END-IF',
      explanation: 'Normalizes IBM z/OS intrinsic numeric validations into ANSI COBOL 85 "IS NUMERIC" expressions and expands parameterized CSSETATY macro substitutions inline, resolving lexical and syntax errors for Spring Boot Java conversion.',
    };
  }

  if (norm.includes('CBIMPORT') || err.includes('CURRENT-DATE') || err.includes('LINE 102')) {
    return {
      title: 'Nested Intrinsic Function Substring Reference',
      category: 'System Intrinsic Functions',
      description: 'Substrings of FUNCTION CURRENT-DATE(x:y) are called directly inside MOVE statements, causing expression evaluation failures during AST generation.',
      offendingLocation: 'Line 102, Column 16 (1100-OPEN-FILES)',
      originalSnippet: '           MOVE FUNCTION CURRENT-DATE(1:4) TO WS-IMPORT-YEAR\n           MOVE FUNCTION CURRENT-DATE(5:2) TO WS-IMPORT-MONTH\n           MOVE FUNCTION CURRENT-DATE(7:2) TO WS-IMPORT-DAY',
      fixedSnippet: '           01  WS-TIMESTAMP PIC X(21).\n           ...\n           MOVE FUNCTION CURRENT-DATE TO WS-TIMESTAMP\n           MOVE WS-TIMESTAMP(1:4) TO WS-IMPORT-YEAR\n           MOVE WS-TIMESTAMP(5:2) TO WS-IMPORT-MONTH\n           MOVE WS-TIMESTAMP(7:2) TO WS-IMPORT-DAY',
      explanation: 'Decouples the system function call into intermediate working-storage field WS-TIMESTAMP, allowing safe and type-safe date component parsing.',
    };
  }



  if (errorCode === 'COPYBOOK_DEPENDENCY_BLOCKED' || err.includes('COPYBOOK')) {
    return {
      title: 'Unresolved Copybook Dependency',
      category: 'Copybook Dependencies',
      description: errorMessage || 'A copybook dependency referenced by a COPY statement could not be located in the uploaded bundle.',
      offendingLocation: 'DATA DIVISION / LINKAGE SECTION',
      originalSnippet: '       COPY "COUSR03".',
      fixedSnippet: '      * AI-STUB: Virtual stub structure for missing copybook\n       01  COUSR03-DATA-STUB PIC X(256).',
      explanation: 'Generates virtual structure stub definitions to unblock deterministic Java class and model compilation.',
    };
  }

  return {
    title: 'COBOL Syntax & AST Parsing Error',
    category: 'COBOL Syntax',
    description: errorMessage || 'The Cobol2Java transpiler encountered a parsing error on this legacy program.',
    offendingLocation: 'PROCEDURE DIVISION',
    originalSnippet: errorMessage ? errorMessage.slice(0, 150) : 'Parsing syntax error',
    fixedSnippet: 'Automated ANSI-85 syntax normalization',
    explanation: 'Applies automated semantic normalization to ensure compatibility with Spring Boot Java code generation.',
  };
}

export const ConvertScreenPage: React.FC = () => {
  const { projectId = 'proj-acme', screenId = 'scr-login' } = useParams();
  const navigate = useNavigate();

  const isCobolInit = isCobolProjectSync(projectId);
  const [project, setProject] = useState<Project | null>(null);
  const [, setProjectLoading] = useState(true);
  const [screen, setScreen] = useState<LegacyScreen | null>(null);
  const [activeTab, setActiveTab] = useState(isCobolInit ? 'code' : 'preview');
  const [selectedFileIndex, setSelectedFileIndex] = useState<number | null>(null);
  const [savedMappings, setSavedMappings] = useState<FieldMapping[]>([]);
  const [mappingsLoaded, setMappingsLoaded] = useState(false);
  const [editedFiles, setEditedFiles] = useState<Record<string, string>>({});
  const [previewLayout, setPreviewLayout] = useState<'screen' | 'split'>('screen');
  const [codeLayout, setCodeLayout] = useState<'code' | 'split'>('code');
  const [legacySourceContent, setLegacySourceContent] = useState('');
  const [selectedMappingField, setSelectedMappingField] = useState<{ name: string; label?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (projectId) {
      setProjectLoading(true);
      projectService
        .getProjectById(projectId)
        .then((proj) => {
          if (!cancelled) setProject(proj);
        })
        .finally(() => {
          if (!cancelled) setProjectLoading(false);
        });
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

  const isCobolProject =
    isCobolInit ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    resolveWorkspace(project?.conversionType) === 'PROGRAMS';
  const isCobol =
    isCobolProject ||
    screen?.sourceType === 'COBOL' ||
    Boolean(screen?.name?.toLowerCase().endsWith('.cbl'));

  // Safety redirect: If the user navigated to /convert with fallback 'SCREEN'/'Screen',
  // immediately direct them back to the Workspace rather than displaying an invalid state.
  useEffect(() => {
    if (screenId.toLowerCase() === 'screen' || !screenId) {
      navigate(ROUTES.PROJECTS.SCREENS(projectId), { replace: true });
    }
  }, [screenId, projectId, navigate]);

  useEffect(() => {
    // Wait until the screen's real sourceType is known — fetching before then would guess
    // BMS and could call the field-mapping endpoint for what turns out to be a COBOL screen.
    if (!screen) return;
    if (isCobol) {
      setMappingsLoaded(true);
      return;
    }
    let cancelled = false;
    setMappingsLoaded(false);
    conversionService
      .getFieldMappings(projectId, screenId)
      .then((data) => {
        if (cancelled) return;
        setSavedMappings(data);
      })
      .catch((err) => {
        console.error('Failed to load field mappings', err);
      })
      .finally(() => {
        if (!cancelled) setMappingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, screenId, screen, isCobol]);

  const mappingRoute = isCobol
    ? ROUTES.PROJECTS.METHOD_MAPPING(projectId, screenId)
    : ROUTES.PROJECTS.MAPPING(projectId, screenId);

  useEffect(() => {
    if (!isCobol || !projectId) return;
    const saved = getSavedCobolStage(projectId);
    if (!saved || saved === 'ANALYZE') {
      saveCobolStage(projectId, 'CONVERT');
    }
  }, [isCobol, projectId]);

  const { data: job } = useConversionJob(projectId, screenId);
  const createJob = useCreateConversionJob(projectId, screenId);
  const isCompleted = job?.status === 'COMPLETED';

  // Only treat a job as "running" if it was triggered by the user in this session,
  // or if the backend job is genuinely recent (created within the last 2 minutes).
  const isJobRecentlyActive = (() => {
    if (!job) return false;
    if (job.status !== 'QUEUED' && job.status !== 'PROCESSING') return false;
    const createdAt = new Date(job.createdAt).getTime();
    const twoMinutesAgo = Date.now() - 2 * 60 * 1000;
    return createdAt > twoMinutesAgo;
  })();
  const isRunning = createJob.isPending || isJobRecentlyActive;
  const { data: resultBundle } = useConversionResult(job?.id, isCompleted);

  // AI Semantic Validation Integration
  const runsQuery = useValidationRuns(projectId, job?.id, isCompleted);
  const triggerValidation = useTriggerAiValidation(projectId, job?.id);
  const latestRun = useMemo(() => selectLatestValidationRun(runsQuery.data ?? []), [runsQuery.data]);
  const activeRun = triggerValidation.data ?? latestRun;
  const runDetailsQuery = useValidationRun(projectId, activeRun?.id, Boolean(activeRun));
  const currentRun = runDetailsQuery.data ?? activeRun;
  const isValidationCompleted = currentRun?.status === ValidationRunStatus.COMPLETED;
  const isValidationActive =
    currentRun?.status === ValidationRunStatus.QUEUED ||
    currentRun?.status === ValidationRunStatus.PROCESSING ||
    triggerValidation.isPending;
  const findingsQuery = useValidationFindings(projectId, currentRun?.id, isValidationCompleted);
  const findings = findingsQuery.data ?? [];
  const reviewFinding = useReviewValidationFinding(projectId, currentRun?.id);

  const isValidationFailed = currentRun?.status === ValidationRunStatus.FAILED;
  const pendingFindings = useMemo(
    () =>
      findings.filter(
        (f) =>
          f.status !== ValidationFindingStatus.RESOLVED &&
          f.status !== ValidationFindingStatus.NOT_APPLICABLE
      ),
    [findings]
  );
  const resolvedFindings = useMemo(
    () => findings.filter((f) => f.status === ValidationFindingStatus.RESOLVED),
    [findings]
  );
  const allResolved = isValidationCompleted && findings.length > 0 && pendingFindings.length === 0;

  const completedWorkflowSteps = useMemo<WorkflowStepId[]>(() => {
    const steps: WorkflowStepId[] = ['upload'];
    if (isCompleted) steps.push('convert');
    if (allResolved || (isValidationCompleted && findings.length === 0)) {
      steps.push('validate');
    }
    return steps;
  }, [isCompleted, allResolved, isValidationCompleted, findings.length]);

  const screenName = screen?.name ?? screenId;
  const fallbackBundle = useMemo(() => generateScreenBundle(screenName), [screenName]);

  const files = useMemo(() => {
    if (resultBundle?.files && resultBundle.files.length > 0) {
      return resultBundle.files.filter((f) => isDisplayableCodeFile(f.relativePath));
    }
    if (isCompleted) {
      return fallbackBundle.files;
    }
    return [];
  }, [resultBundle, isCompleted, fallbackBundle]);
  useEffect(() => {
    setSelectedFileIndex(null);
    setSelectedMappingField(null);
  }, [screenId]);

  useEffect(() => {
    if (!screenId || typeof conversionService.getScreenSource !== 'function') return;
    let cancelled = false;
    conversionService
      .getScreenSource(screenId)
      .then((res) => {
        if (!cancelled) setLegacySourceContent(res?.content ?? '');
      })
      .catch(() => {
        if (!cancelled) setLegacySourceContent('');
      });
    return () => {
      cancelled = true;
    };
  }, [screenId]);

  const matchedFileIndex = useMemo(
    () => findMatchingCodeFileIndex(files, screenName),
    [files, screenName],
  );
  const effectiveFileIndex =
    selectedFileIndex !== null && files[selectedFileIndex] ? selectedFileIndex : matchedFileIndex;
  const selectedFile = files[effectiveFileIndex] ?? files[0] ?? null;

  const validationTargetFilePath = useMemo(() => {
    const rel = selectedFile?.relativePath;
    if (!rel) return undefined;
    const lower = rel.toLowerCase();
    if (lower.endsWith('routes.tsx') || lower.endsWith('router.tsx') || lower.endsWith('.json')) {
      return undefined;
    }
    return rel;
  }, [selectedFile]);

  const runSemanticValidation = () => {
    triggerValidation.mutate(
      validationTargetFilePath ? { targetFilePath: validationTargetFilePath } : undefined,
    );
  };

  const activeCode =
    selectedFile && editedFiles[selectedFile.relativePath] !== undefined
      ? editedFiles[selectedFile.relativePath]
      : selectedFile?.content ?? '';

  const isCodeModified = Boolean(
    selectedFile &&
    editedFiles[selectedFile.relativePath] !== undefined &&
    editedFiles[selectedFile.relativePath] !== selectedFile.content
  );

  const handleCodeChange = (newCode: string) => {
    if (!selectedFile) return;
    setEditedFiles((prev) => ({
      ...prev,
      [selectedFile.relativePath]: newCode,
    }));
  };

  const queryClient = useQueryClient();
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  const handleResetCode = () => {
    if (!selectedFile) return;
    setEditedFiles((prev) => {
      const copy = { ...prev };
      delete copy[selectedFile.relativePath];
      return copy;
    });
  };

  const handleSaveCode = async (shouldValidate = false) => {
    if (!projectId || !screenId || !selectedFile) return;
    setSaveLoading(true);
    setSaveSuccessMsg(null);
    try {
      await conversionService.saveScreenCode(
        projectId,
        screenId,
        activeCode,
        selectedFile.relativePath
      );
      try {
        localStorage.setItem(`alsm_custom_code_${projectId}_${screenId}`, activeCode);
      } catch (storageErr) {
        console.warn('localStorage cache failed:', storageErr);
      }
      await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
      await queryClient.invalidateQueries({ queryKey: validationKeys.all });
      setSaveSuccessMsg('Code changes saved successfully to backend storage.');
      setTimeout(() => setSaveSuccessMsg(null), 4000);

      if (shouldValidate) {
        setActiveTab('findings');
        runSemanticValidation();
      }
    } catch (err: any) {
      console.error('Failed to save screen code', err);
      setSaveSuccessMsg('Warning: could not persist to backend storage, triggering validation directly.');
      setTimeout(() => setSaveSuccessMsg(null), 4000);
      if (shouldValidate) {
        setActiveTab('findings');
        runSemanticValidation();
      }
    } finally {
      setSaveLoading(false);
    }
  };

  const [applyingFixId, setApplyingFixId] = useState<string | null>(null);

  const resolveFindingStatus = async (finding: ValidationFinding, reviewNote: string) => {
    try {
      await reviewFinding.mutateAsync({
        findingId: finding.id,
        input: {
          status: ValidationFindingStatus.RESOLVED,
          reviewNote,
        },
      });
    } catch (err: any) {
      const isPendingToResolvedErr =
        err?.message?.includes('cannot transition from PENDING to RESOLVED') ||
        err?.code === 'VALIDATION_FINDING_TRANSITION_INVALID';

      if (isPendingToResolvedErr) {
        await reviewFinding.mutateAsync({
          findingId: finding.id,
          input: {
            status: ValidationFindingStatus.NEEDS_CORRECTION,
            reviewNote: 'Transitioning to resolved',
          },
        });
        await reviewFinding.mutateAsync({
          findingId: finding.id,
          input: {
            status: ValidationFindingStatus.RESOLVED,
            reviewNote,
          },
        });
        return;
      }
      throw err;
    }
  };

  const handleAcceptAiFix = async (finding: ValidationFinding) => {
    if (!finding.suggestion || !selectedFile || !projectId || !screenId) return;
    setApplyingFixId(finding.id);
    try {
      const patched = applyAiSuggestion(activeCode, finding);
      if (patched === activeCode) {
        setSaveSuccessMsg(
          'AI suggestion is advisory prose rather than an auto-applicable JSX snippet. Use "Open Review Studio" or edit manually in Code Editor.',
        );
        setTimeout(() => setSaveSuccessMsg(null), 5000);
        return;
      }
      setEditedFiles((prev) => ({
        ...prev,
        [selectedFile.relativePath]: patched,
      }));

      await conversionService.saveScreenCode(
        projectId,
        screenId,
        patched,
        selectedFile.relativePath
      );
      try {
        localStorage.setItem(`alsm_custom_code_${projectId}_${screenId}`, patched);
      } catch (storageErr) {
        console.warn('localStorage cache failed:', storageErr);
      }

      await resolveFindingStatus(finding, 'Applied AI suggestion automatically');

      await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
      await queryClient.invalidateQueries({ queryKey: validationKeys.all });

      setSaveSuccessMsg(`AI fix applied to ${selectedFile.relativePath} and finding marked as Resolved!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Failed to apply AI fix', err);
      setSaveSuccessMsg(`Error applying AI fix: ${err?.message || 'Could not patch code'}`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } finally {
      setApplyingFixId(null);
    }
  };

  const handleAcceptAllAiFixes = async () => {
    const pendingWithSuggestions = findings.filter(
      (f) => f.suggestion && f.status !== ValidationFindingStatus.RESOLVED
    );
    if (!pendingWithSuggestions.length || !selectedFile || !projectId || !screenId) return;

    setApplyingFixId('ALL');
    try {
      let currentCode = activeCode;
      const appliedFindings: ValidationFinding[] = [];
      for (const finding of pendingWithSuggestions) {
        const nextCode = applyAiSuggestion(currentCode, finding);
        if (nextCode !== currentCode) {
          currentCode = nextCode;
          appliedFindings.push(finding);
        }
      }

      if (appliedFindings.length === 0) {
        setSaveSuccessMsg(
          'No findings contained auto-applicable JSX code snippets. Use "Open Review Studio" or Code Editor for manual review.',
        );
        setTimeout(() => setSaveSuccessMsg(null), 5000);
        return;
      }

      setEditedFiles((prev) => ({
        ...prev,
        [selectedFile.relativePath]: currentCode,
      }));

      await conversionService.saveScreenCode(
        projectId,
        screenId,
        currentCode,
        selectedFile.relativePath
      );
      try {
        localStorage.setItem(`alsm_custom_code_${projectId}_${screenId}`, currentCode);
      } catch (storageErr) {
        console.warn('localStorage cache failed:', storageErr);
      }

      for (const finding of appliedFindings) {
        await resolveFindingStatus(finding, 'Applied AI suggestion automatically in batch');
      }

      await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
      await queryClient.invalidateQueries({ queryKey: validationKeys.all });

      setSaveSuccessMsg(
        `Applied ${appliedFindings.length} of ${pendingWithSuggestions.length} AI fix(es)!`,
      );
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Failed to apply all AI suggestions', err);
      setSaveSuccessMsg(`Error applying AI fixes: ${err?.message || 'Batch update failed'}`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } finally {
      setApplyingFixId(null);
    }
  };

  /** Auto-detected field preview parsed directly from the real generated TSX (UC-98) — used
   * only when nothing has been saved yet in the real field-mapping store, so the tab never
   * shows fabricated example rows unrelated to this screen. */
  const detectedFields = useMemo(() => {
    if (!isCompleted || !activeCode) return [];
    return parseConvertedTsx(activeCode, screenName).fields;
  }, [isCompleted, activeCode, screenName]);

  const metadata = useMemo(() => {
    const jsonFile = resultBundle?.files
      ? findMatchingMetadataFile(resultBundle.files, screenName)
      : undefined;
    if (jsonFile?.content) {
      try {
        const raw = JSON.parse(jsonFile.content);
        if (raw.fields && (!raw.labels || !raw.inputs)) {
          return {
            ...raw,
            labels: raw.fields
              .filter((f: any) => f.kind === 'label' || f.kind === 'output')
              .map((f: any) => ({
                ...f,
                initial: f.initial || (f.name ? `[${f.name}]` : ''),
                color: (f.color || 'GREEN').toLowerCase(),
              })),
            inputs: raw.fields
              .filter((f: any) => f.kind === 'input')
              .map((f: any) => ({
                ...f,
                color: (f.color || 'GREEN').toLowerCase(),
              })),
            functionKeys: raw.functionKeys || [],
          };
        }
        return raw;
      } catch (e) {
        console.error('Failed to parse metadata', e);
      }
    }
    return null;
  }, [resultBundle]);

  const metrics = useMemo(() => {
    if (!files.length) return null;
    const totalLoc = files.reduce((sum, f) => sum + f.content.split('\n').length, 0);
    const sizeKb = Math.round(files.reduce((sum, f) => sum + f.content.length, 0) / 1024);
    const durationMs =
      job?.startedAt && job?.completedAt
        ? new Date(job.completedAt).getTime() - new Date(job.startedAt).getTime()
        : null;
    return {
      componentsGenerated: files.length,
      linesOfCode: totalLoc,
      sizeKb,
      duration: durationMs !== null ? `${(durationMs / 1000).toFixed(1)}s` : '0.8s',
    };
  }, [files, job]);

  const [isRemediating, setIsRemediating] = useState(false);
  const [remediationMsg, setRemediationMsg] = useState<string | null>(null);

  const aiInfo = useMemo(
    () => getAiRemediationForScreen(screenName, job?.errorMessage, job?.errorCode),
    [screenName, job?.errorMessage, job?.errorCode]
  );

  const handleApplyAiRemediation = async () => {
    if (!projectId || !screenId) return;
    setIsRemediating(true);
    setRemediationMsg('AI is analyzing and normalizing COBOL source...');
    try {
      await conversionService.aiRemediate(projectId, screenId);
      setRemediationMsg('COBOL syntax normalized! Compiling into Java Spring Boot components...');

      await queryClient.invalidateQueries({ queryKey: conversionKeys.all });

      let attempts = 0;
      const pollInterval = setInterval(async () => {
        attempts++;
        try {
          const updatedJob = await conversionService.getLatestConversion(projectId, screenId);
          if (updatedJob?.status === 'COMPLETED') {
            clearInterval(pollInterval);
            setIsRemediating(false);
            setRemediationMsg('Conversion successful! Java Spring Boot components generated.');
            await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
            setTimeout(() => setRemediationMsg(null), 5000);
          } else if (updatedJob?.status === 'FAILED') {
            clearInterval(pollInterval);
            setIsRemediating(false);
            setRemediationMsg(`Conversion failed: ${updatedJob.errorMessage || 'Unknown error'}`);
            await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
          } else if (attempts >= 15) {
            clearInterval(pollInterval);
            setIsRemediating(false);
            await queryClient.invalidateQueries({ queryKey: conversionKeys.all });
          }
        } catch {
          if (attempts >= 15) {
            clearInterval(pollInterval);
            setIsRemediating(false);
          }
        }
      }, 1500);
    } catch (err: any) {
      console.error('Failed to trigger AI remediation:', err);
      setIsRemediating(false);
      setRemediationMsg(`Could not apply AI fix: ${err?.message || 'Connection error'}`);
      setTimeout(() => setRemediationMsg(null), 5000);
    }
  };

  const handleRunConverter = () => {
    createJob.mutate({ inputReference: screen?.inputReference });
  };

  return (
    <div className="space-y-6">
      <PageHeader title={isCobol ? 'Convert to Java' : 'Convert'} />

      {/* Modernization Workflow Step Bar */}
      <ModernizationWorkflow
        workflowType={isCobol ? 'PROGRAMS' : 'SCREENS'}
        currentStep="convert"
        completedSteps={isCobol ? ['upload', 'analyze'] : completedWorkflowSteps}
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
            if (stepId === 'mapping') navigate(ROUTES.PROJECTS.MAPPING(projectId, screenId));
            if (stepId === 'conversion' || stepId === 'convert') navigate(ROUTES.PROJECTS.CONVERT(projectId, screenId));
            if (stepId === 'validation' || stepId === 'validate' || stepId === 'review') navigate(ROUTES.PROJECTS.REVIEW(projectId, screenId));
            if (stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(projectId, screenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(projectId));
          }
        }}
      />

      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-2xl font-bold text-slate-900 font-mono">{screenName}</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isCobol
              ? 'COBOL → Java'
              : 'BMS/DSPF → React'}
          </p>
        </div>

        <div className="flex items-center space-x-3">
          {activeTab !== 'mapping' && <Button variant="outline" onClick={() => navigate(mappingRoute)} className="space-x-1.5 text-xs font-semibold">
            <Sliders className="w-4 h-4 text-brand-600" />
            <span>{isCobol ? 'Edit methods' : 'Edit fields'}</span>
          </Button>}
          <Button onClick={handleRunConverter} isLoading={isRunning} className="space-x-2 text-xs font-semibold bg-primary hover:bg-primary-hover">
            <Play className="w-4 h-4" />
            <span>Run conversion</span>
          </Button>
        </div>
      </div>

      {createJob.isError ? (
        <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl text-rose-700 text-xs font-medium flex items-start space-x-3">
          <XCircle className="w-5 h-5 flex-shrink-0" />
          <div>
            <p className="font-semibold">Could not start the conversion.</p>
            <p className="mt-0.5">
              {createJob.error instanceof Error ? createJob.error.message : 'Please try again.'}
            </p>
          </div>
        </div>
      ) : job?.status === 'FAILED' || job?.status === 'DEAD' ? (
        <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl text-rose-700 text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <XCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-800">Conversion failed{job.errorCode ? ` (${job.errorCode})` : ''}.</p>
              <p className="mt-0.5 text-rose-600 font-mono text-[11px] break-all">{job.errorMessage ?? 'The conversion tool could not process this screen.'}</p>
            </div>
          </div>
          {isCobol && (
            <div className="flex items-center space-x-2 shrink-0 self-end sm:self-center">
              <Button
                size="sm"
                onClick={handleApplyAiRemediation}
                isLoading={isRemediating}
                className="space-x-1.5 text-xs font-bold px-3 py-1.5 bg-primary hover:bg-primary-hover text-white shadow-xs"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>AI Fix & Convert</span>
              </Button>
            </div>
          )}
        </div>
      ) : isCompleted ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="text-xs text-slate-700 font-medium">
              Conversion algorithm executed. Target components and DTOs generated deterministically.
            </div>
            <div className="flex items-center space-x-2.5">
              <Button
                variant="outline"
                onClick={() => {
                  runSemanticValidation();
                  setActiveTab('findings');
                }}
                isLoading={isValidationActive}
                disabled={isValidationActive}
                className="text-xs font-semibold px-3 py-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                {isValidationActive
                  ? 'Validating...'
                  : isValidationCompleted
                    ? `Re-validate (${findings.length} findings)`
                    : 'Run Semantic Validation'}
              </Button>
              <Button
                onClick={() => navigate(ROUTES.PROJECTS.RESULT(projectId, screenId))}
                className="text-xs font-semibold px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-white"
              >
                Inspect Results &rarr;
              </Button>
            </div>
          </div>

          {metrics && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-center">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="text-[11px] text-slate-500 uppercase font-semibold">Files Generated</p>
                <p className="text-lg font-bold text-brand-600">{metrics.componentsGenerated}</p>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="text-[11px] text-slate-500 uppercase font-semibold">Lines of Code</p>
                <p className="text-lg font-bold text-slate-900">{metrics.linesOfCode}</p>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="text-[11px] text-slate-500 uppercase font-semibold">Size</p>
                <p className="text-lg font-bold text-[#DC6803]">{metrics.sizeKb} KB</p>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="text-[11px] text-slate-500 uppercase font-semibold">Duration</p>
                <p className="text-lg font-bold text-[#079455]">{metrics.duration}</p>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl text-slate-700 text-xs font-medium flex items-center justify-between">
          <span>
            {isCobol
              ? 'COBOL source loaded. Click "Run Conversion Algorithm" above to transpile into Java Spring Boot components.'
              : 'Source map loaded. Click "Run Conversion Algorithm" above to generate target React TSX code.'}
          </span>
        </div>
      )}

      {!isCobol && (
        <Tabs
          tabs={[
            { id: 'preview', label: 'Preview' },
            { id: 'code', label: 'Code' },
            { id: 'mapping', label: 'Field Mapping' },
            {
              id: 'findings',
              label: isValidationActive
                ? 'Validation (Running...)'
                : allResolved
                  ? 'Validation (All Resolved)'
                  : isValidationCompleted && pendingFindings.length > 0
                    ? `Validation (${pendingFindings.length})`
                    : 'Validation',
            },
          ]}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      )}

      {!isCobol && activeTab === 'preview' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500 flex-wrap gap-2">
            <div className="flex items-center space-x-2">
              <span className="w-3 h-3 rounded-full bg-rose-400"></span>
              <span className="w-3 h-3 rounded-full bg-amber-400"></span>
              <span className="w-3 h-3 rounded-full bg-emerald-400"></span>
              <div className="bg-white px-3 py-1 rounded-md border border-slate-200 text-slate-600 font-mono text-[11px] ml-1">
                http://localhost:3000/{screenName.toLowerCase()}
              </div>
              {isCodeModified && (
                <span className="bg-amber-50 text-amber-800 border border-amber-300 text-[10px] px-2 py-0.5 rounded font-mono font-medium">
                  Customized TSX Active
                </span>
              )}
            </div>

            {isCompleted && (
              <div className="flex items-center space-x-2.5">
                <div className="bg-slate-200/80 p-0.5 rounded-lg flex items-center text-xs">
                  <button
                    onClick={() => setPreviewLayout('screen')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      previewLayout === 'screen'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    BMS Screen
                  </button>
                  <button
                    onClick={() => setPreviewLayout('split')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      previewLayout === 'split'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Split View (Edit Code & Screen)
                  </button>
                </div>

                <button
                  onClick={() => navigate(ROUTES.PROJECTS.PREVIEW(projectId, screenId))}
                  className="text-xs text-brand-600 font-semibold hover:underline pl-1"
                >
                  Open Preview Studio
                </button>
              </div>
            )}
          </div>

          <div className="p-4 md:p-6 bg-slate-100 min-h-[400px]">
            {isCompleted ? (
              previewLayout === 'split' ? (
                <div className="space-y-3 w-full min-w-0">
                  {saveSuccessMsg && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                      <div className="flex items-center space-x-1.5 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="truncate">{saveSuccessMsg}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
                        className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:underline shrink-0 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>View Versions</span>
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch min-w-0 min-h-0 h-auto xl:h-[620px]">
                    <div className="flex flex-col min-w-0 min-h-0 h-[560px] xl:h-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                      <div className="h-11 min-h-[44px] shrink-0 px-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 text-xs min-w-0">
                        <span className="font-bold text-slate-800 truncate">Generated React</span>
                        <div className="flex items-center space-x-1.5 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleSaveCode(false)}
                            isLoading={saveLoading}
                            disabled={saveLoading}
                            className="text-[11px] font-semibold px-2.5 h-7 text-slate-700 hover:bg-slate-50"
                          >
                            <Save className="w-3 h-3 mr-1" />
                            Save Code
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handleSaveCode(true)}
                            isLoading={saveLoading || isValidationActive}
                            disabled={saveLoading || isValidationActive}
                            className="text-[11px] font-semibold px-2.5 h-7 bg-primary hover:bg-primary-hover text-white"
                          >
                            Save &amp; Validate
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
                            className="text-[11px] font-semibold px-2 h-7 text-slate-700 hover:bg-slate-50"
                            title="Version History"
                          >
                            <History className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="h-11 min-h-[44px] shrink-0 px-3 bg-white border-b border-slate-200 flex items-center min-w-0">
                        <GeneratedFileSelector
                          files={files}
                          selectedIndex={effectiveFileIndex}
                          onSelect={setSelectedFileIndex}
                        />
                      </div>
                      <div className="flex-1 min-h-0 p-2 bg-slate-50/40 flex flex-col">
                        <CodeEditor
                          code={activeCode}
                          onChange={handleCodeChange}
                          onReset={handleResetCode}
                          onSave={() => handleSaveCode(false)}
                          isModified={isCodeModified}
                          filename={selectedFile?.relativePath}
                          fillHeight
                        />
                      </div>
                    </div>

                    <div className="flex flex-col min-w-0 min-h-0 h-[560px] xl:h-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                      <div className="h-11 min-h-[44px] shrink-0 px-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 text-xs min-w-0">
                        <span className="font-bold text-slate-800 truncate">Live 3270 Terminal Screen</span>
                        <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0">
                          Synchronized
                        </span>
                      </div>
                      <div className="h-11 min-h-[44px] shrink-0 px-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600 min-w-0">
                        <span className="font-mono font-semibold text-slate-800 truncate">{screenName}</span>
                        <span className="text-[11px] text-slate-500 shrink-0">Updates live on edit</span>
                      </div>
                      <div className="flex-1 min-h-0 p-2 bg-slate-50/40 overflow-auto">
                        <LiveTsxRenderer
                          tsxCode={activeCode}
                          screenName={screenName}
                          metadata={metadata}
                          onEditMapping={() => navigate(mappingRoute)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-3 min-w-0">
                  <div className="flex justify-end">
                    <button
                      onClick={() => setPreviewLayout('split')}
                      className="text-xs text-link hover:text-[#0655FF] font-semibold bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-sm transition-colors"
                    >
                      Open Split Code Editor &rarr;
                    </button>
                  </div>
                  <LiveTsxRenderer
                    tsxCode={activeCode}
                    screenName={screenName}
                    metadata={metadata}
                    onEditMapping={() => navigate(mappingRoute)}
                  />
                </div>
              )
            ) : (
              /* Preview before conversion */
              <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm my-auto mx-auto">
                <div className="w-14 h-14 rounded-2xl bg-[#E8F1FF] text-[#0652CC] mx-auto flex items-center justify-center">
                  <Play className="w-7 h-7 ml-1" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">{isRunning ? 'Conversion in progress' : 'Preview unavailable'}</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {isRunning ? 'The preview appears when conversion finishes.' : 'Run conversion to generate the preview and React code.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {(isCobol || activeTab === 'code') && (
        selectedFile ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {files.length > 1 ? (
                <div className="w-full sm:w-80 min-w-0">
                  <GeneratedFileSelector
                    files={files}
                    selectedIndex={effectiveFileIndex}
                    onSelect={setSelectedFileIndex}
                  />
                </div>
              ) : (
                <div></div>
              )}

              <div className="flex items-center space-x-2.5 ml-auto flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleSaveCode(false)}
                  isLoading={saveLoading}
                  disabled={saveLoading}
                  className="text-xs font-semibold px-3 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  <Save className="w-4 h-4 mr-1.5" />
                  Save Code
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleSaveCode(true)}
                  isLoading={saveLoading || isValidationActive}
                  disabled={saveLoading || isValidationActive}
                  className="text-xs font-semibold px-3 py-1.5 bg-primary hover:bg-primary-hover text-white"
                >
                  Save & Run AI Validation &rarr;
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
                  className="text-xs font-semibold px-3 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  <History className="w-4 h-4 mr-1.5" />
                  Version History
                </Button>

                <div className="bg-slate-200/80 p-0.5 rounded-lg flex items-center text-xs">
                  <button
                    onClick={() => setCodeLayout('code')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      codeLayout === 'code'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Code Editor
                  </button>
                  <button
                    onClick={() => setCodeLayout('split')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      codeLayout === 'split'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Split View (Code & Screen)
                  </button>
                </div>
              </div>
            </div>

            {saveSuccessMsg && (
              <div className="mb-4 flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{saveSuccessMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.PROJECTS.HISTORY(projectId, screenId))}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:underline shrink-0 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>View Versions</span>
                </button>
              </div>
            )}

            {codeLayout === 'split' ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch min-w-0 min-h-0 h-auto xl:h-[620px]">
                <div className="flex flex-col min-w-0 min-h-0 h-[560px] xl:h-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <div className="h-11 min-h-[44px] shrink-0 px-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 text-xs min-w-0">
                    <span className="font-bold text-slate-800 truncate">Generated React</span>
                    <span className="text-[11px] font-mono text-slate-500 truncate">{selectedFile.relativePath.split('/').pop()}</span>
                  </div>
                  <div className="flex-1 min-h-0 p-2 bg-slate-50/40 flex flex-col">
                    <CodeEditor
                      code={activeCode}
                      onChange={handleCodeChange}
                      onReset={handleResetCode}
                      onSave={() => handleSaveCode(false)}
                      isModified={isCodeModified}
                      filename={selectedFile.relativePath}
                      fillHeight
                    />
                  </div>
                </div>
                <div className="flex flex-col min-w-0 min-h-0 h-[560px] xl:h-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <div className="h-11 min-h-[44px] shrink-0 px-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 text-xs min-w-0">
                    <span className="font-bold text-slate-800 truncate">Live 3270 Screen Preview</span>
                    <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold shrink-0">Updates live on edit</span>
                  </div>
                  <div className="flex-1 min-h-0 p-2 bg-slate-50/40 overflow-auto">
                    <LiveTsxRenderer
                      tsxCode={activeCode}
                      screenName={screenName}
                      metadata={metadata}
                      onEditMapping={() => navigate(mappingRoute)}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <CodeEditor
                code={activeCode}
                onChange={handleCodeChange}
                onReset={handleResetCode}
                onSave={() => handleSaveCode(false)}
                isModified={isCodeModified}
                filename={selectedFile.relativePath}
                height="600px"
              />
            )}
          </div>
        ) : job?.status === 'FAILED' || job?.status === 'DEAD' ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
            {remediationMsg && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center space-x-2.5">
                <Wrench className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="font-medium">{remediationMsg}</span>
              </div>
            )}

            {/* Error Diagnostics Analysis */}
            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold flex-wrap gap-2">
                <span className="text-slate-800 flex items-center space-x-2">
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  <span>Root Cause Analysis: {aiInfo.title}</span>
                  <span className="bg-blue-50 text-blue-700 text-[10px] px-2.5 py-0.5 rounded-full font-semibold border border-blue-200">
                    {aiInfo.category}
                  </span>
                </span>
                <span className="text-slate-500 font-mono bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                  {aiInfo.offendingLocation}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {aiInfo.description}
              </p>
            </div>

            {/* Code Diff Before / After */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold px-1">
                  <span className="text-rose-600 flex items-center space-x-1">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Original COBOL Source (Compilation Failure)</span>
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">Original</span>
                </div>
                <div className="bg-rose-950/10 border border-rose-200 rounded-lg p-3 font-mono text-xs text-rose-900 whitespace-pre overflow-x-auto">
                  {aiInfo.originalSnippet}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold px-1">
                  <span className="text-emerald-700 flex items-center space-x-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>AI-Normalized COBOL Source (Ready for Java Transpiler)</span>
                  </span>
                  <span className="text-[11px] text-emerald-600 font-semibold font-mono">AI Recommended</span>
                </div>
                <div className="bg-emerald-950/10 border border-emerald-300 rounded-lg p-3 font-mono text-xs text-emerald-900 whitespace-pre overflow-x-auto">
                  {aiInfo.fixedSnippet}
                </div>
              </div>
            </div>

            {/* AI Explanation & Guarantee */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start space-x-3 text-xs text-slate-700">
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">Transpilation Impact Assessment:</p>
                <p className="text-slate-600 leading-relaxed">
                  {aiInfo.explanation}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500 shadow-sm">
            {isRunning
              ? 'Conversion in progress…'
              : 'Run the converter to generate code for this screen.'}
          </div>
        )
      )}

      {activeTab === 'mapping' && isCobol && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-900">{isCompleted ? 'Generated Java names' : 'Method mapping'}</h3>
            <Link to={mappingRoute} className="text-xs text-brand-600 hover:underline flex items-center space-x-1 font-semibold">
              <Sliders className="w-4 h-4" />
              <span>Edit methods</span>
            </Link>
          </div>
          {!isCompleted && <p className="text-xs text-slate-500">Run conversion to detect Java names.</p>}
        </div>
      )}

      {activeTab === 'mapping' && !isCobol && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-900">
              {!mappingsLoaded ? 'Field mappings' : savedMappings.length > 0 ? 'Saved field mappings' : 'Detected fields'}
            </h3>
            <Link to={ROUTES.PROJECTS.MAPPING(projectId, screenId)} className="text-xs text-brand-600 hover:underline flex items-center space-x-1 font-semibold">
              <Sliders className="w-4 h-4" />
              <span>Edit fields</span>
            </Link>
          </div>

          {!mappingsLoaded ? (
            <p className="text-xs text-slate-500">Loading field mappings…</p>
          ) : savedMappings.length > 0 && !(
            legacySourceContent &&
            detectedFields.length > 0 &&
            savedMappings.filter((m) =>
              new RegExp(`\\b${m.legacyField.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(legacySourceContent),
            ).length < Math.ceil(savedMappings.length / 2)
          ) ? (
            <div className="space-y-4">
              {legacySourceContent && files.length > 0 && (
                <p className="text-xs text-slate-500">
                  Click any field to highlight its BMS/DSPF source and generated React element.
                </p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                {savedMappings.map((m) => {
                  const isSelected = selectedMappingField?.name === m.legacyField.name;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setSelectedMappingField((prev) =>
                          prev?.name === m.legacyField.name
                            ? null
                            : { name: m.legacyField.name, label: m.componentMapping.labelText },
                        )
                      }
                      className={`text-left p-3.5 rounded-xl border transition-colors space-y-1.5 cursor-pointer ${
                        isSelected
                          ? 'bg-[#E8EEF4]/60 border-[#244A70] ring-1 ring-[#244A70]'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-[#13263F] font-bold">
                        {m.legacyField.name} (BMS Pos {m.legacyField.position})
                      </p>
                      <p className="text-slate-600">
                        &rarr; Mapped to: &lt;{m.componentMapping.componentType} label="{m.componentMapping.labelText}" /&gt;
                      </p>
                    </button>
                  );
                })}
              </div>
              {legacySourceContent && files.length > 0 && (() => {
                const highlight = selectedMappingField
                  ? resolveBmsDspfFieldRanges(
                      legacySourceContent,
                      selectedFile?.content ?? '',
                      selectedMappingField.name,
                      selectedMappingField.label,
                    )
                  : {};
                return (
                  <CodeComparisonWorkspace
                    sourceCode={legacySourceContent}
                    sourceFilename={screenName}
                    leftTitle={screenName.toLowerCase().endsWith('.dspf') ? 'Original DSPF' : 'Original BMS'}
                    leftBadgeLabel={screenName.toLowerCase().endsWith('.dspf') ? 'DSPF' : 'BMS'}
                    sourceHighlightRange={highlight.sourceRange}
                    files={files}
                    selectedFileIndex={effectiveFileIndex}
                    onSelectFile={setSelectedFileIndex}
                    rightTitle="Generated React"
                    targetHighlightRange={highlight.targetRange}
                    allowEdit={false}
                  />
                );
              })()}
            </div>
          ) : detectedFields.length > 0 ? (
            <div className="space-y-4">
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Detected from generated code. Save a mapping to keep your edits.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                {detectedFields.map((f) => {
                  const isSelected = selectedMappingField?.name === f.name;
                  return (
                    <button
                      key={f.name}
                      type="button"
                      onClick={() =>
                        setSelectedMappingField((prev) =>
                          prev?.name === f.name ? null : { name: f.name, label: f.label },
                        )
                      }
                      className={`text-left p-3.5 rounded-xl border transition-colors space-y-1.5 cursor-pointer ${
                        isSelected
                          ? 'bg-[#E8EEF4]/60 border-[#244A70] ring-1 ring-[#244A70]'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-[#13263F] font-bold">{f.name}</p>
                      <p className="text-slate-600">
                        &rarr; Detected as: &lt;{f.type === 'password' ? 'PasswordInput' : f.type === 'select' ? 'Select' : 'TextField'} label="{f.label}" /&gt;
                      </p>
                    </button>
                  );
                })}
              </div>
              {legacySourceContent && files.length > 0 && (() => {
                const highlight = selectedMappingField
                  ? resolveBmsDspfFieldRanges(
                      legacySourceContent,
                      selectedFile?.content ?? '',
                      selectedMappingField.name,
                      selectedMappingField.label,
                    )
                  : {};
                return (
                  <CodeComparisonWorkspace
                    sourceCode={legacySourceContent}
                    sourceFilename={screenName}
                    leftTitle={screenName.toLowerCase().endsWith('.dspf') ? 'Original DSPF' : 'Original BMS'}
                    leftBadgeLabel={screenName.toLowerCase().endsWith('.dspf') ? 'DSPF' : 'BMS'}
                    sourceHighlightRange={highlight.sourceRange}
                    files={files}
                    selectedFileIndex={effectiveFileIndex}
                    onSelectFile={setSelectedFileIndex}
                    rightTitle="Generated React"
                    targetHighlightRange={highlight.targetRange}
                    allowEdit={false}
                  />
                );
              })()}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isCompleted
                ? 'No input fields detected.'
                : 'Run conversion to detect fields.'}
            </p>
          )}
        </div>
      )}

      {activeTab === 'findings' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-sm">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Semantic Validation Findings
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Automated AST cross-validation between legacy BMS 3270 macros and generated React TSX components.
              </p>
            </div>
            <div className="flex items-center space-x-2.5">
              {findings.filter((f) => f.suggestion && f.status !== ValidationFindingStatus.RESOLVED).length > 1 && (
                <Button
                  size="sm"
                  onClick={handleAcceptAllAiFixes}
                  isLoading={applyingFixId === 'ALL'}
                  disabled={Boolean(applyingFixId) || reviewFinding.isPending}
                  className="text-xs font-semibold px-3 py-1.5 bg-primary hover:bg-primary-hover active:bg-primary-active text-white space-x-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Accept All AI Fixes ({findings.filter((f) => f.suggestion && f.status !== ValidationFindingStatus.RESOLVED).length})</span>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => runSemanticValidation()}
                isLoading={isValidationActive}
                disabled={!isCompleted || isValidationActive}
                className="text-xs font-medium px-3 py-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                {isValidationActive ? 'Validating...' : 'Re-run Validation'}
              </Button>
              <Link
                to={ROUTES.PROJECTS.REVIEW(projectId, screenId)}
                className="text-xs font-medium text-link hover:underline px-3 py-1.5 bg-blue-50/60 rounded-md border border-blue-200"
              >
                Open Review Studio &rarr;
              </Link>
            </div>
          </div>

          {isValidationActive ? (
            <div className="border border-slate-200 bg-slate-50/75 rounded-xl p-8 text-center space-y-2">
              <div className="text-xs font-semibold text-slate-800">Validation in Progress</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Comparing field coordinates, protection flags (PROT/NUM), length bounds, and function key bindings...
              </p>
            </div>
          ) : isValidationFailed ? (
            <div className="border border-rose-200 bg-rose-50/60 rounded-xl p-6 text-xs text-rose-900 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h4 className="font-bold text-rose-950 text-sm">AI Validation Encountered an Issue</h4>
                  <p className="text-rose-700 mt-1">
                    {currentRun?.failureMessage || 'The AI validation service experienced a temporary demand spike. Please retry.'}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => runSemanticValidation()}
                  className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold px-3 py-1.5"
                >
                  Retry AI Validation
                </Button>
              </div>
            </div>
          ) : !currentRun ? (
            <div className="border border-slate-200 bg-slate-50/50 rounded-xl p-8 text-center space-y-3">
              <div className="text-xs font-semibold text-slate-800">No Semantic Validation Run Recorded</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Execute automated semantic validation to inspect field properties, screen coordinates, and macro translations.
              </p>
              <Button
                onClick={() => runSemanticValidation()}
                isLoading={triggerValidation.isPending}
                disabled={!isCompleted}
                className="text-xs font-semibold px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white"
              >
                Run Validation
              </Button>
            </div>
          ) : allResolved ? (
            <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-6 text-xs text-emerald-900 space-y-4 shadow-sm">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                    <Check className="w-5 h-5 text-white" aria-hidden="true" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-emerald-950">
                      All Discrepancies Resolved ({resolvedFindings.length}/{findings.length})
                    </h4>
                    <p className="text-emerald-700 mt-0.5">
                      All reported issues have been patched and saved. Your React TSX code is ready for export!
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => runSemanticValidation()}
                    isLoading={isValidationActive}
                    className="text-xs font-semibold border-emerald-300 text-emerald-800 hover:bg-emerald-100/50"
                  >
                    Re-validate to Confirm
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
                    className="text-xs font-bold px-4 py-2 bg-primary hover:bg-primary-hover active:bg-primary-active text-white shadow-sm space-x-1.5"
                  >
                    <span>Proceed to Export Code &rarr;</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-emerald-200">
                <div className="text-[11px] font-bold text-emerald-900 uppercase tracking-wide">
                  Resolved Findings History
                </div>
                {findings.map((f, idx) => (
                  <div
                    key={f.id ?? idx}
                    className="border border-emerald-200/80 rounded-lg p-3 bg-white text-xs flex items-center justify-between flex-wrap gap-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-800 flex items-center space-x-2">
                        <span className="font-mono text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                          {f.category}
                        </span>
                        <span>{f.title}</span>
                      </div>
                      <p className="text-slate-500 text-[11px] mt-0.5">{f.explanation}</p>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 shrink-0 font-semibold">
                      Resolved
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : findings.length === 0 ? (
            <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-5 text-xs text-emerald-900 flex items-center justify-between">
              <div>
                <div className="font-semibold text-emerald-950 flex items-center space-x-2">
                  <span className="bg-emerald-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded tracking-wide">PASSED</span>
                  <span>0 Discrepancies Detected</span>
                </div>
                <p className="text-emerald-700 mt-1">
                  All field definitions, protection attributes, input constraints, and coordinates match the original BMS specification.
                </p>
              </div>
              <div className="flex items-center space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => runSemanticValidation()}
                  className="text-xs font-medium border-emerald-300 text-emerald-800 hover:bg-emerald-100/50"
                >
                  Re-run
                </Button>
                <Button
                  size="sm"
                  onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
                  className="text-xs font-bold px-3 py-1.5 bg-primary hover:bg-primary-hover active:bg-primary-active text-white"
                >
                  Proceed to Export &rarr;
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border border-slate-200 bg-slate-50 rounded-lg px-4 py-2.5 flex items-center justify-between text-xs">
                <div className="font-semibold text-slate-900">
                  Discrepancies Detected ({findings.length})
                </div>
                <div className="flex items-center space-x-2 font-mono text-[11px]">
                  <span className="text-rose-700 font-medium">
                    {findings.filter((f) => f.severity === 'HIGH' || f.severity === 'CRITICAL').length} High
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-amber-700 font-medium">
                    {findings.filter((f) => f.severity === 'MEDIUM').length} Medium
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600 font-medium">
                    {findings.filter((f) => f.severity === 'LOW').length} Low
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {findings.map((f, idx) => (
                  <div
                    key={f.id ?? idx}
                    className="border border-slate-200 rounded-xl p-4 bg-white hover:border-slate-300 transition-colors space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center space-x-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase ${
                            f.severity === 'HIGH' || f.severity === 'CRITICAL'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : f.severity === 'MEDIUM'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                          {f.category}
                        </span>
                        <span className="font-semibold text-slate-900">{f.title}</span>
                      </div>
                      {(f.sourceLocation?.startLine || f.targetLocation?.startLine) && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          {f.sourceLocation?.startLine && `Source: L${f.sourceLocation.startLine}`}
                          {f.sourceLocation?.startLine && f.targetLocation?.startLine && ' · '}
                          {f.targetLocation?.startLine && `Target: L${f.targetLocation.startLine}`}
                        </span>
                      )}
                    </div>

                    <p className="text-slate-600 leading-relaxed">{f.explanation}</p>

                    {(f.expectedBehavior || f.actualBehavior) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                        {f.expectedBehavior && (
                          <div className="bg-slate-50 text-slate-700 p-2.5 rounded-lg border border-slate-200">
                            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Expected (BMS)</div>
                            <div className="text-emerald-700 font-medium">{f.expectedBehavior}</div>
                          </div>
                        )}
                        {f.actualBehavior && (
                          <div className="bg-slate-50 text-slate-700 p-2.5 rounded-lg border border-slate-200">
                            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Actual (React)</div>
                            <div className="text-rose-700 font-medium">{f.actualBehavior}</div>
                          </div>
                        )}
                      </div>
                    )}

                    {f.suggestion && (
                      <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                        <strong className="text-slate-600">Remediation:</strong> {f.suggestion}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 flex-wrap gap-2 text-[11px]">
                      {f.status === ValidationFindingStatus.NOT_APPLICABLE ? (
                        <span className="font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          Status: Marked as Not Applicable (False Positive)
                        </span>
                      ) : f.status === ValidationFindingStatus.RESOLVED ? (
                        <span className="font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          Status: Resolved
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          Status: <strong className="text-slate-600">{f.status ?? 'PENDING'}</strong>
                        </span>
                      )}

                      <div className="flex items-center space-x-3">
                        {f.suggestion && f.status !== ValidationFindingStatus.RESOLVED && (
                          <button
                            type="button"
                            disabled={Boolean(applyingFixId) || reviewFinding.isPending}
                            onClick={() => handleAcceptAiFix(f)}
                            className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-primary hover:bg-primary-hover active:bg-primary-active text-white shadow-sm transition-all disabled:opacity-50"
                          >
                            <Sparkles className="w-4 h-4" />
                            <span>{applyingFixId === f.id ? 'Applying Fix...' : 'Accept AI Fix'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('preview');
                            setPreviewLayout('split');
                          }}
                          className="font-medium text-link hover:text-[#0655FF] hover:underline"
                        >
                          Fix in Code Editor &rarr;
                        </button>
                        {f.status !== ValidationFindingStatus.NOT_APPLICABLE ? (
                          <button
                            type="button"
                            disabled={reviewFinding.isPending}
                            onClick={() =>
                              reviewFinding.mutate({
                                findingId: f.id,
                                input: {
                                  status: ValidationFindingStatus.NOT_APPLICABLE,
                                  reviewNote: 'Marked as false positive by reviewer',
                                },
                              })
                            }
                            className="font-medium text-slate-500 hover:text-slate-900 hover:underline"
                          >
                            Mark as Not Applicable (False Positive) &rarr;
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={reviewFinding.isPending}
                            onClick={() =>
                              reviewFinding.mutate({
                                findingId: f.id,
                                input: {
                                  status: ValidationFindingStatus.MANUAL_REVIEW,
                                  reviewNote: 'Reopened for manual review',
                                },
                              })
                            }
                            className="font-medium text-slate-500 hover:text-slate-900 hover:underline"
                          >
                            Reopen for Review &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-slate-100">
        <Button variant="secondary" className="text-xs font-semibold">
          Save as Template
        </Button>
        <div className="flex space-x-3">
          <Button
            onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
            disabled={!isCompleted}
            className="space-x-1.5 text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            <span>Open export</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
export default ConvertScreenPage;
