import React, { useEffect } from 'react';
import { Code2, ExternalLink, FileCode, X } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import type { ValidationFinding } from '../types/validation';
import { formatLineRange } from '../utils/codeSnippet';
import { CodeViewer } from './CodeViewer';

export interface GeneratedCodeFile {
  relativePath: string;
  content: string;
}

export interface CodeContextModalProps {
  isOpen: boolean;
  onClose: () => void;
  isCobol: boolean;
  finding?: ValidationFinding;
  legacySource: { name: string; content: string; linesOfCode: number } | null;
  fallbackSourceName?: string;
  generatedFiles: GeneratedCodeFile[];
  selectedGeneratedFile?: GeneratedCodeFile;
  onSelectGeneratedFile: (relativePath: string) => void;
  resolveFileContent: (file: GeneratedCodeFile) => string;
  locationMatchesSelectedFile: boolean;
  onOpenFullInspector?: () => void;
}

/**
 * Full-width side-by-side comparison modal (Legacy Source vs Generated Code)
 * modeled after ResultInspectionPage so reviewers can inspect findings without
 * horizontal clipping in the narrow Review Findings sidebar.
 */
export const CodeContextModal: React.FC<CodeContextModalProps> = ({
  isOpen,
  onClose,
  isCobol,
  finding,
  legacySource,
  fallbackSourceName,
  generatedFiles,
  selectedGeneratedFile,
  onSelectGeneratedFile,
  resolveFileContent,
  locationMatchesSelectedFile,
  onOpenFullInspector,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sourceLineLabel = formatLineRange(
    finding?.sourceLocation?.startLine,
    finding?.sourceLocation?.endLine,
  );
  const targetLineLabel = formatLineRange(
    finding?.targetLocation?.startLine,
    finding?.targetLocation?.endLine,
  );
  const sourceDisplayName = legacySource?.name || fallbackSourceName || 'legacy-source.cbl';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-Side Code Comparison"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-7xl max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-blue-700">
                Side-by-Side Inspection
              </span>
              {sourceLineLabel && (
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  Source: {sourceLineLabel}
                </span>
              )}
              {targetLineLabel && (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                  Target: {targetLineLabel}
                </span>
              )}
            </div>
            {finding && (
              <h2 className="mt-1.5 truncate text-sm font-bold text-slate-900" title={finding.title}>
                {finding.title}
              </h2>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenFullInspector && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenFullInspector}
                className="h-8 gap-1.5 text-xs font-semibold border-slate-300 text-slate-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Full Inspector</span>
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close code comparison"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 50/50 Side-by-Side Split View */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch min-w-0">
            {/* Left Column: Legacy Source */}
            <div className="flex flex-col space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-2 min-w-0">
                  <FileCode className="h-4 w-4 text-blue-600 shrink-0" />
                  <span className="font-bold text-slate-900">
                    {isCobol ? 'Original COBOL Source' : 'Original Legacy Source'}
                  </span>
                  <span className="rounded border border-blue-200 bg-blue-100 px-2 py-0.5 font-mono text-xs font-bold text-blue-800 truncate max-w-[180px]">
                    {sourceDisplayName}
                  </span>
                </span>
                {legacySource?.linesOfCode ? (
                  <span className="font-mono text-xs text-slate-600">
                    {legacySource.linesOfCode} lines
                  </span>
                ) : null}
              </div>

              <div className="flex-1 min-h-0 min-w-0">
                {legacySource?.content ? (
                  <CodeViewer
                    code={legacySource.content}
                    filename={sourceDisplayName}
                    language={isCobol ? 'cobol' : 'text'}
                    highlightStartLine={finding?.sourceLocation?.startLine}
                    highlightEndLine={finding?.sourceLocation?.endLine}
                    maxHeightClassName="max-h-[58vh]"
                  />
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800 text-sm">Source preview unavailable</p>
                    <p className="mt-1 leading-5">
                      No authorized source-file read endpoint is available. Use the source file and line
                      metadata shown on the finding.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Generated Modern Code */}
            <div className="flex flex-col space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-2">
                  <Code2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-bold text-slate-900">
                    {isCobol ? 'Modern Java Microservice' : 'Generated Code'}
                  </span>
                </span>
                {targetLineLabel && (
                  <span className="font-mono text-xs text-amber-700">
                    Target {targetLineLabel}
                  </span>
                )}
              </div>

              {generatedFiles.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {generatedFiles.map((file) => {
                    const isSelected = file.relativePath === selectedGeneratedFile?.relativePath;
                    const fileName = file.relativePath.split('/').pop() || file.relativePath;
                    const isJob = fileName.endsWith('Job.java');
                    const isModel = fileName.endsWith('Model.java');
                    const isTasklet = fileName.endsWith('Tasklet.java');
                    return (
                      <button
                        key={file.relativePath}
                        type="button"
                        title={file.relativePath}
                        onClick={() => onSelectGeneratedFile(file.relativePath)}
                        className={`flex items-center space-x-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono transition-all ${
                          isSelected
                            ? 'border-[#0652CC] bg-[#0652CC] font-semibold text-white shadow-xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span>{fileName}</span>
                        {isJob && (
                          <span className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${isSelected ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-800'}`}>
                            Job
                          </span>
                        )}
                        {isModel && (
                          <span className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${isSelected ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-800'}`}>
                            Model
                          </span>
                        )}
                        {isTasklet && (
                          <span className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${isSelected ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                            Tasklet
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex-1 min-h-0 min-w-0">
                {selectedGeneratedFile ? (
                  <CodeViewer
                    code={resolveFileContent(selectedGeneratedFile)}
                    filename={selectedGeneratedFile.relativePath}
                    language={selectedGeneratedFile.relativePath.toLowerCase().endsWith('.tsx') ? 'tsx' : 'java'}
                    highlightStartLine={
                      locationMatchesSelectedFile ? finding?.targetLocation?.startLine : undefined
                    }
                    highlightEndLine={
                      locationMatchesSelectedFile ? finding?.targetLocation?.endLine : undefined
                    }
                    maxHeightClassName="max-h-[58vh]"
                  />
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500">
                    Generated code preview is unavailable for this conversion.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CodeContextModal;
