export type ExportOutputOption = 'scaffold' | 'standalone' | 'storybook';

export type FrameworkTarget =
  | ''
  | 'react-19'
  | 'react-18'
  | 'java-17'
  | 'java-21'
  | 'java-11'
  | 'java-8';

export type StylingOption = 'tailwind' | 'css-modules';

export interface ExportFileItem {
  path: string;
  name: string;
  size: string;
  type: 'file' | 'dir';
  language?: 'typescript' | 'javascript' | 'json' | 'markdown' | 'html' | 'css' | 'java';
  content?: string;
  children?: ExportFileItem[];
}

export type ExportMode = 'source' | 'ready-to-run';

export type UiBuildStatus =
  | 'BUILD_NOT_EXECUTED'
  | 'QUEUED'
  | 'BUILDING'
  | 'ARTIFACT_READY'
  | 'ARTIFACT_OUTDATED'
  | 'BUILD_FAILED'
  | 'CANCELLED';

export interface BuildArtifactSummary {
  artifactId: string;
  artifactType: string;
  status: string;
  fingerprint: string;
  checksumSha256?: string;
  sizeBytes?: number;
  durationMs?: number;
  exitCode?: number;
  failureReason?: string;
  buildLogs?: string;
  frameworkTarget: string;
  toolchainVersion: string;
  createdAt: string;
  completedAt?: string;
}

export interface BuildStatusResponse {
  readyToRunEnabled: boolean;
  supported: boolean;
  unsupportedReason?: string;
  uiStatus: UiBuildStatus;
  currentFingerprint: string;
  sourceSnapshotHash: string;
  artifact?: BuildArtifactSummary;
  cacheHit?: boolean;
  deduplicated?: boolean;
}

export interface ExportConfiguration {
  projectId: string;
  projectName: string;
  outputOption: ExportOutputOption;
  frameworkTarget: FrameworkTarget;
  stylingOption: StylingOption;
  includeTypeScriptStrict: boolean;
  includeUnitTests: boolean;
  includeStorybook: boolean;
  includeDocumentation: boolean;
  includeMigratedData?: boolean;
  selectedScreenIds: string[];
  exportMode?: ExportMode;
  publicApiBaseUrl?: string;
}

export interface ExportProgressStep {
  id: string;
  label: string;
  status: 'idle' | 'in-progress' | 'completed' | 'error';
}

export interface BundleMetrics {
  totalFiles: number;
  totalLoc: number;
  estimatedSizeKb: number;
  selectedScreensCount: number;
}

