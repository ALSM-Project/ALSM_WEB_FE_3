import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { VsamDataMigrationCard } from '../components/VsamDataMigrationCard';
import { DataMigrationPage } from '../pages/DataMigrationPage';
import { dataMigrationService } from '../services/dataMigration.service';

const mocks = vi.hoisted(() => ({
  getOverview: vi.fn(),
  skipMigration: vi.fn(),
  validateDataset: vi.fn(),
  triggerTransform: vi.fn(),
}));

vi.mock('../services/dataMigration.service', () => ({
  dataMigrationService: {
    getOverview: mocks.getOverview,
    skipMigration: mocks.skipMigration,
    validateDataset: mocks.validateDataset,
    triggerTransform: mocks.triggerTransform,
    uploadDatasets: vi.fn(),
    updateMapping: vi.fn(),
    confirmAllMappings: vi.fn(),
    previewDataset: vi.fn(),
    getJob: vi.fn(),
    cancelJob: vi.fn(),
    deleteDataset: vi.fn(),
    downloadRejectedCsv: vi.fn(),
    importToPostgres: vi.fn(),
    reconcilePostgres: vi.fn(),
  },
}));

vi.mock('@/features/projects/services/project.service', () => ({
  projectService: {
    getProjectById: vi.fn().mockResolvedValue({
      id: 'proj-1',
      name: 'CardDemo Modernization',
      conversionType: 'COBOL_TO_JAVA',
    }),
  },
}));

