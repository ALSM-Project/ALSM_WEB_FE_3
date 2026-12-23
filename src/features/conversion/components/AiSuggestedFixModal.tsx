import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import type { AiFixSuggestion, ValidationFinding } from '../types/validation';
import { CodeViewer } from './CodeViewer';
import {
  useAiSuggestions,
  useApplyAiSuggestion,
  useGenerateAiSuggestion,
  useRejectAiSuggestion,
  useRollbackAiSuggestion,
  useValidateAiSuggestion,
} from '../queries/useValidation';

export interface AiSuggestedFixModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  validationRunId: string | undefined;
  finding: ValidationFinding | null;
  onDeliverableUpdated: () => void;
}

const STATUS_BADGE: Record<AiFixSuggestion['status'], string> = {
  PENDING_REVIEW: 'bg-amber-50 text-amber-800 border-amber-200',
  VALIDATED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  VALIDATION_FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
  APPROVED_APPLIED: 'bg-sky-50 text-sky-800 border-sky-200',
  REJECTED: 'bg-slate-100 text-slate-600 border-slate-200',
  STALE: 'bg-orange-50 text-orange-800 border-orange-200',
};

export const AiSuggestedFixModal: React.FC<AiSuggestedFixModalProps> = ({
  isOpen,
  onClose,
  projectId,
  validationRunId,
  finding,
  onDeliverableUpdated,
}) => {
  const [instruction, setInstruction] = useState('');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const findingId = finding?.id;
  const suggestionsQuery = useAiSuggestions(
    projectId,
    validationRunId,
    findingId,
    Boolean(isOpen && findingId && validationRunId),
  );
  const generateMutation = useGenerateAiSuggestion(projectId, validationRunId);
  const validateMutation = useValidateAiSuggestion(projectId, validationRunId, findingId);
  const applyMutation = useApplyAiSuggestion(projectId, validationRunId, findingId);
  const rejectMutation = useRejectAiSuggestion(projectId, validationRunId, findingId);
  const rollbackMutation = useRollbackAiSuggestion(projectId, validationRunId, findingId);

  const suggestions = useMemo(() => suggestionsQuery.data ?? [], [suggestionsQuery.data]);
  const activeSuggestion = useMemo(() => {
    if (selectedId) {
      const found = suggestions.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return suggestions[0] ?? null;
  }, [suggestions, selectedId]);

  const busy =
    generateMutation.isPending ||
    validateMutation.isPending ||
    applyMutation.isPending ||
    rejectMutation.isPending ||
    rollbackMutation.isPending;

  const extractError = (err: unknown) => {
    const data = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data;
    if (Array.isArray(data?.message)) return data.message.join(' ');
    if (typeof data?.message === 'string') return data.message;
    return (err as Error)?.message || 'Operation could not be completed.';
  };

  const handleGenerate = async () => {
    if (!findingId) return;
    setActionError(null);
    setConfirmChecked(false);
    try {
      const created = await generateMutation.mutateAsync({
        findingId,
        instruction: instruction.trim() || undefined,
      });
      setSelectedId(created.id);
    } catch (err) {
      setActionError(extractError(err));
    }
  };

  const handleValidate = async () => {
    if (!activeSuggestion) return;
    setActionError(null);
    try {
      await validateMutation.mutateAsync(activeSuggestion.id);
    } catch (err) {
      setActionError(extractError(err));
    }
  };

  const handleApply = async () => {
    if (!activeSuggestion || !confirmChecked) return;
    setActionError(null);
    try {
      await applyMutation.mutateAsync({
        suggestionId: activeSuggestion.id,
        confirmApply: true,
      });
      onDeliverableUpdated();
    } catch (err) {
      setActionError(extractError(err));
    }
  };

  const handleReject = async () => {
    if (!activeSuggestion) return;
    setActionError(null);
    try {
      await rejectMutation.mutateAsync({ suggestionId: activeSuggestion.id });
    } catch (err) {
      setActionError(extractError(err));
    }
  };

  const handleRollback = async () => {
    if (!activeSuggestion) return;
    setActionError(null);
    try {
      await rollbackMutation.mutateAsync(activeSuggestion.id);
      onDeliverableUpdated();
    } catch (err) {
      setActionError(extractError(err));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`AI Suggested Fix — ${finding?.title ?? ''}`}
      maxWidth={activeSuggestion ? '6xl' : '3xl'}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>
              Proposals use minimized, sanitized snippets only and must pass isolated validation and syntax checks before human approval.
            </span>
          </div>
          {activeSuggestion && (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                STATUS_BADGE[activeSuggestion.status]
              }`}
            >
              {activeSuggestion.status}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="ai-fix-instruction"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Optional Remediation Constraint (sanitized before gateway dispatch)
            </label>
            <input
              id="ai-fix-instruction"
              type="text"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              maxLength={400}
              disabled={busy}
              placeholder="e.g., Preserve existing BigDecimal rounding mode and field bindings"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <Button
            type="button"
            variant="primary"
            disabled={busy || !finding}
            onClick={handleGenerate}
            className="shrink-0 space-x-1.5"
          >
            {generateMutation.isPending ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>
              {activeSuggestion ? 'Regenerate Preview' : 'Generate Fix Preview'}
            </span>
          </Button>
        </div>

        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {suggestionsQuery.isLoading ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-500">
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
            Loading saved fix proposals…
          </div>
        ) : !activeSuggestion ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-xs text-slate-600">
            No AI suggestion has been generated for this finding yet. Click{' '}
            <strong>Generate Fix Preview</strong> to inspect a read-only diff proposal.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">
                  Target File
                </span>
                <span className="font-mono font-semibold text-slate-800 break-all">
                  {activeSuggestion.targetFilePath}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">
                  Provider / Model
                </span>
                <span className="font-semibold text-slate-800">
                  {activeSuggestion.provider} / {activeSuggestion.model}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">
                  Minimization
                </span>
                <span className="font-semibold text-slate-800">
                  {activeSuggestion.minimizedTargetChars} / {activeSuggestion.originalTargetChars} chars
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-slate-400">
                  Sanitization
                </span>
                <span className="font-semibold text-slate-800">
                  {activeSuggestion.redactionCount} redactions applied
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 space-y-1">
              <p className="font-bold text-slate-900">{activeSuggestion.patchSummary}</p>
              <p>{activeSuggestion.explanation}</p>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col h-[380px] min-h-0">
                <div className="mb-1.5 text-xs font-bold text-slate-700">
                  Current Deliverable ({activeSuggestion.targetFilePath})
                </div>
                <CodeViewer
                  code={activeSuggestion.originalSnippet || activeSuggestion.originalContent}
                  filename={activeSuggestion.targetFilePath}
                  maxHeightClassName="max-h-full"
                  fillHeight
                />
              </div>
              <div className="flex flex-col h-[380px] min-h-0">
                <div className="mb-1.5 text-xs font-bold text-emerald-700">
                  Proposed Remediation
                </div>
                <CodeViewer
                  code={activeSuggestion.proposedSnippet || activeSuggestion.proposedContent}
                  filename={activeSuggestion.targetFilePath}
                  maxHeightClassName="max-h-full"
                  fillHeight
                />
              </div>
            </div>

            {(activeSuggestion.validationReport || activeSuggestion.buildReport) && (
              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                {activeSuggestion.validationReport && (
                  <div
                    className={`rounded-lg border p-3 ${
                      activeSuggestion.validationReport.passed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {activeSuggestion.validationReport.passed ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      <span>
                        Rule Validation: {activeSuggestion.validationReport.passed ? 'PASSED' : 'FAILED'}
                      </span>
                    </div>
                    {activeSuggestion.validationReport.diagnostics.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">
                        {activeSuggestion.validationReport.diagnostics.map((d, idx) => (
                          <li key={idx}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {activeSuggestion.buildReport && (
                  <div
                    className={`rounded-lg border p-3 ${
                      activeSuggestion.buildReport.passed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {activeSuggestion.buildReport.passed ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      <span>
                        Patch Syntax Check ({activeSuggestion.buildReport.compiler}):{' '}
                        {activeSuggestion.buildReport.passed ? 'PASSED' : 'FAILED'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs">Build Not Executed</p>
                    {activeSuggestion.buildReport.diagnostics.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">
                        {activeSuggestion.buildReport.diagnostics.map((d, idx) => (
                          <li key={idx}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeSuggestion.status === 'VALIDATED' && (
              <label className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  disabled={busy}
                  className="mt-0.5 rounded text-emerald-700"
                />
                <span>
                  I have reviewed the side-by-side diff, deterministic validation, and syntax check results and explicitly approve applying this patch as a new versioned deliverable.
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
              {activeSuggestion.status !== 'APPROVED_APPLIED' &&
                activeSuggestion.status !== 'REJECTED' && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={handleReject}
                    >
                      Reject Proposal
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || activeSuggestion.status === 'STALE'}
                      onClick={handleValidate}
                    >
                      {validateMutation.isPending ? 'Checking Patch…' : 'Validate Patch'}
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={
                        busy ||
                        activeSuggestion.status !== 'VALIDATED' ||
                        !confirmChecked
                      }
                      onClick={handleApply}
                    >
                      {applyMutation.isPending ? 'Applying Approved Fix…' : 'Apply Approved Fix'}
                    </Button>
                  </>
                )}
              {activeSuggestion.status === 'APPROVED_APPLIED' &&
                activeSuggestion.previousResultReference && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={handleRollback}
                    className="space-x-1.5"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>Rollback Previous Version</span>
                  </Button>
                )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default AiSuggestedFixModal;
