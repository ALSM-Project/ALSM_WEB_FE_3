import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  UploadCloud,
  Database,
  CheckCircle2,
  AlertTriangle,
  Play,
  Trash2,
  ArrowLeft,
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
import { datasetStatusLabel, duplicatePolicyLabels, mappingBlockers, recordFormatLabels, summarizeDatasets } from '../presentation';

export const DataMigrationPage: React.FC = () => {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [overview, setOverview] = useState<ProjectDataMigrationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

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
  const [pgFeedback, setPgFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const postgresInputsMissing = !pgDb.trim() || !pgUser.trim() || !pgPassword;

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
      applyOverview(data);
    } catch (err: unknown) {
      const msg = (err as any)?.response?.data?.message || (err instanceof Error ? err.message : 'Failed to load data migration workspace');
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const applyOverview = (data: ProjectDataMigrationOverview) => {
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
  };

  useEffect(() => {
    void loadAll();
  }, [projectId]);

  const activeDataset = useMemo(
    () => overview?.datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [overview, selectedDatasetId],
  );
  const datasets = overview?.datasets ?? [];
  const datasetList = summarizeDatasets(datasets);
  const savedMapping = activeDataset?.mapping;
  const blockers = mappingBlockers(overview, formatMode, copybookId, targetTableName);
  const staleTarget = savedMapping?.stale && savedMapping.staleReason?.startsWith('Target PostgreSQL');
  const mappingChanged = !savedMapping || savedMapping.stale || savedMapping.formatMode !== formatMode
    || (formatMode !== 'CSV' && savedMapping.copybookId !== copybookId)
    || savedMapping.targetTableName !== targetTableName || savedMapping.duplicatePolicy !== duplicatePolicy
    || (savedMapping.allowTrimmedTrailingFiller ?? true) !== allowTrimmedFiller;
  const batchBlockers = datasets.filter(({ mapping }) => {
    if (!mapping) return true;
    const missing = mappingBlockers(overview, mapping.formatMode, mapping.copybookId, mapping.targetTableName);
    return missing.copybook || missing.targetTable;
  });

  // Poll active transformation job every 2s until terminal
  const activeJob = useMemo(
    () => overview?.jobs.find((j) => j.status === 'QUEUED' || j.status === 'PROCESSING') ?? null,
    [overview],
  );

  useEffect(() => {
    if (!activeJob) return;
    let active = true;
    const timer = setInterval(() => {
      void dataMigrationService.getOverview(projectId).then((data) => {
        if (active) setOverview(data);
      }, () => undefined);
    }, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [projectId, activeJob?.id]);

  const handleSelectDataset = (id: string) => {
    setSelectedDatasetId(id);
    setPreviewRows(null);
    setMappingError(null);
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
      setUploadError('Select one file for the trial.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await dataMigrationService.uploadDatasets(projectId, files);
      setSuccessMsg(`${res.datasets.length} ${res.datasets.length === 1 ? 'dataset' : 'datasets'} uploaded.`);
      if (res.datasets[0]) setSelectedDatasetId(res.datasets[0].id);
      await loadAll();
    } catch (err: unknown) {
      setUploadError(extractErrorMessage(err, 'Upload failed. Choose a file and retry.'));
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMapping = async () => {
    if (!activeDataset || blockers.copybook || blockers.targetTable || savingMap || validating) return;
    setSavingMap(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setMappingError(null);
    try {
      await dataMigrationService.updateMapping(projectId, activeDataset.id, {
        copybookId: formatMode === 'CSV' ? 'CSV_HEADER' : copybookId,
        targetTableName,
        formatMode,
        duplicatePolicy,
        allowTrimmedTrailingFiller: allowTrimmedFiller,
      });
      setSuccessMsg(`Mapping saved for ${activeDataset.fileName}.`);
      await loadAll();
    } catch (err: unknown) {
      setMappingError(extractErrorMessage(err, 'Could not save mapping. Try again.'));
    } finally {
      setSavingMap(false);
    }
  };

  const handlePreviewAndValidate = async () => {
    if (!activeDataset || mappingChanged || blockers.copybook || blockers.targetTable || savingMap || validating) return;
    setValidating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setMappingError(null);
    try {
      const res = await dataMigrationService.validateDataset(projectId, activeDataset.id);
      setPreviewRows(res.previewRows);
      if (res.summary.passed) {
        setSuccessMsg(`Validation passed (${res.summary.validRecords} valid record(s)).`);
      }
      await loadAll();
    } catch (err: unknown) {
      setMappingError(extractErrorMessage(err, 'Could not validate dataset. Try again.'));
    } finally {
      setValidating(false);
    }
  };

  /** One request: the backend confirms every suggested mapping and returns the refreshed overview. */
  const confirmAllSuggestedMappings = async (policy: DuplicatePolicy): Promise<number> => {
    const unmapped = (overview?.datasets ?? []).filter((d) => !d.mapping);
    if (unmapped.length > 0) {
      throw new Error(
        `Please select a copybook & target table first for: ${unmapped.map((u) => u.fileName).join(', ')}`,
      );
    }
    const { updatedCount, overview: refreshed } = await dataMigrationService.confirmAllMappings(projectId, policy);
    applyOverview(refreshed);
    return updatedCount;
  };

  const handleConfirmAllMappings = async () => {
    setConfirmingAll(true);
    setBatchError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updatedCount = await confirmAllSuggestedMappings(batchPolicy);
      setSuccessMsg(
        updatedCount > 0
          ? `Confirmed ${updatedCount} ${updatedCount === 1 ? 'mapping' : 'mappings'} · ${duplicatePolicyLabels[batchPolicy]}.`
          : 'All datasets already have confirmed mappings.',
      );
    } catch (err: unknown) {
      setBatchError(extractErrorMessage(err, 'Could not confirm all mappings.'));
    } finally {
      setConfirmingAll(false);
    }
  };

  const handleTransformAll = async () => {
    setTransforming(true);
    setBatchError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await confirmAllSuggestedMappings(batchPolicy);
      await dataMigrationService.triggerTransform(projectId, {
        duplicatePolicy: batchPolicy,
      });
      await loadAll();
    } catch (err: unknown) {
      setBatchError(extractErrorMessage(err, 'Could not prepare CSV. Try again.'));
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
    if (postgresInputsMissing || !overview?.manifest || pgRunning) return;
    setPgRunning(true);
    setPgFeedback(null);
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
        });
        const loaded = res.results.reduce((total, result) => total + result.loadedRows, 0);
        const skipped = res.results.reduce((total, result) => total + (result.skippedRows ?? 0), 0);
        setPgFeedback({ text: `${loaded} rows written${skipped ? ` · ${skipped} existing rows skipped` : ''}.` });
      } else {
        await dataMigrationService.reconcilePostgres(projectId, {
          host: pgHost,
          port: pgPort,
          database: pgDb,
          user: pgUser,
          password: pgPassword,
        });
      }
      await loadAll();
    } catch (err: unknown) {
      const dbIssue = (err as { response?: { data?: { details?: Array<{
        field?: string; constraint?: string; maskedRecordPreview?: string; suggestedResolution?: string;
      }> } } })?.response?.data?.details?.[0];
      const message = extractErrorMessage(err, 'Could not complete the PostgreSQL operation.');
      setPgFeedback({
        text: [message, dbIssue?.field, dbIssue?.constraint, dbIssue?.maskedRecordPreview, dbIssue?.suggestedResolution]
          .filter(Boolean).join(' · '),
        error: true,
      });
    } finally {
      setPgRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Data migration"
        subtitle={project?.name ? `Project: ${project.name}` : undefined}
        actions={
          <Link
            to={ROUTES.PROJECTS.SCREENS(projectId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E2EC] bg-white px-3.5 py-2 text-xs font-semibold text-[#091E42] hover:bg-slate-50 shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-primary" /> Back to Workspace
          </Link>
        }
      />

      {/* Compact 4-Step Pipeline Indicator */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { step: '1', label: 'Upload Datasets', desc: `${datasets.length} file(s)`, done: datasets.length > 0 },
          {
            step: '2',
            label: 'Map & Validate',
            desc: datasets.length > 0 && batchBlockers.length === 0 ? 'All mapped' : 'Pending mapping',
            done: datasets.length > 0 && batchBlockers.length === 0,
          },
          {
            step: '3',
            label: 'Prepare CSV',
            desc: overview?.manifest ? `${overview.manifest.tables.length} table(s) ready` : 'Not prepared',
            done: Boolean(overview?.manifest),
          },
          {
            step: '4',
            label: 'PostgreSQL Import',
            desc: 'Optional runtime seed',
            done: false,
          },
        ].map((item) => (
          <div
            key={item.step}
            className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-3 bg-white ${
              item.done ? 'border-emerald-200 bg-emerald-50/30' : 'border-[#E2E8F0]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                item.done ? 'bg-emerald-600 text-white' : 'bg-[#EEF1F6] text-[#244A70]'
              }`}
            >
              {item.done ? '✓' : item.step}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#091E42] truncate">{item.label}</p>
              <p className="text-xs text-[#64748B] truncate">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>

      {overview?.isTrial && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start space-x-2.5 text-xs text-amber-900">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>Trial:</strong> Preview and validate up to {overview.trialRestrictions.maxPreviewRows} rows.
              {' '}Upgrade to prepare CSV, export data or import into PostgreSQL.
            </div>
          </div>
          <Link
            to={ROUTES.BILLING.UPGRADE_ENTERPRISE}
            className="text-xs font-bold text-link underline shrink-0"
          >
            Upgrade plan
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
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div
          className={`bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-4 ${
            activeDataset ? 'lg:col-span-1' : 'lg:col-span-3'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#E5EAF0] pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#091E42]">Datasets</h2>
              <p className="text-xs text-[#42526E] mt-0.5">
                Upload VSAM, fixed-width, CSV, or ZIP datasets to map against COBOL copybooks.
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void loadAll()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh datasets
            </Button>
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
            className={`w-full border-2 border-dashed border-[#CBD5E1] hover:border-[#244A70] rounded-xl text-center transition-colors cursor-pointer bg-[#F7F9FC] hover:bg-[#F0F4F8] ${
              activeDataset ? 'p-5' : 'py-9 px-6'
            }`}
          >
            <div className="w-10 h-10 rounded-full bg-white border border-[#DCE3EC] shadow-2xs flex items-center justify-center mx-auto mb-2.5">
              <UploadCloud className="w-5 h-5 text-[#244A70]" />
            </div>
            <p className="text-xs font-bold text-[#091E42]">
              {uploading ? 'Uploading…' : 'Upload datasets'}
            </p>
            <p className="text-xs text-[#42526E] mt-1">
              Supported formats: .txt, .dat, .csv, .zip
              {overview?.isTrial && ` · 1 file, up to ${Math.round(overview.trialRestrictions.maxDatasetBytes / 1024)} KB`}
            </p>
          </button>
          {uploadError && <p role="alert" className="text-xs text-rose-700">{uploadError}</p>}
          {!overview && loading && <p role="status" className="text-xs text-slate-600">Loading datasets…</p>}
          {overview && datasets.length === 0 && <p className="text-xs text-slate-600">Upload a dataset to start mapping.</p>}
          {datasets.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#42526E]">{datasetList.summary}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={confirmingAll || transforming || Boolean(activeJob) || !datasets.length || batchBlockers.length > 0}
                onClick={() => void handleConfirmAllMappings()}
                className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
              >
                {confirmingAll && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{confirmingAll ? 'Confirming…' : 'Confirm all mappings'}</span>
              </Button>
            </div>
          )}
          {datasets.length > 0 && <div className="divide-y divide-[#E5EAF0] border-t border-[#E5EAF0]">
            {datasets.map((ds) => (
              <div
                key={ds.id}
                className={`p-2 text-xs transition-colors flex items-center justify-between gap-2 ${
                  ds.id === selectedDatasetId ? 'bg-[#EEF1F6]' : 'hover:bg-slate-50'
                }`}
              >
                <button type="button" aria-pressed={ds.id === selectedDatasetId} disabled={savingMap || validating} onClick={() => handleSelectDataset(ds.id)} className="min-w-0 flex-1 cursor-pointer text-left p-1 rounded">
                  <span className="block font-bold text-[#091E42] truncate" title={ds.fileName}>{ds.fileName}</span>
                  <span className="block text-[11px] text-[#42526E]">
                    {[ds.transformArtifact && !ds.mapping?.stale ? `${ds.transformArtifact.sourceRecords} records` : `≈${ds.estimatedRecordCount} rows`, !datasetList.showFormatInSummary && recordFormatLabels[ds.detectedFormat], ds.mapping?.targetTableName].filter(Boolean).join(' · ')}
                  </span>
                </button>
                <div className="flex items-center space-x-2 shrink-0">
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                      ds.status === 'DATA_PREPARED' || ds.status === 'VALIDATED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : ds.status === 'FAILED'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    {datasetStatusLabel(ds)}
                  </span>
                  <details className="relative">
                    <summary aria-label={`Actions for ${ds.fileName}`} className="list-none cursor-pointer rounded px-2 py-1 text-base hover:bg-slate-200">⋯</summary>
                    <button type="button" className="absolute z-10 right-0 mt-1 flex items-center gap-1.5 whitespace-nowrap rounded bg-white border border-slate-200 px-2 py-1.5 text-rose-700 shadow-sm"
                      onClick={async () => {
                        try {
                          await dataMigrationService.deleteDataset(projectId, ds.id);
                          await loadAll();
                        } catch (err) {
                          setErrorMsg(extractErrorMessage(err, 'Could not delete dataset.'));
                        }
                      }}>
                      <Trash2 className="w-3.5 h-3.5" /> Delete dataset
                    </button>
                  </details>
                </div>
              </div>
            ))}
          </div>}
        </div>

        {/* Mapping & Validation */}
        <div className={activeDataset ? 'lg:col-span-2 bg-white border border-[#D9E2EC] rounded-2xl p-5 shadow-2xs space-y-5' : 'hidden'}>
          {!activeDataset ? (
            null
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5EAF0] pb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#091E42]">
                    Mapping
                  </h2>
                  <p className="font-mono text-xs text-slate-600">{activeDataset.fileName}</p>
                </div>
                <div className="flex items-center space-x-2">
                  <Button
                    type="button"
                    variant={mappingChanged ? 'outline' : 'primary'}
                    disabled={validating || savingMap || mappingChanged || blockers.copybook || blockers.targetTable}
                    aria-describedby={mappingChanged ? 'migration-validation-hint' : undefined}
                    onClick={handlePreviewAndValidate}
                    className="text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {validating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{validating ? 'Validating…' : 'Validate dataset'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant={mappingChanged ? 'primary' : 'outline'}
                    disabled={savingMap || validating || blockers.copybook || blockers.targetTable}
                    onClick={handleSaveMapping}
                    className="text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    {savingMap && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{savingMap ? 'Saving…' : 'Save mapping'}</span>
                  </Button>
                </div>
              </div>
              {mappingChanged && <p id="migration-validation-hint" className="text-xs text-slate-600">Save mapping to validate.</p>}
              {mappingError && <p role="alert" className="text-xs text-rose-700">{mappingError}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">Record format</span>
                  <NativeSelect
                    value={formatMode}
                    onChange={(e) => setFormatMode(e.target.value as RecordFormatMode)}
                    wrapperClassName="block w-full"
                    className="rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    {formatMode === 'AUTO' && <option value="AUTO">{recordFormatLabels.AUTO}</option>}
                    <option value="FIXED_WIDTH_LINE">{recordFormatLabels.FIXED_WIDTH_LINE}</option>
                    <option value="FIXED_WIDTH_CONTINUOUS">{recordFormatLabels.FIXED_WIDTH_CONTINUOUS}</option>
                    <option value="CSV">{recordFormatLabels.CSV}</option>
                  </NativeSelect>
                </label>

                <div className="space-y-1">
                  <label htmlFor="migration-copybook" className="font-semibold text-[#42526E]">Copybook</label>
                  <NativeSelect
                    id="migration-copybook"
                    value={formatMode === 'CSV' || blockers.copybook ? '' : copybookId}
                    disabled={formatMode === 'CSV'}
                    aria-invalid={blockers.copybook}
                    aria-describedby={blockers.copybook ? 'migration-copybook-error' : undefined}
                    onChange={(e) => setCopybookId(e.target.value)}
                    wrapperClassName="block w-full"
                    className="rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white disabled:bg-slate-100"
                  >
                    <option value="" disabled>{formatMode === 'CSV' ? 'Uses CSV headers' : 'Select a copybook'}</option>
                    {overview?.copybooks.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.recordLength}B)
                      </option>
                    ))}
                  </NativeSelect>
                  {blockers.copybook && <div id="migration-copybook-error" className="text-rose-700">
                    {savedMapping?.copybookName && !overview?.copybooks.some(({ id }) => id === savedMapping.copybookId)
                      ? `Copybook ${savedMapping.copybookName} is missing.`
                      : 'Select a copybook.'}{' '}
                    <Link to={ROUTES.PROJECTS.UPLOAD(projectId)} className="font-semibold underline">Upload copybook</Link>
                  </div>}
                  {!blockers.copybook && formatMode !== 'CSV' && savedMapping?.stale && !staleTarget && (
                    <p className="text-amber-700">Review the copybook and save.</p>
                  )}
                </div>

                <div className="space-y-1">
                  <label htmlFor="migration-target-table" className="font-semibold text-[#42526E]">Target table</label>
                  <NativeSelect
                    id="migration-target-table"
                    value={blockers.targetTable ? '' : targetTableName}
                    aria-invalid={blockers.targetTable}
                    aria-describedby={blockers.targetTable ? 'migration-target-error' : undefined}
                    onChange={(e) => setTargetTableName(e.target.value)}
                    wrapperClassName="block w-full"
                    className="rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    <option value="" disabled>Select a target table</option>
                    {overview?.targetTables.map((t) => (
                      <option key={t.tableName} value={t.tableName}>
                        {t.tableName} (PK: {t.primaryKeyColumns.join(',')})
                      </option>
                    ))}
                  </NativeSelect>
                  {blockers.targetTable && <div id="migration-target-error" className="text-rose-700">
                    {savedMapping?.targetTableName ? `Table ${savedMapping.targetTableName} is missing. ` : ''}
                    {overview?.targetTables.length ? 'Select a target table.' : <>
                      No target tables. <Link to={ROUTES.PROJECTS.SCREENS(projectId)} className="font-semibold underline">Open programs</Link>
                    </>}
                  </div>}
                  {!blockers.targetTable && staleTarget && <p className="text-amber-700">Review the target table and save.</p>}
                </div>

                <label className="space-y-1">
                  <span className="font-semibold text-[#42526E]">Duplicate policy</span>
                  <NativeSelect
                    value={duplicatePolicy}
                    onChange={(e) => setDuplicatePolicy(e.target.value as DuplicatePolicy)}
                    wrapperClassName="block w-full"
                    className="rounded-lg border border-[#D9E2EC] px-2.5 py-2 bg-white"
                  >
                    {Object.entries(duplicatePolicyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </NativeSelect>
                  {duplicatePolicy === 'UPSERT' && <span className="block text-slate-600">Keeps the last row for each key.</span>}
                </label>
              </div>

              {formatMode === 'FIXED_WIDTH_LINE' && <details className="text-xs text-[#42526E]">
                <summary className="cursor-pointer font-semibold">Advanced</summary>
                <label className="mt-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowTrimmedFiller}
                  onChange={(e) => setAllowTrimmedFiller(e.target.checked)}
                />
                  Allow trimmed FILLER
                </label>
                <p className="mt-1 text-slate-600">Accept lines with trailing FILLER spaces removed.</p>
              </details>}

              {(activeDataset.transformArtifact?.rejectedCsvRelativePath || activeDataset.errorCode === 'STRICT_VALIDATION_REJECTIONS') && (
                <section className="space-y-2 rounded-xl border border-slate-200 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {activeDataset.fileName} · {activeDataset.errorCode === 'STRICT_VALIDATION_REJECTIONS'
                        ? 'Rejected records' : `${activeDataset.transformArtifact?.rejectedRecords} rejected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDownloadRejected(activeDataset.id, activeDataset.fileName)}
                      className="inline-flex items-center gap-1 font-semibold text-link underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download rejected CSV
                    </button>
                  </div>
                  {!activeDataset.mapping?.stale && activeDataset.transformArtifact?.rejectionSamples?.length ? (
                    <details>
                      <summary className="cursor-pointer font-semibold">View rejection details</summary>
                      <ul className="mt-2 space-y-2">
                        {activeDataset.transformArtifact.rejectionSamples.map((issue, index) => (
                          <li key={index}>
                            <details>
                              <summary className="cursor-pointer">Row {issue.rowNumber} · {issue.message}</summary>
                              <div>{[issue.fieldName, issue.targetColumn, issue.constraint].filter(Boolean).join(' · ')}</div>
                              <div className="break-all">{issue.maskedValue}</div>
                              <div>{issue.suggestedResolution}</div>
                            </details>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </section>
              )}

              {/* Validation summary */}
              {activeDataset.validation && (
                <div className="bg-[#F7F9FC] border border-[#D9E2EC] rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#091E42]">
                      {activeDataset.validation.validRecords}/{activeDataset.validation.totalRecords} valid ·{' '}
                      {activeDataset.validation.invalidRecords} invalid · {activeDataset.validation.duplicateKeyCount} duplicate keys
                    </span>
                  </div>
                  {activeDataset.validation.encodingStatus === 'UNSUPPORTED_BINARY_OR_EBCDIC' && <p className="text-rose-700">Use a UTF-8 or ASCII extract.</p>}
                  {activeDataset.validation.encodingStatus === 'MIXED_CONTROL_BYTES' && <p className="text-rose-700">The extract contains unexpected control bytes.</p>}
                  {activeDataset.validation.issues.length > 0 && <details>
                    <summary className="cursor-pointer font-semibold">View issues ({activeDataset.validation.issues.length + activeDataset.validation.truncatedIssueCount})</summary>
                    <ul className="mt-2 space-y-1 text-rose-700 max-h-40 overflow-y-auto text-[11px]">
                      {activeDataset.validation.issues.slice(0, 15).map((iss, idx) => (
                        <li key={idx}>
                          <details>
                            <summary className="cursor-pointer">Row {iss.rowNumber} · {iss.message}</summary>
                            <code>{iss.code}</code>
                          </details>
                        </li>
                      ))}
                    </ul>
                    {(activeDataset.validation.issues.length > 15 || activeDataset.validation.truncatedIssueCount > 0) && <p className="mt-1 text-slate-600">
                      Showing {Math.min(15, activeDataset.validation.issues.length)} of {activeDataset.validation.issues.length + activeDataset.validation.truncatedIssueCount} issues.
                    </p>}
                  </details>}
                </div>
              )}

              {/* Masked Preview Rows */}
              {previewRows?.length === 0 && <p className="text-xs text-slate-600">No rows to preview.</p>}
              {previewRows && previewRows.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-[#091E42]">Masked preview</h3>
                  <p className="text-xs text-slate-600">Showing {Math.min(10, previewRows.length)} rows · {Math.min(7, Object.keys(previewRows[0].parsedColumns).length)} columns</p>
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
                              <td key={col} className="py-2 px-3 font-mono text-[#091E42] truncate max-w-[140px]" title={r.parsedColumns[col] ?? undefined}>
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="bg-white border border-[#D9E2EC] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="space-y-3">
            <div className="border-b border-[#E5EAF0] pb-3">
              <h2 className="text-sm font-bold text-[#091E42]">
                Prepare CSV
              </h2>
              <p className="text-xs text-[#42526E] mt-0.5">
                Applies batch policy to generate import-ready CSV files.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 bg-[#F8FAFC] border border-[#E5EAF0] rounded-xl p-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
                <span>Batch duplicate policy</span>
                <NativeSelect
                value={batchPolicy}
                onChange={(e) => setBatchPolicy(e.target.value as DuplicatePolicy)}
                className="h-8 rounded-lg border border-[#D9E2EC] px-2.5 text-xs bg-white text-[#091E42] font-semibold"
              >
                  {Object.entries(duplicatePolicyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </NativeSelect>
              </label>
              <Button
                type="button"
                size="sm"
                disabled={transforming || confirmingAll || Boolean(activeJob) || Boolean(overview?.isTrial) || !datasets.length || batchBlockers.length > 0}
                onClick={handleTransformAll}
                className="bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 whitespace-nowrap"
              >
                {transforming || activeJob ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {transforming
                    ? 'Queueing…'
                    : 'Prepare all datasets'}
                </span>
              </Button>
            </div>
          </div>
          {batchBlockers.length > 0 && <div className="text-xs text-amber-800">
            {batchBlockers.length} {batchBlockers.length === 1 ? 'dataset needs' : 'datasets need'} mapping.{' '}
            <button type="button" className="font-semibold underline" disabled={savingMap || validating} onClick={() => handleSelectDataset(batchBlockers[0].id)}>
              Review {batchBlockers[0].fileName}
            </button>
          </div>}
          {batchError && <p role="alert" className="text-xs text-rose-700">{batchError}</p>}

          {activeJob && (
            <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 space-y-2 text-xs text-[#091E42]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-[#244A70] animate-spin shrink-0" />
                  <div className="min-w-0">
                    <span className="font-semibold">
                      {activeJob.status === 'QUEUED'
                        ? 'Queued'
                        : `Preparing CSV · ${activeJob.progressPct}%`}
                    </span>
                    <details className="mt-1 text-[11px] text-[#42526E]">
                      <summary className="cursor-pointer">View job details</summary>
                      <code>{activeJob.id}</code>
                    </details>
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
                  <span>Cancel job</span>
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
            <div className="overflow-x-auto border-t border-[#E5EAF0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F9FC] text-[#42526E] font-bold border-b border-[#D9E2EC]">
                  <tr>
                    <th className="py-2.5 px-3">Target table</th>
                    <th className="py-2.5 px-3">Source file</th>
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
              Prepare CSV to generate files and import scripts.
            </p>
          )}
        </div>

        {/* Optional Target PostgreSQL Import & Reconciliation */}
        <details className="self-start bg-white border border-[#D9E2EC] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
          <summary className="cursor-pointer text-sm font-bold text-[#091E42]">
            <Database className="ml-1 mr-1.5 inline h-4 w-4 text-[#244A70]" aria-hidden="true" /> PostgreSQL
          </summary>
          {!overview?.manifest ? <p className="text-xs text-slate-600">Prepare CSV to connect.</p> : <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="grid gap-1 font-semibold">Host
            <input
              type="text"
              placeholder="localhost"
              value={pgHost}
              onChange={(e) => setPgHost(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            </label>
            <label className="grid gap-1 font-semibold">Port
            <input
              type="number"
              placeholder="5432"
              value={pgPort}
              onChange={(e) => setPgPort(Number(e.target.value))}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            </label>
            <label className="grid gap-1 font-semibold">Database
            <input
              type="text"
              value={pgDb}
              onChange={(e) => setPgDb(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            </label>
            <label className="grid gap-1 font-semibold">Username
            <input
              type="text"
              value={pgUser}
              onChange={(e) => setPgUser(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            </label>
            <label className="grid gap-1 font-semibold sm:col-span-2">Password
            <input
              type="password"
              value={pgPassword}
              onChange={(e) => setPgPassword(e.target.value)}
              className="rounded-lg border border-[#D9E2EC] px-2.5 py-2"
            />
            </label>
          </div>
          {postgresInputsMissing && <p className="text-xs text-slate-600">Enter the database, username and password.</p>}
          {activeDataset && <p className="text-xs text-slate-600">Import policy: {duplicatePolicyLabels[duplicatePolicy]} · {activeDataset.fileName}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={pgRunning || postgresInputsMissing || Boolean(overview?.isTrial)}
              onClick={() => void handlePostgresAction('import')}
              className="bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
            >
              {pgRunning ? 'Running…' : 'Import data'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pgRunning || postgresInputsMissing}
              onClick={() => void handlePostgresAction('reconcile')}
              className="text-xs font-bold cursor-pointer"
            >
              Reconcile counts
            </Button>
          </div>
          {pgFeedback && <p role={pgFeedback.error ? 'alert' : 'status'} className={pgFeedback.error ? 'text-xs text-rose-700' : 'text-xs text-emerald-700'}>{pgFeedback.text}</p>}
          </>}

          {overview?.lastReconciliationReport && (
            <div className="border border-[#D9E2EC] rounded-xl p-3 bg-[#F7F9FC] space-y-2 text-xs">
              <div className="flex items-center justify-between font-bold">
                <span>Reconciliation</span>
                <span
                  className={
                    overview.lastReconciliationReport.overallStatus === 'PASSED'
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }
                >
                  {overview.lastReconciliationReport.overallStatus === 'PASSED' ? 'Counts match' : 'Review results'}
                </span>
              </div>
              <div className="space-y-1 text-[11px] font-mono">
                {overview.lastReconciliationReport.tables.map((t) => (
                  <div key={t.tableName} className="flex justify-between">
                    <span>{t.tableName}</span>
                    <span>
                      {t.expectedPreparedRows} expected / {t.actualPostgresRows} actual · {{ MATCHED: 'Matched', MISMATCH: 'Count mismatch', MISSING_TABLE: 'Missing table', ERROR: 'Check failed' }[t.status]}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </details>
      </div>
    </div>
  );
};
