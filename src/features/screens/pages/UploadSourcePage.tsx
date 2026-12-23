import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { UploadCloud, FileText, CheckCircle2, ArrowRight, Trash2, FolderPlus, FolderUp, Code2, Play, Eye, AlertCircle } from 'lucide-react';
import { conversionService } from '@/features/conversion/services/conversion.service';
import { projectService } from '@/features/projects/services/project.service';
import type { Project } from '@/features/projects/types/project';
import type { SourceFile } from '../types/screen';
import { ROUTES } from '@/shared/constants/routes';
import { StatusBadge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Pagination } from '@/shared/ui/Pagination';
import { Modal } from '@/shared/ui/Modal';
import { ProgressBar } from '@/shared/ui/ProgressBar';
import { ModernizationWorkflow } from '@/shared/ui/ModernizationWorkflow';
import { getCachedProjectConversionType } from '@/shared/utils/projectCache';
import { getSavedCobolStage } from '../utils/cobolStage';
import { usePersistedPagination } from '@/shared/hooks/usePersistedPagination';
import {
  newClientId,
  runResilientBatchUpload,
  type ResilientFileStatus,
  type UploadSessionState,
} from '@/features/conversion/utils/resilientUpload';

/** Source types that are uploaded and listed as programs rather than screens. */
const PROGRAM_TYPES = new Set(['COBOL', 'RPG']);

interface WebkitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  file: (success: (file: File) => void, error?: () => void) => void;
  createReader: () => {
    readEntries: (success: (entries: WebkitFileSystemEntry[]) => void, error?: () => void) => void;
  };
}

