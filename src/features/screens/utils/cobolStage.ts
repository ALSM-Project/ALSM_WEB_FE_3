import type { LegacyScreen } from '../types/screen';

export type CobolStage = 'ANALYZE' | 'CONVERT' | 'VALIDATE';

const storageKey = (projectId: string) => `alsm_cobol_stage_${projectId}`;

export function getSavedCobolStage(projectId: string): CobolStage | null {
  if (!projectId || typeof window === 'undefined') return null;
  try {
    const val = window.sessionStorage.getItem(storageKey(projectId));
    if (val === 'ANALYZE' || val === 'CONVERT' || val === 'VALIDATE') {
      return val;
    }
  } catch {
    // Ignore sessionStorage access errors in restricted environments
  }
  return null;
}

export function saveCobolStage(projectId: string, stage: CobolStage): void {
  if (!projectId || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey(projectId), stage);
  } catch {
    // Ignore sessionStorage access errors in restricted environments
  }
}

/**
 * Infers the most sensible COBOL workspace stage when `?stage=` is omitted from
 * the URL (e.g. navigating back via Breadcrumb, Cancel, or Browser Back).
 */
export function inferCobolStageFromAssets(assets: LegacyScreen[]): CobolStage | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const statuses = assets.map((a) => (a.status || '').toUpperCase());
  const hasCompleted = statuses.some(
    (s) => s === 'COMPLETED' || s === 'CONVERTED',
  );
  const hasActiveOrFailed = statuses.some(
    (s) => s === 'PROCESSING' || s === 'QUEUED' || s === 'FAILED',
  );
  if (hasCompleted && !hasActiveOrFailed) return 'VALIDATE';
  if (hasCompleted || hasActiveOrFailed) return 'CONVERT';
  return null;
}
