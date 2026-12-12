import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  UploadCloud,
  Database,
  CheckCircle2,
  AlertTriangle,
  Play,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Download,
  RefreshCw,
  ShieldAlert,
  Eye,
  XCircle,
  Loader2,
} from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ROUTES } from '@/shared/constants/routes';
import { projectService } from '@/features/projects/services/project.service';
import type { Project } from '@/features/projects/types/project';
import { dataMigrationService } from '../services/dataMigration.service';
import type {
  DuplicatePolicy,
  MaskedPreviewRow,
  ProjectDataMigrationOverview,
  RecordFormatMode,
} from '../types/dataMigration';

export const DataMigrationPage: React.FC = () => {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const fromStage = searchParams.get('stage')?.toLowerCase() || '';
  const stageLabel =
    fromStage === 'analyze'
      ? 'Stage 2 of 6 • Analyze & Prepare'
      : fromStage === 'convert'
      ? 'Stage 3 of 6 • Convert to Java'
      : fromStage === 'validate'
      ? 'Stage 4 of 6 • Validate Conversion'
      : fromStage === 'review'
      ? 'Stage 5 of 6 • Review Results'
      : null;
  const workspaceBackPath =
    fromStage === 'analyze' || fromStage === 'convert' || fromStage === 'validate'
      ? `${ROUTES.PROJECTS.SCREENS(projectId)}?stage=${fromStage}`
      : ROUTES.PROJECTS.SCREENS(projectId);

  const [project, setProject] = useState<Project | null>(null);
  const [overview, setOverview] = useState<ProjectDataMigrationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [copybookId, setCopybookId] = useState<string>('');
  const [targetTableName, setTargetTableName] = useState<string>('');
  const [formatMode, setFormatMode] = useState<RecordFormatMode>('FIXED_WIDTH_LINE');
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('REJECT_ON_CONFLICT');
  const [allowTrimmedFiller, setAllowTrimmedFiller] = useState(true);

  const [uploading, setUploading] = useState(false);
  const [savingMap, setSavingMap] = useState(false);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [validating, setValidating] = useState(false);
  const [transforming, setTransforming] = useState(false);
  const [batchPolicy, setBatchPolicy] = useState<DuplicatePolicy>('SKIP_DUPLICATES');
  const [previewRows, setPreviewRows] = useState<MaskedPreviewRow[] | null>(null);

  // PostgreSQL direct import / reconcile connection form (never prefilled with passwords)
  const [pgHost, setPgHost] = useState('localhost');
  const [pgPort, setPgPort] = useState(5432);
  const [pgDb, setPgDb] = useState('');
  const [pgUser, setPgUser] = useState('');
  const [pgPassword, setPgPassword] = useState('');
  const [pgRunning, setPgRunning] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAll = async () => {
    if (!projectId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [proj, data] = await Promise.all([
        projectService.getProjectById(projectId).catch(() => null),
        dataMigrationService.getOverview(projectId),
      ]);
      setProject(proj);
      setOverview(data);
      const currentDs =
        data.datasets.find((d) => d.id === selectedDatasetId) ?? data.datasets[0] ?? null;
      if (currentDs) {
        setSelectedDatasetId(currentDs.id);
        setCopybookId(currentDs.mapping?.copybookId || data.copybooks[0]?.id || '');
        setTargetTableName(currentDs.mapping?.targetTableName || data.targetTables[0]?.tableName || '');
        setFormatMode(currentDs.mapping?.formatMode || currentDs.detectedFormat || 'FIXED_WIDTH_LINE');
        setDuplicatePolicy(currentDs.mapping?.duplicatePolicy || 'REJECT_ON_CONFLICT');
        setAllowTrimmedFiller(currentDs.mapping?.allowTrimmedTrailingFiller ?? true);
      }
    } catch (err: unknown) {
      const msg = (err as any)?.response?.data?.message || (err instanceof Error ? err.message : 'Failed to load data migration workspace');
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [projectId]);

  const activeDataset = useMemo(
    () => overview?.datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [overview, selectedDatasetId],
  );

  // Poll active transformation job every 2s until terminal
  const activeJob = useMemo(
    () => overview?.jobs.find((j) => j.status === 'QUEUED' || j.status === 'PROCESSING') ?? null,
    [overview],
  );

  useEffect(() => {
    if (!activeJob) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 2500);
    return () => clearInterval(timer);
  }, [activeJob?.id]);

  const handleSelectDataset = (id: string) => {
    setSelectedDatasetId(id);
    setPreviewRows(null);
    const ds = overview?.datasets.find((d) => d.id === id);
    if (ds) {
      setCopybookId(ds.mapping?.copybookId || overview?.copybooks[0]?.id || '');
      setTargetTableName(ds.mapping?.targetTableName || overview?.targetTables[0]?.tableName || '');
      setFormatMode(ds.mapping?.formatMode || ds.detectedFormat || 'FIXED_WIDTH_LINE');
      setDuplicatePolicy(ds.mapping?.duplicatePolicy || 'REJECT_ON_CONFLICT');
      setAllowTrimmedFiller(ds.mapping?.allowTrimmedTrailingFiller ?? true);
    }
  };

  const extractErrorMessage = (err: unknown, fallback: string): string => {
    const responseMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
    if (typeof responseMsg === 'string' && responseMsg.trim()) return responseMsg;
    if (err instanceof Error && err.message.trim()) return err.message;
    return fallback;
  };

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    if (overview?.isTrial && files.length > 1) {
      setSuccessMsg(null);
      setErrorMsg(
        `Free / Trial plans allow uploading 1 sample dataset (up to ${Math.round(overview.trialRestrictions.maxDatasetBytes / 1024)}KB) at a time for preview/validation. Select 1 file (e.g. acctdata.txt) or upgrade your plan to upload all ${files.length} datasets.`,
      );
      return;
    }
    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await dataMigrationService.uploadDatasets(projectId, files);
      setSuccessMsg(`Uploaded ${res.datasets.length} legacy dataset(s).`);
      if (res.datasets[0]) setSelectedDatasetId(res.datasets[0].id);
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Upload failed'));
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMapping = async () => {
    if (!activeDataset) return;
    setSavingMap(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await dataMigrationService.updateMapping(projectId, activeDataset.id, {
        copybookId: formatMode === 'CSV' ? 'CSV_HEADER' : copybookId,
        targetTableName,
        formatMode,
        duplicatePolicy,
        allowTrimmedTrailingFiller: allowTrimmedFiller,
      });
      setSuccessMsg(`Confirmed mapping for ${activeDataset.fileName} -> ${targetTableName}.`);
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Could not save mapping'));
    } finally {
      setSavingMap(false);
    }
  };

  const handlePreviewAndValidate = async () => {
    if (!activeDataset) return;
    setValidating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await dataMigrationService.validateDataset(projectId, activeDataset.id);
      setPreviewRows(res.previewRows);
      if (res.summary.passed) {
        setSuccessMsg(`Validation passed (${res.summary.validRecords} valid record(s)).`);
      } else {
        setErrorMsg(`Validation found ${res.summary.invalidRecords} invalid record(s) and ${res.summary.duplicateKeyCount} duplicate key(s).`);
      }
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Validation failed'));
    } finally {
      setValidating(false);
    }
  };

  const confirmAllSuggestedMappings = async (policy: DuplicatePolicy): Promise<number> => {
    const all = overview?.datasets ?? [];
    const unmapped = all.filter((d) => !d.mapping);
    if (unmapped.length > 0) {
      throw new Error(
        `Please select a copybook & target table first for: ${unmapped.map((u) => u.fileName).join(', ')}`,
      );
    }
    const toUpdate = all.filter(
      (d) =>
        d.mapping &&
        (d.status === 'PENDING_MAPPING' ||
          d.status === 'UPLOADED' ||
          d.mapping.duplicatePolicy !== policy),
    );
    await Promise.all(
      toUpdate.map((d) =>
        dataMigrationService.updateMapping(projectId, d.id, {
          copybookId: d.mapping!.formatMode === 'CSV' ? 'CSV_HEADER' : d.mapping!.copybookId,
          targetTableName: d.mapping!.targetTableName,
          formatMode: d.mapping!.formatMode,
          duplicatePolicy: policy,
          allowTrimmedTrailingFiller: d.mapping!.allowTrimmedTrailingFiller ?? true,
        }),
      ),
    );
    return toUpdate.length;
  };

  const handleConfirmAllMappings = async () => {
    setConfirmingAll(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updatedCount = await confirmAllSuggestedMappings(batchPolicy);
      setSuccessMsg(
        updatedCount > 0
          ? `Confirmed mappings for ${updatedCount} dataset(s) using policy "${batchPolicy}".`
          : 'All datasets already have confirmed mappings.',
      );
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Could not confirm all mappings'));
    } finally {
      setConfirmingAll(false);
    }
  };

  const handleTransformAll = async () => {
    setTransforming(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await confirmAllSuggestedMappings(batchPolicy);
      const job = await dataMigrationService.triggerTransform(projectId, {
        duplicatePolicy: batchPolicy,
      });
      setSuccessMsg(
        `Batch transformation job ${job.id} queued for all ${overview?.datasets.length ?? 0} dataset(s).`,
      );
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Failed to queue transformation job'));
    } finally {
      setTransforming(false);
    }
  };

  const handleDownloadRejected = async (datasetId: string, fileName: string) => {
    try {
      const blob = await dataMigrationService.downloadRejectedCsv(projectId, datasetId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileName.replace(/\.[^/.]+$/, '')}-rejected.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'Could not download rejected rows'));
    }
  };

  const handlePostgresAction = async (mode: 'import' | 'reconcile') => {
    if (!pgDb || !pgUser || !pgPassword) {
      setErrorMsg('Enter PostgreSQL database, username, and password before connecting.');
      return;
    }
    setPgRunning(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (mode === 'import') {
        const res = await dataMigrationService.importToPostgres(projectId, {
          host: pgHost,
          port: pgPort,
          database: pgDb,
          user: pgUser,
          password: pgPassword,
          conflictMode: duplicatePolicy,
        });
        setSuccessMsg(`Imported ${res.results.length} table(s) transactionally into PostgreSQL.`);
      } else {
        const rep = await dataMigrationService.reconcilePostgres(projectId, {
          host: pgHost,
          port: pgPort,
          database: pgDb,
          user: pgUser,
          password: pgPassword,
        });
        setSuccessMsg(`Reconciliation completed: ${rep.overallStatus}`);
      }
      await loadAll();
    } catch (err: unknown) {
      setErrorMsg(extractErrorMessage(err, 'PostgreSQL operation failed'));
    } finally {
      setPgRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Legacy Data Migration & Reconciliation"
        subtitle={`${project?.name ? `${project.name} — ` : ''}Map legacy record layouts to PostgreSQL schemas, validate records, and prepare reproducible migration bundles.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(workspaceBackPath)}
              className="text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Programs Workspace</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadAll()}
              className="text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => navigate(ROUTES.PROJECTS.EXPORT(projectId))}
              className="bg-[#244A70] hover:bg-[#1B3856] text-white text-xs font-bold cursor-pointer"
            >
              <span>Proceed to Export</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        }
      />

      <div className="bg-white border border-[#E2E8F0] rounded-xl px-4 sm:px-6 py-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-[#EEF1F6] border border-[#D9E2EC] text-[#244A70]">
              Optional Data Migration Track
            </span>
            {stageLabel && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-50 border border-slate-200 text-slate-700">
                Active Conversion Stage: {stageLabel}
              </span>
            )}
          </div>
       
        </div>
      </div>

      {overview?.isTrial && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start space-x-2.5 text-xs text-amber-900">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>Free / Trial Plan Restriction:</strong> Trial accounts allow 1 sample dataset (up to{' '}
              {Math.round(overview.trialRestrictions.maxDatasetBytes / 1024)}KB) and masked preview/validation up to{' '}
              {overview.trialRestrictions.maxPreviewRows} rows. Full transformation, Option B export, and PostgreSQL import require an upgraded plan.
            </div>
          </div>
          <Link
            to={ROUTES.BILLING.UPGRADE_ENTERPRISE}
            className="text-xs font-bold text-[#244A70] underline shrink-0"
          >
            Upgrade Plan
          </Link>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-800 flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Upload & Dataset Inventory */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#091E42]">1. Legacy Datasets</h2>
            <span className="text-[11px] font-semibold text-[#6B778C]">
              .txt, .dat, .csv, .zip
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.dat,.csv,.zip"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void handleUploadFiles(files);
            }}
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="w-full border-2 border-dashed border-[#CBD5E1] hover:border-[#244A70] rounded-xl p-5 text-center transition-colors cursor-pointer bg-[#F7F9FC]"
          >
            <UploadCloud className="w-6 h-6 mx-auto text-[#244A70] mb-1.5" />
            <p className="text-xs font-bold text-[#091E42]">
              {uploading ? 'Uploading & inspecting layouts…' : 'Upload Legacy Data Extracts'}
            </p>
            <p className="text-[11px] text-[#6B778C] mt-0.5">
              {overview?.isTrial
                ? `Trial plan: select 1 sample file up to ${Math.round(overview.trialRestrictions.maxDatasetBytes / 1024)}KB`
                : 'Never blocks Java compilation or Schema-only exports'}
            </p>
          </button>

          {(overview?.datasets.length ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#42526E]">
                {overview?.datasets.length} dataset(s) uploaded
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={confirmingAll || !overview?.datasets.some((d) => d.mapping)}
                onClick={() => void handleConfirmAllMappings()}
                className="h-7 px-2.5 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                {confirmingAll ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                )}
                <span>{confirmingAll ? 'Confirming…' : 'Confirm All Suggested'}</span>
              </Button>
            </div>
          )}

          <div className="divide-y divide-[#E5EAF0] border border-[#E5EAF0] rounded-xl overflow-hidden">
            {overview?.datasets.length === 0 && (
              <div className="p-4 text-xs text-[#6B778C] text-center">
                No datasets uploaded yet.
              </div>
            )}
            {overview?.datasets.map((ds) => (
              <div
                key={ds.id}
                onClick={() => handleSelectDataset(ds.id)}
                className={`p-3 text-xs cursor-pointer transition-colors flex items-center justify-between ${
                  ds.id === selectedDatasetId ? 'bg-[#EEF1F6]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <p className="font-bold text-[#091E42] truncate">{ds.fileName}</p>
                  <p className="text-[11px] text-[#42526E]">
                    {ds.estimatedRecordCount} rows • {ds.detectedFormat} •{' '}
                    {ds.mapping?.targetTableName || 'Unmapped'}
                  </p>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      ds.status === 'DATA_PREPARED' || ds.status === 'VALIDATED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : ds.status === 'FAILED'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    {ds.status}
                  </span>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await dataMigrationService.deleteDataset(projectId, ds.id);
                      await loadAll();
                    }}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Delete dataset"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mapping & Validation */}
        <div className="lg:col-span-2 bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-5">
          {!activeDataset ? (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-6 py-8 space-y-2.5">
              <div className="w-10 h-10 rounded-full bg-[#F7F9FC] border border-[#D9E2EC] flex items-center justify-center text-[#244A70]">
                <Database className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-[#091E42]">No Legacy Dataset Selected</p>
              <p className="text-xs text-[#6B778C] max-w-md">
                Upload or select a dataset on the left to configure Copybook-to-PostgreSQL mapping, preview masked rows, and validate.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5EAF0] pb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#091E42]">
                    2. Layout Mapping & Validation: <span className="font-mono">{activeDataset.fileName}</span>
                  </h2>
                  {activeDataset.mapping?.stale && (
                    <p className="text-xs text-amber-700 font-semibold mt-0.5">
                      Stale mapping: {activeDataset.mapping.staleReason}
                    </p>
                  )}
                </div>
                <div className="flex items-center space-x-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={validating}
                    onClick={handlePreviewAndValidate}
                    className="text-xs font-bold space-x-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{validating ? 'Validating…' : 'Validate & Mask Preview'}</span>
                  </Button>
                  <Button
                    type="button"
                    disabled={savingMap}
                    onClick={handleSaveMapping}
                    className="bg-[#244A70] hover:bg-[#1B3856] text-white text-xs font-bold cursor-pointer"
                  >
                    {savingMap ? 'Saving…' : 'Confirm Mapping'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">Format Mode</span>
                  <select
                    value={formatMode}
                    onChange={(e) => setFormatMode(e.target.value as RecordFormatMode)}
                    className="w-full rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    <option value="FIXED_WIDTH_LINE">Fixed-Width Line Text</option>
                    <option value="FIXED_WIDTH_CONTINUOUS">Fixed-Width Continuous</option>
                    <option value="CSV">CSV (Header)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">COBOL Copybook / FD</span>
                  <select
                    value={copybookId}
                    disabled={formatMode === 'CSV'}
                    onChange={(e) => setCopybookId(e.target.value)}
                    className="w-full rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white disabled:bg-slate-100"
                  >
                    {overview?.copybooks.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.recordLength}B)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">Target PostgreSQL Table</span>
                  <select
                    value={targetTableName}
                    onChange={(e) => setTargetTableName(e.target.value)}
                    className="w-full rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    {overview?.targetTables.map((t) => (
                      <option key={t.tableName} value={t.tableName}>
                        {t.tableName} (PK: {t.primaryKeyColumns.join(',')})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">Duplicate Key Policy</span>
                  <select
                    value={duplicatePolicy}
                    onChange={(e) => setDuplicatePolicy(e.target.value as DuplicatePolicy)}
                    className="w-full rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    <option value="REJECT_ON_CONFLICT">Reject on Conflict (Strict)</option>
                    <option value="SKIP_DUPLICATES">Skip Duplicates (Log Rejected)</option>
                    <option value="UPSERT">Upsert (Last Wins)</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center space-x-2 text-xs text-[#42526E]">
                <input
                  type="checkbox"
                  checked={allowTrimmedFiller}
                  onChange={(e) => setAllowTrimmedFiller(e.target.checked)}
                />
                <span>Allow trimmed trailing FILLER whitespace on line-delimited text extracts</span>
              </label>

              {/* Validation summary */}
              {activeDataset.validation && (
                <div className="bg-[#F7F9FC] border border-[#D9E2EC] rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#091E42]">
                      Validation: {activeDataset.validation.validRecords} / {activeDataset.validation.totalRecords} valid •{' '}
                      {activeDataset.validation.duplicateKeyCount} duplicate key(s) • Encoding: {activeDataset.validation.encodingStatus}
                    </span>
                    {activeDataset.transformArtifact?.rejectedCsvRelativePath && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadRejected(activeDataset.id, activeDataset.fileName)}
                        className="text-xs font-bold text-[#244A70] underline flex items-center space-x-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Rejected Rows CSV</span>
                      </button>
                    )}
                  </div>
                  {activeDataset.validation.issues.length > 0 && (
                    <ul className="space-y-1 text-rose-700 max-h-32 overflow-y-auto font-mono text-[11px]">
                      {activeDataset.validation.issues.slice(0, 15).map((iss, idx) => (
                        <li key={idx}>
                          Row {iss.rowNumber} [{iss.code}] {iss.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Masked Preview Rows */}
              {previewRows && previewRows.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-[#091E42]">
                    Masked Record Preview (Sensitive Fields Redacted)
                  </h3>
                  <div className="overflow-x-auto border border-[#D9E2EC] rounded-xl">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#F7F9FC] text-[#42526E] font-bold border-b border-[#D9E2EC]">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          {Object.keys(previewRows[0].parsedColumns).slice(0, 7).map((col) => (
                            <th key={col} className="py-2 px-3 font-mono">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5EAF0]">
                        {previewRows.slice(0, 10).map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="py-2 px-3 font-mono text-[#6B778C]">{r.rowNumber}</td>
                            {Object.keys(previewRows[0].parsedColumns).slice(0, 7).map((col) => (
                              <td key={col} className="py-2 px-3 font-mono text-[#091E42] truncate max-w-[140px]">
                                {r.parsedColumns[col] ?? 'NULL'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Step 3 & 4: Asynchronous Transformation + Import/Reconciliation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#091E42]">
                3. Asynchronous CSV Transformation & Manifest
              </h2>
              <p className="text-[11px] text-[#6B778C] mt-0.5">
                Auto-confirms suggested mappings and converts all datasets in one batch job.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Batch Duplicate Key Policy"
                value={batchPolicy}
                onChange={(e) => setBatchPolicy(e.target.value as DuplicatePolicy)}
                className="h-8 rounded-lg border border-[#D9E2EC] px-2 text-xs bg-white text-[#091E42]"
              >
                <option value="SKIP_DUPLICATES">Skip Duplicates (Log Rejected)</option>
                <option value="UPSERT">Upsert (Last Wins)</option>
                <option value="REJECT_ON_CONFLICT">Reject on Conflict (Strict)</option>
              </select>
              <Button
                type="button"
                size="sm"
                disabled={transforming || Boolean(activeJob) || Boolean(overview?.isTrial) || !overview?.datasets.length}
                onClick={handleTransformAll}
                className="bg-[#244A70] hover:bg-[#1B3856] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                {transforming || activeJob ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {transforming
                    ? 'Queueing…'
                    : activeJob
                      ? `Transforming (${activeJob.progressPct}%)…`
                      : 'Transform Datasets (All)'}
                </span>
              </Button>
            </div>
          </div>

          {activeJob && (
            <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 space-y-2 text-xs text-[#091E42]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-[#244A70] animate-spin shrink-0" />
                  <div className="min-w-0">
                    <span className="font-semibold">
                      {activeJob.status === 'QUEUED'
                        ? 'Queued for CSV transformation…'
                        : `Transforming datasets to PostgreSQL CSV (${activeJob.progressPct}%)…`}
                    </span>
                    <span className="ml-2 text-[11px] text-[#42526E] font-mono">
                      Job {activeJob.id}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await dataMigrationService.cancelJob(projectId, activeJob.id);
                    await loadAll();
                  }}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Cancel Job</span>
                </button>
              </div>
              <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#244A70] transition-all duration-300 rounded-full"
                  style={{ width: `${Math.max(6, activeJob.progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {overview?.manifest ? (
            <div className="overflow-x-auto border border-[#D9E2EC] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F9FC] text-[#42526E] font-bold border-b border-[#D9E2EC]">
                  <tr>
                    <th className="py-2.5 px-3">Target Table</th>
                    <th className="py-2.5 px-3">Source File</th>
                    <th className="py-2.5 px-3 text-right">Prepared</th>
                    <th className="py-2.5 px-3 text-right">Rejected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAF0]">
                  {overview.manifest.tables.map((t) => (
                    <tr key={t.tableName}>
                      <td className="py-2 px-3 font-mono font-semibold text-[#091E42]">{t.tableName}</td>
                      <td className="py-2 px-3 text-[#42526E]">{t.sourceFileName}</td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-700">{t.preparedRecords}</td>
                      <td className="py-2 px-3 text-right font-mono text-amber-700">{t.rejectedRecords}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-[#6B778C]">
              Run transformation to generate deterministic PostgreSQL CSV files, SHA-256 manifest, and portable import scripts.
            </p>
          )}
        </div>

        {/* Optional Target PostgreSQL Import & Reconciliation */}
        <div className="bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-4">
          <div className="flex items-center space-x-2">
            <Database className="w-4 h-4 text-[#244A70]" />
            <h2 className="text-sm font-bold text-[#091E42]">
              4. Direct PostgreSQL Import & Reconciliation (Optional)
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <input
              type="text"
              placeholder="Host (e.g. localhost)"
              value={pgHost}
              onChange={(e) => setPgHost(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            <input
              type="number"
              placeholder="Port (5432)"
              value={pgPort}
              onChange={(e) => setPgPort(Number(e.target.value))}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            <input
              type="text"
              placeholder="Database Name"
              value={pgDb}
              onChange={(e) => setPgDb(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            <input
              type="text"
              placeholder="DB User"
              value={pgUser}
              onChange={(e) => setPgUser(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            <input
              type="password"
              placeholder="DB Password"
              value={pgPassword}
              onChange={(e) => setPgPassword(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2 sm:col-span-2"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={pgRunning || !overview?.manifest || Boolean(overview?.isTrial)}
              onClick={() => void handlePostgresAction('import')}
              className="bg-[#244A70] hover:bg-[#1B3856] text-white text-xs font-bold cursor-pointer"
            >
              {pgRunning ? 'Running…' : 'Load Data into PostgreSQL'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pgRunning || !overview?.manifest}
              onClick={() => void handlePostgresAction('reconcile')}
              className="text-xs font-bold cursor-pointer"
            >
              Verify Reconciliation Counts
            </Button>
          </div>

          {overview?.lastReconciliationReport && (
            <div className="border border-[#D9E2EC] rounded-xl p-3 bg-[#F7F9FC] space-y-2 text-xs">
              <div className="flex items-center justify-between font-bold">
                <span>Reconciliation Result</span>
                <span
                  className={
                    overview.lastReconciliationReport.overallStatus === 'PASSED'
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }
                >
                  {overview.lastReconciliationReport.overallStatus}
                </span>
              </div>
              <div className="space-y-1 text-[11px] font-mono">
                {overview.lastReconciliationReport.tables.map((t) => (
                  <div key={t.tableName} className="flex justify-between">
                    <span>{t.tableName}</span>
                    <span>
                      csv={t.expectedPreparedRows} / pg={t.actualPostgresRows} ({t.status})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