describe('VSAM Data Migration UI Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders NO_DATA state in Step 5 card and allows explicit Skip data migration', async () => {
    mocks.getOverview.mockResolvedValue({
      projectId: 'proj-1',
      conversionType: 'COBOL_TO_JAVA',
      skipped: false,
      isTrial: false,
      trialRestrictions: {
        previewOnly: false,
        maxDatasetBytes: 262144,
        maxPreviewRows: 50,
        exportAndImportDisabled: false,
      },
      overallState: 'NO_DATA',
      copybooks: [],
      targetTables: [],
      datasets: [],
      jobs: [],
    });
    mocks.skipMigration.mockResolvedValue({ skipped: true, skippedAt: new Date().toISOString() });

    const onOpen = vi.fn();
    render(<VsamDataMigrationCard projectId="proj-1" onOpenWorkspace={onOpen} />);

    await waitFor(() => {
      expect(screen.getByText('No datasets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Skip data migration'));
    await waitFor(() => {
      expect(mocks.skipMigration).toHaveBeenCalledWith('proj-1');
    });

    fireEvent.click(screen.getByText('Open data migration'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('renders DATA_PREPARED metrics & Trial restrictions in DataMigrationPage cleanly', async () => {
    mocks.getOverview.mockResolvedValue({
      projectId: 'proj-1',
      conversionType: 'COBOL_TO_JAVA',
      skipped: false,
      isTrial: true,
      trialRestrictions: {
        previewOnly: true,
        maxDatasetBytes: 262144,
        maxPreviewRows: 50,
        exportAndImportDisabled: true,
      },
      overallState: 'DATA_PREPARED',
      copybooks: [
        {
          id: 'CVACT01Y',
          name: 'CVACT01Y',
          sourceFile: 'CVACT01Y.cpy',
          recordName: 'ACCOUNT-RECORD',
          recordLength: 300,
          minMeaningfulLength: 122,
          ddHints: ['ACCTFILE'],
          fields: [],
          unsupportedFeatures: [],
          fingerprint: 'fp1',
        },
      ],
      targetTables: [
        {
          tableName: 'accounts',
          ddNames: ['ACCTFILE'],
          cobolCopybookHint: 'CVACT01Y',
          primaryKeyColumns: ['acct_id'],
          columns: [],
          dependencies: [],
          fingerprint: 'tfp1',
        },
      ],
      datasets: [
        {
          id: 'ds-1',
          organizationId: 'org-1',
          projectId: 'proj-1',
          fileName: 'acctdata.txt',
          extension: '.txt',
          sizeBytes: 15100,
          sha256: 'sha',
          status: 'DATA_PREPARED',
          detectedFormat: 'FIXED_WIDTH_LINE',
          estimatedRecordCount: 50,
          mapping: {
            copybookId: 'CVACT01Y',
            copybookName: 'CVACT01Y',
            copybookFingerprint: 'fp1',
            targetTableName: 'accounts',
            targetSchemaFingerprint: 'tfp1',
            confidence: 'HIGH',
            stale: false,
            formatMode: 'FIXED_WIDTH_LINE',
            allowTrimmedTrailingFiller: true,
            duplicatePolicy: 'REJECT_ON_CONFLICT',
            fieldMappings: [],
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      jobs: [],
      manifest: {
        version: '1.0',
        projectId: 'proj-1',
        projectName: 'CardDemo Modernization',
        generatedAt: new Date().toISOString(),
        importOrder: ['accounts'],
        tables: [
          {
            tableName: 'accounts',
            datasetId: 'ds-1',
            sourceFileName: 'acctdata.txt',
            csvRelativePath: 'data/datasets/accounts.csv',
            sha256: 'sha',
            primaryKeyColumns: ['acct_id'],
            columns: ['acct_id'],
            sourceRecords: 50,
            preparedRecords: 50,
            rejectedRecords: 0,
            conflictMode: 'REJECT_ON_CONFLICT',
          },
        ],
      },
    });

    render(
      <MemoryRouter initialEntries={['/projects/proj-1/data-migration']}>
        <Routes>
          <Route path="/projects/:projectId/data-migration" element={<DataMigrationPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/^Trial:$/i)).toBeInTheDocument();
      expect(screen.getAllByText('acctdata.txt').length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /^Prepare all datasets$/i })).toBeDisabled();
    });
  });

  it('auto-confirms PENDING_MAPPING datasets and triggers batch transformation on one click', async () => {
    mocks.getOverview.mockResolvedValue({
      projectId: 'proj-1',
      conversionType: 'COBOL_TO_JAVA',
      skipped: false,
      isTrial: false,
      trialRestrictions: {
        previewOnly: false,
        maxDatasetBytes: 262144,
        maxPreviewRows: 50,
        exportAndImportDisabled: false,
      },
      overallState: 'PENDING_MAPPING',
      copybooks: [
        {
          id: 'CVTRA05Y',
          name: 'CVTRA05Y',
          sourceFile: 'CVTRA05Y.cpy',
          recordName: 'TRAN-CAT-BAL',
          recordLength: 50,
          minMeaningfulLength: 20,
          ddHints: ['TCATBALF'],
          fields: [],
          unsupportedFeatures: [],
          fingerprint: 'fp1',
        },
      ],
      targetTables: [
        {
          tableName: 'transaction_category_balances',
          ddNames: ['TCATBALF'],
          cobolCopybookHint: 'CVTRA05Y',
          primaryKeyColumns: ['trancat_acct_id'],
          columns: [],
          dependencies: [],
          fingerprint: 'tfp1',
        },
      ],
      datasets: [
        {
          id: 'ds-pending',
          organizationId: 'org-1',
          projectId: 'proj-1',
          fileName: 'tcatbal.txt',
          extension: '.txt',
          sizeBytes: 3000,
          sha256: 'sha',
          status: 'PENDING_MAPPING',
          detectedFormat: 'FIXED_WIDTH_LINE',
          estimatedRecordCount: 50,
          mapping: {
            copybookId: 'CVTRA05Y',
            copybookName: 'CVTRA05Y',
            copybookFingerprint: 'fp1',
            targetTableName: 'transaction_category_balances',
            targetSchemaFingerprint: 'tfp1',
            confidence: 'MEDIUM',
            stale: false,
            formatMode: 'FIXED_WIDTH_LINE',
            allowTrimmedTrailingFiller: true,
            duplicatePolicy: 'REJECT_ON_CONFLICT',
            fieldMappings: [],
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      jobs: [],
    });
    vi.mocked(dataMigrationService.confirmAllMappings).mockImplementation(async () => ({
      updatedCount: 1,
      overview: await mocks.getOverview(),
    }));
    mocks.triggerTransform.mockResolvedValue({ id: 'job-batch-1' });

    render(
      <MemoryRouter initialEntries={['/projects/proj-1/data-migration']}>
        <Routes>
          <Route path="/projects/:projectId/data-migration" element={<DataMigrationPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const transformBtn = await screen.findByRole('button', { name: /^Prepare all datasets$/i });
    fireEvent.click(transformBtn);

    await waitFor(() => {
      // A single batch request replaces one PATCH per dataset.
      expect(dataMigrationService.confirmAllMappings).toHaveBeenCalledWith('proj-1', 'SKIP_DUPLICATES');
      expect(dataMigrationService.updateMapping).not.toHaveBeenCalled();
      expect(mocks.triggerTransform).toHaveBeenCalledWith('proj-1', {
        duplicatePolicy: 'SKIP_DUPLICATES',
      });
    });
  });

  it('groups pending datasets and points a missing copybook at the project upload', async () => {
    const dataset = {
      id: 'first', fileName: 'accounts.txt', status: 'PENDING_MAPPING',
      detectedFormat: 'FIXED_WIDTH_LINE', estimatedRecordCount: 10,
    };
    mocks.getOverview.mockResolvedValue({
      projectId: 'proj-1', isTrial: false, copybooks: [], jobs: [],
      targetTables: [{ tableName: 'accounts', primaryKeyColumns: ['id'] }],
      datasets: [dataset, { ...dataset, id: 'second', fileName: 'balances.txt' }],
    });
    render(
      <MemoryRouter initialEntries={['/projects/proj-1/data-migration?stage=convert']}>
        <Routes>
          <Route path="/projects/:projectId/data-migration" element={<DataMigrationPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('2 datasets · 2 need mapping · Fixed-width lines')).toBeInTheDocument();
    expect(screen.queryByText(/Active Conversion Stage/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upload copybook' })).toHaveAttribute('href', '/projects/proj-1/upload');
    expect(screen.getByRole('link', { name: 'Back to Workspace' })).toHaveAttribute('href', '/projects/proj-1/screens');
    expect(screen.getByRole('combobox', { name: 'Copybook' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save mapping' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Validate dataset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Prepare all datasets' })).toBeDisabled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Record format' }), { target: { value: 'CSV' } });
    expect(screen.getByRole('combobox', { name: 'Copybook' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save mapping' })).toBeEnabled();
  });
});
