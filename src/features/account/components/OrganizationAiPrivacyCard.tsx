import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck, Loader2 } from 'lucide-react';
import { apiClient } from '@/services/api/apiClient';
import { Button } from '@/shared/ui/Button';

export interface OrganizationAiPrivacySettingsDto {
  organizationId: string;
  aiProcessingPolicy: 'RULE_BASED_ONLY' | 'EXTERNAL_AI_ALLOWED';
  aiValidationEnabled: boolean;
  aiSuggestedFixEnabled: boolean;
  aiPolicyUpdatedAt?: string;
  aiPolicyUpdatedBy?: string;
}

export const OrganizationAiPrivacyCard: React.FC = () => {
  const [policy, setPolicy] = useState<'RULE_BASED_ONLY' | 'EXTERNAL_AI_ALLOWED'>(
    'RULE_BASED_ONLY',
  );
  const [aiValidationEnabled, setAiValidationEnabled] = useState(false);
  const [aiSuggestedFixEnabled, setAiSuggestedFixEnabled] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    apiClient
      .get<OrganizationAiPrivacySettingsDto>('/organization/ai-policy')
      .then((res) => {
        if (!mounted || !res) return;
        setPolicy(res.aiProcessingPolicy);
        setAiValidationEnabled(Boolean(res.aiValidationEnabled));
        setAiSuggestedFixEnabled(Boolean(res.aiSuggestedFixEnabled));
        setUpdatedAt(res.aiPolicyUpdatedAt);
      })
      .catch(() => {
        if (mounted) {
          setErrorMessage('Unable to load organization AI privacy settings.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const updated = await apiClient.patch<OrganizationAiPrivacySettingsDto>(
        '/organization/ai-policy',
        {
          aiProcessingPolicy: policy,
          aiValidationEnabled:
            policy === 'EXTERNAL_AI_ALLOWED' ? aiValidationEnabled : false,
          aiSuggestedFixEnabled:
            policy === 'EXTERNAL_AI_ALLOWED' && aiValidationEnabled
              ? aiSuggestedFixEnabled
              : false,
        },
      );
      setPolicy(updated.aiProcessingPolicy);
      setAiValidationEnabled(updated.aiValidationEnabled);
      setAiSuggestedFixEnabled(updated.aiSuggestedFixEnabled);
      setUpdatedAt(updated.aiPolicyUpdatedAt);
      setStatusMessage('AI consent saved.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Only organization Owners or Admins can update AI privacy policy.';
      setErrorMessage(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
          {policy === 'EXTERNAL_AI_ALLOWED' ? (
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-slate-700" />
          )}
          <span>Enterprise AI &amp; Data Privacy Policy</span>
        </h4>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-500 py-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading policy…</span>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="org-ai-processing-policy"
              className="block font-semibold text-slate-800 mb-1"
            >
              AI processing consent
            </label>
            <NativeSelect
              id="org-ai-processing-policy"
              value={policy}
              onChange={(e) => {
                const next = e.target.value as 'RULE_BASED_ONLY' | 'EXTERNAL_AI_ALLOWED';
                setPolicy(next);
                if (next === 'RULE_BASED_ONLY') {
                  setAiValidationEnabled(false);
                  setAiSuggestedFixEnabled(false);
                }
              }}
              wrapperClassName="block w-full"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="RULE_BASED_ONLY">
                Rule-based only
              </option>
              <option value="EXTERNAL_AI_ALLOWED">
                Permit external AI
              </option>
            </NativeSelect>
            <p className="mt-1 text-slate-600">External AI also requires platform and contract approval.</p>
          </div>

          <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={policy === 'EXTERNAL_AI_ALLOWED' && aiValidationEnabled}
              disabled={policy === 'RULE_BASED_ONLY' || saving}
              onChange={(e) => setAiValidationEnabled(e.target.checked)}
              className="rounded text-brand-700"
            />
            <span>Allow AI validation</span>
          </label>

          <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={
                policy === 'EXTERNAL_AI_ALLOWED' &&
                aiValidationEnabled &&
                aiSuggestedFixEnabled
              }
              disabled={
                policy === 'RULE_BASED_ONLY' || !aiValidationEnabled || saving
              }
              onChange={(e) => setAiSuggestedFixEnabled(e.target.checked)}
              className="rounded text-brand-700"
            />
            <span>Allow AI fix suggestions</span>
          </label>

          {updatedAt && (
            <div className="text-[11px] text-slate-500">
              Last policy update: {new Date(updatedAt).toLocaleString()}
            </div>
          )}

          {errorMessage && (
            <p role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">
              {errorMessage}
            </p>
          )}
          {statusMessage && (
            <p className="flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMessage}</span>
            </p>
          )}

          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={handleSave}
            className="w-full"
          >
            {saving ? 'Saving AI Policy…' : 'Save AI Privacy Policy'}
          </Button>
        </div>
      )}
    </div>
  );
};

export default OrganizationAiPrivacyCard;