async function extractFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
  const files: File[] = [];
  const items = dataTransfer.items;
  if (items && items.length > 0 && typeof (items[0] as unknown as { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry === 'function') {
    const entries: WebkitFileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = (items[i] as unknown as { webkitGetAsEntry: () => WebkitFileSystemEntry | null }).webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
    const readEntry = async (entry: any, currentPath = ''): Promise<void> => {
      if (entry.isFile) {
        await new Promise<void>((resolve) => {
          entry.file(
            (file: File) => {
              const relPath = currentPath ? `${currentPath}/${file.name}` : (entry.fullPath?.replace(/^\//, '') || file.name);
              try {
                Object.defineProperty(file, 'webkitRelativePath', {
                  value: relPath,
                  writable: false,
                  configurable: true,
                });
              } catch {
                // ignore
              }
              files.push(file);
              resolve();
            },
            () => resolve(),
          );
        });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const dirPath = currentPath ? `${currentPath}/${entry.name}` : entry.name;
        const readBatch = async (): Promise<void> => {
          const batch: any[] = await new Promise((resolve) => {
            reader.readEntries(
              (results: any[]) => resolve(results),
              () => resolve([]),
            );
          });
          if (batch.length > 0) {
            for (const child of batch) {
              await readEntry(child, dirPath);
            }
            await readBatch();
          }
        };
        await readBatch();
      }
    };
    for (const entry of entries) {
      await readEntry(entry);
    }
    return files;
  }
  return Array.from(dataTransfer.files);
}

export const UploadSourcePage: React.FC = () => {
  const { projectId: routeProjectId } = useParams<{ projectId?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const locationState = location.state as { workspace?: string; tab?: string } | null;

  const [userProjects, setUserProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(routeProjectId || '');
  const [project, setProject] = useState<Project | null>(null);
  const [screenFiles, setScreenFiles] = useState<SourceFile[]>([]);
  const [programFiles, setProgramFiles] = useState<SourceFile[]>([]);
  const [filesLoaded, setFilesLoaded] = useState(false);

  const activeProjectId = routeProjectId || selectedProjectId || 'proj-acme';

  const urlTab = searchParams.get('tab') || searchParams.get('type');
  const cachedConversionType = getCachedProjectConversionType(activeProjectId);
  const isInitialCobol =
    urlTab === 'programs' ||
    urlTab === 'cobol' ||
    locationState?.tab === 'programs' ||
    locationState?.workspace === 'PROGRAMS' ||
    cachedConversionType === 'COBOL_TO_JAVA';

  // Load available user projects for selector if on direct /project-files page
  React.useEffect(() => {
    let cancelled = false;
    if (typeof projectService.getProjects === 'function') {
      Promise.resolve(projectService.getProjects())
        .then((list) => {
          if (cancelled || !Array.isArray(list)) return;
          setUserProjects(list);
          if (!routeProjectId && list.length > 0) {
            setSelectedProjectId(list[0].id);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [routeProjectId]);

  // Load project details and existing uploaded source screens for this project
  React.useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;

    if (typeof conversionService.getActiveUploadSession === 'function') {
      Promise.resolve(conversionService.getActiveUploadSession(activeProjectId))
        ?.then((session) => {
          if (!cancelled && session) setBackgroundSession(session);
        })
        ?.catch(() => {});
    }

    Promise.resolve(projectService.getProjectById(activeProjectId))
      ?.then((p) => {
        if (!cancelled && p) {
          setProject(p);
        }
      })
      ?.catch(() => {});

    setFilesLoaded(false);
    Promise.resolve(conversionService.getScreens(activeProjectId))
      ?.then((screens) => {
        if (cancelled || !Array.isArray(screens)) return;
        const toSourceFile = (s: (typeof screens)[number]): SourceFile => ({
          id: s.id,
          fileName: s.name,
          sizeKb: s.sizeKb ?? 10,
          uploadedAt: s.lastUpdated ?? 'Recently',
          status: s.status,
          inputReference: s.inputReference,
          screenId: s.id,
        });
        setScreenFiles(screens.filter((s) => !PROGRAM_TYPES.has(s.sourceType)).map(toSourceFile));
        setProgramFiles(screens.filter((s) => PROGRAM_TYPES.has(s.sourceType)).map(toSourceFile));
      })
      ?.finally(() => {
        if (!cancelled) setFilesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProjectId]);

  const isProgramProject =
    isInitialCobol ||
    project?.conversionType === 'COBOL_TO_JAVA' ||
    (programFiles.length > 0 && screenFiles.length === 0);

  const activeTab = isProgramProject ? 'programs' : 'screens';
  const files = isProgramProject ? programFiles : screenFiles;
  const readyCount = files.filter((f) => f.status === 'Ready').length;

  const totalCount = files.length;
  const {
    currentPage,
    pageSize,
    setCurrentPage,
    changePageSize,
  } = usePersistedPagination({
    storageKey: `upload_${activeProjectId}`,
    defaultPageSize: 20,
    validPageSizes: [10, 20, 50],
    totalItems: totalCount,
    hasLoaded: filesLoaded,
  });

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const effectivePage = filesLoaded ? Math.min(currentPage, totalPages) : currentPage;
  const startIndex = (effectivePage - 1) * pageSize;
  const paginatedFiles = files.slice(startIndex, startIndex + pageSize);

  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null);
  const [uploadStats, setUploadStats] = useState<{ totalScanned: number; ignored: number } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [backgroundSession, setBackgroundSession] = useState<UploadSessionState | null>(null);
  const [resilientItems, setResilientItems] = useState<
    Array<{
      clientFileId: string;
      file: File;
      status: ResilientFileStatus;
      progress: number;
      error?: string;
    }>
  >([]);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const setFolderInputRef = useCallback((node: HTMLInputElement | null) => {
    folderInputRef.current = node;
    if (node) {
      node.setAttribute('webkitdirectory', '');
      node.setAttribute('directory', '');
      (node as unknown as { webkitdirectory: boolean }).webkitdirectory = true;
    }
  }, []);

  const acceptedExtensions = activeTab === 'screens'
    ? ['.bms', '.dspf', '.zip']
    : ['.cbl', '.cob', '.cpy', '.zip'];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (picked.length > 0) {
      handleFiles(picked, false);
    }
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (picked.length > 0) {
      handleFiles(picked, true);
    }
  };

  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      const extractedFiles = await extractFilesFromDataTransfer(e.dataTransfer);
      if (extractedFiles.length > 0) {
        handleFiles(extractedFiles, true);
        return;
      }
    } catch {
      // fallback
    }
    if (e.dataTransfer.files.length) {
      handleFiles(Array.from(e.dataTransfer.files), true);
    }
  };

  const handleFiles = (files: File[], isFromFolderOrDrop = false) => {
    if (!files || files.length === 0) return;

    if (isFromFolderOrDrop) {
      // 1. Filter files by supported project extensions
      let candidateFiles = files.filter((file) =>
        acceptedExtensions.some((ext) => file.name.toLowerCase().endsWith(ext)),
      );

      if (candidateFiles.length === 0) {
        setUploadError(
          `No supported files found. Choose a folder with ${acceptedExtensions.join(', ')} files.`,
        );
        return;
      }

      // 2. If regular (uncompressed) source files are present, skip nested .zip files
      const hasUncompressed = candidateFiles.some((f) => !f.name.toLowerCase().endsWith('.zip'));
      if (hasUncompressed) {
        candidateFiles = candidateFiles.filter((f) => !f.name.toLowerCase().endsWith('.zip'));
      }

      // 3. Deduplicate by file name (prefer files inside app/ or larger files)
      const seenMap = new Map<string, File>();
      for (const f of candidateFiles) {
        const key = f.name.toLowerCase();
        if (seenMap.has(key)) {
          const existing = seenMap.get(key)!;
          const currentRelPath = (f as any).webkitRelativePath || '';
          const existingRelPath = (existing as any).webkitRelativePath || '';
          if (
            (currentRelPath.includes('/app/') && !existingRelPath.includes('/app/')) ||
            f.size > existing.size
          ) {
            seenMap.set(key, f);
          }
          continue;
        }
        seenMap.set(key, f);
      }
      candidateFiles = Array.from(seenMap.values());

      setUploadStats({
        totalScanned: files.length,
        ignored: Math.max(0, files.length - candidateFiles.length),
      });
      setUploadError(null);
      setPendingUploadFiles(candidateFiles);
    } else {
      setUploadStats(null);
      // Direct file selection from file input: validate extensions
      const invalidFile = files.find(
        (file) => !acceptedExtensions.some((ext) => file.name.toLowerCase().endsWith(ext)),
      );
      if (invalidFile) {
        const isOtherSource = isProgramProject
          ? /\.(bms|dspf)$/i.test(invalidFile.name)
          : /\.(cbl|cob|cpy|rpg|rpgle)$/i.test(invalidFile.name);
        setUploadError(
          isOtherSource
            ? `Use a ${isProgramProject ? 'BMS/DSPF → React' : 'COBOL → Java'} project for ${invalidFile.name}.`
            : `${invalidFile.name} is unsupported. Choose ${acceptedExtensions.join(', ')} files.`,
        );
        return;
      }

      setUploadError(null);
      void handleUploadBundle(files);
    }
  };

  useEffect(() => {
    if (!activeProjectId || !backgroundSession?.sessionId) return;
    if (backgroundSession.status !== 'PROCESSING' && backgroundSession.status !== 'UPLOADING') {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const next = await conversionService.getUploadSession(activeProjectId, backgroundSession.sessionId);
        if (cancelled) return;
        setBackgroundSession(next);
        if (next.status === 'FINALIZED' || next.status === 'PARTIAL_FAILED') {
          const screens = await conversionService.getScreens(activeProjectId);
          if (!cancelled && Array.isArray(screens)) {
            const toSourceFile = (s: (typeof screens)[number]): SourceFile => ({
              id: s.id,
              fileName: s.name,
              sizeKb: s.sizeKb ?? 10,
              uploadedAt: s.lastUpdated ?? 'Recently',
              status: s.status,
              inputReference: s.inputReference,
              screenId: s.id,
            });
            setScreenFiles(screens.filter((s) => !PROGRAM_TYPES.has(s.sourceType)).map(toSourceFile));
            setProgramFiles(screens.filter((s) => PROGRAM_TYPES.has(s.sourceType)).map(toSourceFile));
          }
        }
      } catch {
        // retry on next interval
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeProjectId, backgroundSession?.sessionId, backgroundSession?.status]);

  const confirmPendingUpload = () => {
    if (!pendingUploadFiles || pendingUploadFiles.length === 0) return;
    const filesToUpload = pendingUploadFiles;
    setPendingUploadFiles(null);
    return handleUploadBundle(filesToUpload);
  };

  const handleCancelRemainingUploads = () => {
    uploadAbortRef.current?.abort();
  };

  const handleRetryFailedUploads = () => {
    const retryFiles = resilientItems
      .filter((item) => item.status === 'UPLOAD_FAILED' || item.status === 'CANCELLED')
      .map((item) => item.file);
    if (retryFiles.length > 0) {
      void handleUploadBundle(retryFiles, true);
    }
  };

  /** Real upload: bounded batching + idempotent retry + session reconciliation. */
  const handleUploadBundle = async (files: File[], isRetryFailed = false) => {
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    const batchItems = files.map((file) => ({
      clientFileId: newClientId(),
      file,
      status: 'QUEUED' as ResilientFileStatus,
      progress: 0,
    }));

    setIsUploading(true);
    setUploadError(null);
    setUploadProgress(0);
    setUploadLabel(
      files.length > 1
        ? `Uploading ${files.length} files…`
        : `Uploading ${files[0].name}…`,
    );
    setResilientItems((prev) =>
      isRetryFailed
        ? [
            ...prev.filter((p) => p.status !== 'UPLOAD_FAILED' && p.status !== 'CANCELLED'),
            ...batchItems,
          ]
        : batchItems,
    );

    try {
      const outcome = await runResilientBatchUpload({
        items: batchItems,
        signal: controller.signal,
        createSession:
          typeof conversionService.createUploadSession === 'function'
            ? (items) =>
                conversionService.createUploadSession(
                  activeProjectId,
                  items.map((i) => ({
                    clientFileId: i.clientFileId,
                    fileName: i.file.name,
                    relativePath: (i.file as any).webkitRelativePath || i.file.name,
                    sizeBytes: i.file.size,
                  })),
                )
            : undefined,
        getSession:
          typeof conversionService.getUploadSession === 'function'
            ? (sid) => conversionService.getUploadSession(activeProjectId, sid)
            : undefined,
        finalizeSession:
          typeof conversionService.finalizeUploadSession === 'function'
            ? (sid) => conversionService.finalizeUploadSession(activeProjectId, sid)
            : undefined,
        cancelSession:
          typeof conversionService.cancelUploadSession === 'function'
            ? (sid) => conversionService.cancelUploadSession(activeProjectId, sid)
            : undefined,
        uploadBatch: ({ batch, sessionId, deferDependencyAnalysis, signal, onBatchProgress }) =>
          conversionService.uploadSource(
            activeProjectId,
            batch.items.map((i) => i.file),
            onBatchProgress,
            {
              sessionId,
              batchId: batch.batchId,
              idempotencyKey: batch.idempotencyKey,
              deferDependencyAnalysis,
              signal,
            },
          ),
        onFileStateChange: (ids, status, progress, errorMessage) => {
          const idSet = new Set(ids);
          setResilientItems((prev) =>
            prev.map((item) =>
              idSet.has(item.clientFileId)
                ? {
                    ...item,
                    status,
                    progress: progress ?? item.progress,
                    error: errorMessage,
                  }
                : item,
            ),
          );
        },
        onOverallProgress: setUploadProgress,
        onBackgroundSessionUpdate: (session) => {
          setBackgroundSession(session);
        },
        onBatchSucceeded: (result) => {
          const screenByName = new Map(result.screens.map((s) => [s.name, s]));
          const newRows: SourceFile[] =
            result.files.length > 0
              ? result.files.map((f) => ({
                  id: `file-${Date.now()}-${Math.random()}`,
                  fileName: f.name,
                  sizeKb: Math.round(f.sizeBytes / 1024),
                  uploadedAt: 'Just now',
                  status: (screenByName.get(f.name)?.status as any) || 'Ready',
                  inputReference: result.inputReference,
                  screenId: screenByName.get(f.name)?.id,
                }))
              : result.screens.map((s) => ({
                  id: s.id,
                  fileName: s.name,
                  sizeKb: (s as any).sizeKb ?? 10,
                  uploadedAt: 'Just now',
                  status: (s.status as any) || 'Ready',
                  inputReference: result.inputReference,
                  screenId: s.id,
                }));
          if (isProgramProject) {
            setProgramFiles((prev) => [...newRows, ...prev]);
          } else {
            setScreenFiles((prev) => [...newRows, ...prev]);
          }
        },
      });

      if (outcome.failedIds.length > 0 && outcome.firstError) {
        const err = outcome.firstError as any;
        const message =
          err?.response?.data?.message ||
          (err instanceof Error ? err.message : 'Some files failed to upload.');
        setUploadError(message);
      } else if (outcome.cancelledIds.length > 0) {
        setUploadError(
          `Upload cancelled (${outcome.succeededIds.length} uploaded, ${outcome.cancelledIds.length} cancelled).`,
        );
      }
    } catch (err: unknown) {
      console.error('Failed to upload source files', err);
      const message =
        (err as any)?.response?.data?.message ||
        (err instanceof Error ? err.message : 'Failed to upload these files.');
      setUploadError(message);
    } finally {
      uploadAbortRef.current = null;
      setIsUploading(false);
      setUploadProgress(0);
      setUploadLabel('');
    }
  };

  const handleRemove = (id: string) => {
    if (activeTab === 'screens') {
      setScreenFiles((prev) => prev.filter((f) => f.id !== id));
    } else {
      setProgramFiles((prev) => prev.filter((f) => f.id !== id));
    }
  };

  const isDirectFilesPage = !routeProjectId;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E2E8F0] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            {isDirectFilesPage
              ? 'Project Files'
              : isProgramProject
              ? 'Upload COBOL sources'
              : 'Upload screen maps'}
          </h1>
      
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {userProjects.length > 0 && (
            <div className="flex items-center gap-2 bg-white pl-3 py-1.5 rounded-lg border border-[#E2E8F0] shadow-2xs min-w-0">
              <span className="text-xs font-semibold text-[#64748B]">Project:</span>
              <NativeSelect variant="compact"
                value={activeProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="font-bold"
              >
                {userProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.conversionType === 'COBOL_TO_JAVA' ? 'COBOL' : 'BMS/DSPF'})
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          <Button
            variant="outline"
            onClick={() => {
              if (!isProgramProject) {
                navigate(ROUTES.PROJECTS.SCREENS(activeProjectId));
                return;
              }
              const savedStage = getSavedCobolStage(activeProjectId);
              const stageQuery = savedStage ? `&stage=${savedStage.toLowerCase()}` : '';
              navigate(`${ROUTES.PROJECTS.SCREENS(activeProjectId)}?tab=programs${stageQuery}`);
            }}
            className="space-x-1.5 text-xs font-semibold"
          >
            <span>{activeTab === 'screens' ? 'View screens' : 'View programs'}</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Modernization Step-by-Step Workflow Bar */}
      <ModernizationWorkflow
        workflowType={isProgramProject ? 'COBOL_TO_JAVA' : 'SCREENS'}
        currentStep="upload"
        completedSteps={[]}
        onStepClick={(stepId) => {
          if (isProgramProject) {
            if (stepId === 'analyze') {
              navigate(`${ROUTES.PROJECTS.SCREENS(activeProjectId)}?tab=programs&stage=analyze`);
            } else if (stepId === 'convert') {
              navigate(`${ROUTES.PROJECTS.SCREENS(activeProjectId)}?tab=programs&stage=convert`);
            } else if (stepId === 'validate') {
              navigate(`${ROUTES.PROJECTS.SCREENS(activeProjectId)}?tab=programs&stage=validate`);
            } else if (stepId === 'review' || stepId === 'result') {
              navigate(ROUTES.PROJECTS.REVIEW(activeProjectId, programFiles[0]?.screenId || '1'));
            } else if (stepId === 'export') {
              navigate(ROUTES.PROJECTS.EXPORT(activeProjectId));
            }
          } else {
            const firstScreenId = screenFiles[0]?.screenId || screenFiles[0]?.id || '1';
            if (stepId === 'conversion' || stepId === 'convert') navigate(ROUTES.PROJECTS.SCREENS(activeProjectId));
            if (stepId === 'validation' || stepId === 'validate') navigate(ROUTES.PROJECTS.REVIEW(activeProjectId, firstScreenId));
            if (stepId === 'result') navigate(ROUTES.PROJECTS.RESULT(activeProjectId, firstScreenId));
            if (stepId === 'export') navigate(ROUTES.PROJECTS.EXPORT(activeProjectId));
          }
        }}
      />

      
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleFileDrop}
        className="bg-white border-2 border-dashed border-slate-300 rounded-xl p-8 lg:p-12 text-center transition-all group shadow-sm"
      >
        <input
          type="file"
          id="folder-upload"
          ref={setFolderInputRef}
          onChange={handleFolderChange}
          multiple
          className="hidden"
        />
        <input
          type="file"
          id="file-upload"
          ref={fileInputRef}
          accept={
            isProgramProject
              ? '.cbl,.cob,.cpy,.zip,application/zip,application/x-zip-compressed'
              : '.bms,.dspf,.zip,application/zip,application/x-zip-compressed'
          }
          onChange={handleFileChange}
          multiple
          className="hidden"
        />
        <div className="w-16 h-16 rounded-full bg-brand-50 border border-brand-200 flex items-center justify-center mx-auto text-brand-600 group-hover:scale-110 transition-transform">
          <UploadCloud className="w-8 h-8" />
        </div>
        <div className="mt-4">
          <span className="text-base font-bold text-slate-900 block group-hover:text-brand-600 transition-colors">
            {isProgramProject ? 'COBOL sources' : 'Screen maps'}
          </span>
          <p className="text-xs text-slate-500 mt-1">
            Drop files, a folder or a ZIP here.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-lg border border-[#244A70] bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer shadow-xs"
            >
              <FileText className="w-4 h-4" />
              <span>Select files</span>
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer shadow-xs"
            >
              <FolderUp className="w-4 h-4 text-slate-600" />
              <span>Select folder</span>
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-500 mt-4">
          {isProgramProject
            ? '.cbl, .cob, .cpy, .zip · Max 50 MB per file'
            : '.bms, .dspf, .zip · Max 50 MB per file'}
        </p>

        {isProgramProject && activeProjectId && (
          <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-600">
            <span>
              Optional data migration
            </span>
            <Link
              to={ROUTES.PROJECTS.DATA_MIGRATION(activeProjectId)}
              className="font-bold text-link underline hover:text-link-hover"
            >
              Open data migration
            </Link>
          </div>
        )}
      </div>

      {/* Upload Confirmation Modal */}
      <Modal
        isOpen={pendingUploadFiles !== null}
        onClose={() => !isUploading && setPendingUploadFiles(null)}
        title="Confirm upload"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="bg-[#F8FAFC] border border-[#DCE3EC] rounded-xl p-4 flex items-start space-x-3.5 shadow-xs">
            <div className="w-9 h-9 rounded-lg bg-[#EEF1F6] border border-[#DCE3EC] flex items-center justify-center shrink-0">
              <UploadCloud className="w-5 h-5 text-[#244A70]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#17263A]">
                {pendingUploadFiles?.length === 1 && pendingUploadFiles[0].name.toLowerCase().endsWith('.zip')
                  ? pendingUploadFiles[0].name
                  : `${pendingUploadFiles?.length ?? 0} files selected`}
              </p>
              <p className="text-xs text-[#8491A3] mt-0.5">
                Project: <span className="font-semibold text-[#17263A]">{project?.name}</span>
              </p>
              {uploadStats && uploadStats.ignored > 0 && (
                <div className="mt-2.5 text-xs text-[#244A70] bg-[#EEF1F6] px-3 py-1.5 rounded-lg border border-[#DCE3EC] flex items-center space-x-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {uploadStats.ignored} {uploadStats.ignored === 1 ? 'file skipped' : 'files skipped'}
                  </span>
                </div>
              )}
              {pendingUploadFiles?.some((file) => file.name.toLowerCase().endsWith('.zip')) && (
                <p className="text-xs text-[#244A70] mt-2 font-medium bg-[#EEF1F6] p-2.5 rounded-lg border border-[#DCE3EC]">
                  {isProgramProject
                    ? 'Programs and copybooks will be indexed from the ZIP.'
                    : 'BMS and DSPF screen maps will be indexed from the ZIP.'}
                  {isProgramProject && <span className="block">Subfolders are scanned. Duplicates are handled automatically.</span>}
                </p>
              )}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto border border-[#DCE3EC] rounded-xl divide-y divide-[#DCE3EC] bg-[#F8FAFC]/40">
            {pendingUploadFiles?.slice(0, 50).map((file, i) => (
              <div key={i} className="flex items-center justify-between px-3.5 py-2 text-xs hover:bg-[#EEF1F6]/50 transition-colors">
                <span className="font-mono text-[#17263A] truncate" title={(file as any).webkitRelativePath || file.name}>
                  {(file as any).webkitRelativePath || file.name}
                </span>
                <span className="text-[#8491A3] font-mono shrink-0 ml-3">
                  {(file.size / 1024).toFixed(1)} KB
                </span>
              </div>
            ))}
            {(pendingUploadFiles?.length ?? 0) > 50 && (
              <div className="px-3.5 py-2 text-xs text-[#8491A3] font-semibold bg-[#EEF1F6] text-center">
                + {(pendingUploadFiles?.length ?? 0) - 50} more files
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#DCE3EC]">
            <span className="text-xs text-[#8491A3] font-medium">
              Total size: <span className="font-semibold text-[#17263A]">{pendingUploadFiles ? (pendingUploadFiles.reduce((sum, f) => sum + f.size, 0) / 1024).toFixed(1) : 0} KB</span>
            </span>
            <div className="flex items-center space-x-2">
              <Button
                variant="outline"
                onClick={() => setPendingUploadFiles(null)}
                disabled={isUploading}
                className="text-xs font-semibold border-[#DCE3EC] text-[#17263A] hover:bg-[#EEF1F6]"
              >
                Cancel
              </Button>
              <Button
                onClick={confirmPendingUpload}
                isLoading={isUploading}
                className="bg-primary hover:bg-primary-hover text-white text-xs font-bold space-x-1.5 shadow-xs"
              >
                <UploadCloud className="w-4 h-4" />
                <span>
                  {pendingUploadFiles?.length === 1 && pendingUploadFiles[0].name.toLowerCase().endsWith('.zip')
                    ? 'Upload ZIP'
                    : `Upload ${pendingUploadFiles?.length} ${pendingUploadFiles?.length === 1 ? 'file' : 'files'}`}
                </span>
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {uploadError && (
        <div role="alert" className="bg-rose-50 border border-rose-200 p-4 rounded-xl text-rose-700 text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-start space-x-3">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span>{uploadError}</span>
          </div>
          {!isUploading &&
            resilientItems.some(
              (item) => item.status === 'UPLOAD_FAILED' || item.status === 'CANCELLED',
            ) && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRetryFailedUploads}
                className="shrink-0 border-rose-300 text-rose-700 hover:bg-rose-100 text-xs font-semibold"
              >
                Retry Failed Files
              </Button>
            )}
        </div>
      )}

      {isUploading && (
        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-2 shadow-sm">
          <div className="flex justify-between items-center text-xs font-semibold">
            <span className="text-brand-600">
              {uploadProgress >= 100
                ? 'File transfer complete — registering programs on the server, this can take up to a minute…'
                : `File Transfer Progress — ${uploadLabel || 'Uploading…'}`}
            </span>
            <div className="flex items-center space-x-3">
              <span className="text-slate-700">{uploadProgress}%</span>
              <button
                type="button"
                onClick={handleCancelRemainingUploads}
                aria-label="Cancel remaining uploads"
                className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-100 hover:text-rose-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
          {uploadProgress >= 100 ? (
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-busy="true">
              <div className="h-full w-full animate-pulse rounded-full bg-indigo-400/70" />
            </div>
          ) : (
            <ProgressBar progress={uploadProgress} color="indigo" />
          )}
        </div>
      )}

      {backgroundSession?.summary && (
        <div className="bg-white border border-[#D9E2EC] p-4 rounded-xl space-y-2.5 shadow-xs">
          <div className="flex justify-between items-center text-xs font-semibold">
            <span className="text-[#091E42]">
              Background Processing Progress ({backgroundSession.status.replace('_', ' ')})
            </span>
            <span className="text-slate-700">
              {backgroundSession.status === 'PROCESSING' && backgroundSession.summary.ready === 0
                ? 'Registering programs…'
                : `${backgroundSession.summary.processingPercent}%`}
            </span>
          </div>
          {backgroundSession.status === 'PROCESSING' && backgroundSession.summary.ready === 0 ? (
            // Files are registered as one batch, so there is no per-file progress to show until it finishes.
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-busy="true">
              <div className="h-full w-full animate-pulse rounded-full bg-emerald-400/70" />
            </div>
          ) : (
            <ProgressBar
              progress={backgroundSession.summary.processingPercent}
              color={backgroundSession.status === 'PARTIAL_FAILED' ? 'rose' : 'emerald'}
            />
          )}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1 text-[11px] text-slate-600">
            <div>Total: <span className="font-bold text-slate-900">{backgroundSession.summary.totalFiles}</span></div>
            <div>Transferred: <span className="font-bold text-slate-900">{backgroundSession.summary.transferred}</span></div>
            <div>Queued: <span className="font-bold text-slate-900">{backgroundSession.summary.queued}</span></div>
            <div>Processing: <span className="font-bold text-blue-700">{backgroundSession.summary.processing}</span></div>
            <div>Ready: <span className="font-bold text-emerald-700">{backgroundSession.summary.ready}</span></div>
            <div>Failed: <span className="font-bold text-rose-700">{backgroundSession.summary.failed}</span></div>
          </div>
        </div>
      )}

      {resilientItems.some(
        (item) =>
          item.status === 'QUEUED' ||
          item.status === 'UPLOADING' ||
          item.status === 'RETRYING' ||
          item.status === 'PROCESSING' ||
          item.status === 'UPLOAD_FAILED' ||
          item.status === 'PARSE_FAILED' ||
          item.status === 'CANCELLED',
      ) && (
        <div className="bg-white border border-[#D9E2EC] rounded-xl p-4 space-y-2">
          <div className="text-xs font-bold text-[#091E42]">
            Upload Transfer & Processing Status ({resilientItems.filter((i) => i.status === 'COMPLETED' || i.status === 'UPLOADED').length}/{resilientItems.length} succeeded)
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
            {resilientItems.map((item) => (
              <div key={item.clientFileId} className="py-1.5 flex items-center justify-between gap-3">
                <span className="truncate font-medium text-slate-700">{item.file.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-slate-600">
                  {item.status.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-[#D9E2EC] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#D9E2EC] flex justify-between items-center bg-[#F7F9FC]">
          <h3 className="text-sm font-bold text-[#091E42]">Uploaded Files ({files.length})</h3>
        </div>

        <div className="overflow-x-auto p-3 sm:p-4">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-600 font-bold uppercase tracking-wider text-xs border-b border-[#D9E2EC]">
              <tr>
                <th className="py-3 px-2.5 xl:px-4">FILE NAME</th>
                <th className="hidden lg:table-cell py-3 px-2.5 xl:px-4">SIZE</th>
                <th className="hidden xl:table-cell py-3 px-2.5 xl:px-4">UPLOADED</th>
                <th className="py-3 px-2.5 xl:px-4">STATUS</th>
                <th className="py-3 px-2.5 xl:px-4 text-center">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAF0]">
              {paginatedFiles.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                    No files uploaded yet. Drag and drop a file above to start.
                  </td>
                </tr>
              )}
              {paginatedFiles.map((file) => (
                <tr
                  key={file.id}
                  onClick={() => {
                    if (file.screenId) {
                      navigate(ROUTES.PROJECTS.CONVERT(activeProjectId, file.screenId));
                    }
                  }}
                  className="hover:bg-blue-50/50 transition-colors cursor-pointer group"
                >
                  <td className="py-3 px-2.5 xl:px-4 font-mono text-xs font-bold text-[#091E42]">
                    <div className="flex items-center space-x-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#0652CC] flex-shrink-0" />
                      <div className="min-w-0">
                        <span className="group-hover:text-[#0652CC] group-hover:underline truncate block">
                          {file.fileName}
                        </span>
                        <span className="lg:hidden text-[10px] font-normal text-slate-500 block">
                          {file.sizeKb} KB
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="hidden lg:table-cell py-3 px-2.5 xl:px-4 text-slate-600 font-mono whitespace-nowrap">{file.sizeKb} KB</td>
                  <td className="hidden xl:table-cell py-3 px-2.5 xl:px-4 text-slate-600 truncate whitespace-nowrap">{file.uploadedAt}</td>
                  <td className="py-3 px-2.5 xl:px-4 whitespace-nowrap">
                    <StatusBadge status={file.status} />
                  </td>
                  <td className="py-3 px-2.5 xl:px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-center space-x-1.5 shrink-0 whitespace-nowrap">
                      {file.screenId && (
                        <>
                          <Link
                            to={ROUTES.PROJECTS.MAPPING(activeProjectId, file.screenId)}
                            className="inline-flex items-center space-x-1 text-xs text-[#42526E] font-semibold hover:text-link-hover hover:bg-slate-100 px-2.5 py-1 rounded-md transition-colors"
                            title="Inspect Field Mapping"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            <span>Mapping</span>
                          </Link>

                          <Link
                            to={ROUTES.PROJECTS.CONVERT(activeProjectId, file.screenId)}
                            className="inline-flex items-center space-x-1 text-xs text-link font-semibold hover:bg-blue-100 bg-[#E8F1FF] px-2.5 py-1 rounded-md transition-colors"
                            title="Run Conversion Algorithm"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Convert</span>
                          </Link>

                          <Link
                            to={ROUTES.PROJECTS.RESULT(activeProjectId, file.screenId)}
                            className="inline-flex items-center space-x-1 text-xs text-emerald-700 font-semibold hover:bg-emerald-100 bg-emerald-50 px-2.5 py-1 rounded-md transition-colors"
                            title="View Modernized Output"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Result</span>
                          </Link>
                        </>
                      )}
                      <button
                        onClick={() => handleRemove(file.id)}
                        className="inline-flex items-center space-x-1 text-xs text-rose-600 font-semibold hover:bg-rose-100 px-2 py-1 rounded-md transition-colors"
                        title="Remove file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Standalone Pagination Footer outside table card */}
      <Pagination
        page={effectivePage}
        pageSize={pageSize}
        total={totalCount}
        totalPages={totalPages}
        onPageChange={setCurrentPage}
        onPageSizeChange={changePageSize}
        itemLabel={activeTab === 'screens' ? 'screens' : 'programs'}
        className="mt-3 rounded-xl border border-[#D9E2EC]"
      />

      {readyCount > 0 && (
        <div className="bg-[#ECFDF3] border border-[#ABEFC6] p-4 rounded-xl flex items-center justify-between text-xs text-[#065F46] font-medium">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-[#067647]" />
            <span>
              You're ready to start conversion — {readyCount} file{readyCount === 1 ? '' : 's'} ready.
              Use the Convert action on a row, or proceed to the screens list below.
            </span>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center pt-4 border-t border-slate-100">
        <Button variant="secondary" onClick={() => navigate(ROUTES.PROJECTS.SCREENS(activeProjectId))}>
          Save for Later
        </Button>
        <div className="flex space-x-3">
          <Button
            type="button"
            variant="outline"
            className="space-x-1.5 cursor-pointer font-semibold"
            onClick={() => fileInputRef.current?.click()}
          >
            <FolderPlus className="w-4 h-4 text-slate-600" />
            <span>Add More Files</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            className="space-x-1.5 cursor-pointer font-semibold"
            onClick={() => folderInputRef.current?.click()}
          >
            <FolderUp className="w-4 h-4 text-slate-600" />
            <span>Add Folder</span>
          </Button>
          <Button
            onClick={() => navigate(ROUTES.PROJECTS.SCREENS(activeProjectId))}
            disabled={isUploading || backgroundSession?.status === 'PROCESSING' || backgroundSession?.status === 'UPLOADING'}
            className="space-x-2 font-semibold"
          >
            <span>Proceed to Conversion</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};
export default UploadSourcePage;
