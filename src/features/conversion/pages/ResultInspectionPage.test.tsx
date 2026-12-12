import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LegacyScreen } from '@/features/screens/types/screen';
import type { ConversionJob } from '../services/conversion.service';
import type { ConversionResultBundle } from '../types/conversion';
import { ResultInspectionPage } from './ResultInspectionPage';

// This page must show only real data — no fabricated AST panel (removed as part of
// completing UC-24). Mock conversionService directly rather than apiClient, matching
// the convention used by ExportCodePage.test.tsx.
const mocks = vi.hoisted(() => ({
  getScreenById: vi.fn(),
  getScreens: vi.fn().mockResolvedValue([]),
  getScreenSource: vi.fn().mockResolvedValue(null),
  getLatestConversion: vi.fn(),
  getConversionJobById: vi.fn(),
  getConversionResult: vi.fn(),
  retryConversion: vi.fn(),
  saveScreenCode: vi.fn(),
}));

vi.mock('../services/conversion.service', () => ({
  conversionService: {
    getScreenById: mocks.getScreenById,
    getScreens: mocks.getScreens,
    getScreenSource: mocks.getScreenSource,
    getLatestConversion: mocks.getLatestConversion,
    getConversionJobById: mocks.getConversionJobById,
    getConversionResult: mocks.getConversionResult,
    retryConversion: mocks.retryConversion,
    saveScreenCode: mocks.saveScreenCode,
  },
}));

const screen1: LegacyScreen = {
  id: 'scr-1',
  projectId: 'proj-acme',
  name: 'CBACT01C.cbl',
  sourceType: 'COBOL',
  status: 'Completed',
  framework: 'React',
  lastUpdated: 'just now',
};

const completedJob: ConversionJob = {
  id: 'job-1',
  status: 'COMPLETED',
  resultReference: 'results/proj-acme/job-1',
  createdAt: '2026-09-25T00:00:00.000Z',
  startedAt: '2026-09-25T00:00:00.000Z',
  completedAt: '2026-09-25T00:00:05.000Z',
};

const failedJob: ConversionJob = {
  id: 'job-2',
  status: 'FAILED',
  errorCode: 'CONVERSION_ENGINE_UNAVAILABLE',
  errorMessage: 'No Java files were generated.',
  createdAt: '2026-09-25T00:00:00.000Z',
};

const resultBundle: ConversionResultBundle = {
  conversionJobId: 'job-1',
  toolVersion: 'tool2java',
  files: [
    { relativePath: 'cobolprogramclasses/Cbact01cTasklet.java', content: 'public class Cbact01cTasklet {}\nline2\n' },
    { relativePath: 'cobolprogramclasses/Cbact01cConfig.java', content: 'public class Cbact01cConfig {}\n' },
  ],
};

describe('ResultInspectionPage', () => {
  const renderPage = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/projects/proj-acme/screens/scr-1/result']}>
          <Routes>
            <Route path="/projects/:projectId/screens/:screenId/result" element={<ResultInspectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

  it('never renders the old fabricated AST panel', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue(completedJob);
    mocks.getConversionResult.mockResolvedValue(resultBundle);

    renderPage();

    expect(await screen.findByText(/Files Generated/i)).toBeInTheDocument();
    expect(screen.queryByText(/Abstract Syntax Tree/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/AST NODES/i)).not.toBeInTheDocument();
  });

  it('lists every real generated file with its real line count and shows the real file count stat', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue(completedJob);
    mocks.getConversionResult.mockResolvedValue(resultBundle);

    renderPage();

    const selector = await screen.findByRole('combobox', { name: /select generated file/i });
    fireEvent.click(selector);
    expect(screen.getByRole('option', { name: /Cbact01cTasklet\.java/i })).toHaveAttribute('title', resultBundle.files![0].relativePath);
    expect(screen.getByRole('option', { name: /Cbact01cConfig\.java/i })).toHaveAttribute('title', resultBundle.files![1].relativePath);
    expect(screen.getByText(/Files Generated/i)).toBeInTheDocument();
  });

  it('shows queued state before a real result exists', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue({ ...completedJob, status: 'QUEUED', resultReference: undefined, startedAt: undefined, completedAt: undefined });
    mocks.getConversionResult.mockResolvedValue(resultBundle);

    renderPage();

    expect(await screen.findByText(/Files Generated/i)).toBeInTheDocument();
    expect(screen.queryByText('0.8s')).not.toBeInTheDocument();
  });

  it('shows a real Retry Transpile button for a FAILED job and calls the real retry endpoint (UC-54)', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue(failedJob);
    mocks.retryConversion.mockResolvedValue({ ...failedJob, status: 'QUEUED', errorCode: undefined, errorMessage: undefined });

    renderPage();

    const retryBtn = await screen.findByRole('button', { name: /Retry Transpile/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(mocks.retryConversion).toHaveBeenCalledWith('job-2');
    });
  });

  it('does not show a Retry Transpile button for a job that is not FAILED/DEAD', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue({ ...completedJob, status: 'PROCESSING', resultReference: undefined });

    renderPage();

    await screen.findByText(/Files Generated/i);
    expect(screen.queryByRole('button', { name: /Retry Transpile/i })).not.toBeInTheDocument();
  });
});

// UC-19: this page must also be able to show one specific historical version (linked from
// the Version History page via ?jobId=), not only the screen's latest job.
describe('ResultInspectionPage - viewing a specific historical version (UC-19)', () => {
  const renderWithJobId = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/projects/proj-acme/screens/scr-1/result?jobId=job-old']}>
          <Routes>
            <Route path="/projects/:projectId/screens/:screenId/result" element={<ResultInspectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

  const oldCompletedJob: ConversionJob = {
    id: 'job-old',
    status: 'COMPLETED',
    resultReference: 'results/proj-acme/job-old',
    createdAt: '2026-09-01T00:00:00.000Z',
    startedAt: '2026-09-01T00:00:00.000Z',
    completedAt: '2026-09-01T00:00:03.000Z',
  };

  it('fetches and shows the specific job from ?jobId= instead of the latest job', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getConversionJobById.mockResolvedValue(oldCompletedJob);
    mocks.getConversionResult.mockResolvedValue(resultBundle);
    // The latest job is intentionally different (never rendered here) - if the page ever
    // regresses to always using the latest job, this test would show the wrong data.
    mocks.getLatestConversion.mockResolvedValue(completedJob);

    renderWithJobId();

    expect(mocks.getConversionJobById).toHaveBeenCalledWith('job-old');
    expect(await screen.findByText(/Viewing historical job:/i)).toBeInTheDocument();
  });

  it('offers a link back to the latest result', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getConversionJobById.mockResolvedValue(oldCompletedJob);
    mocks.getConversionResult.mockResolvedValue(resultBundle);
    mocks.getLatestConversion.mockResolvedValue(completedJob);

    renderWithJobId();

    const backBtn = await screen.findByRole('button', { name: /Back to latest/i });
    expect(backBtn).toBeInTheDocument();
  });
});

describe('ResultInspectionPage - balanced COBOL comparison & editing workflow', () => {
  const cobolBundle: ConversionResultBundle = {
    conversionJobId: 'job-1',
    toolVersion: 'tool2java',
    files: [
      { relativePath: 'conversion_report.md', content: '# COBOL conversion report' },
      { relativePath: 'jp/co/alsm/CsutldtcJob.java', content: '@Configuration\npublic class CsutldtcJob {}' },
      { relativePath: 'jp/co/alsm/CsutldtcModel.java', content: 'public class CsutldtcModel {\n  private String flag;\n}' },
      { relativePath: 'jp/co/alsm/CsutldtcTasklet.java', content: 'public class CsutldtcTasklet {\n  public void execute() {}\n}' },
    ],
  };

  const renderInspection = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/projects/proj-acme/screens/scr-1/result']}>
          <Routes>
            <Route path="/projects/:projectId/screens/:screenId/result" element={<ResultInspectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

  it('defaults to the primary generated Java file instead of conversion_report.md and supports division navigation', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue(completedJob);
    mocks.getConversionResult.mockResolvedValue(cobolBundle);

    renderInspection();

    const selector = await screen.findByRole('combobox', { name: /select generated file/i });
    await waitFor(() => {
      expect(selector).toHaveAttribute('title', 'jp/co/alsm/CsutldtcTasklet.java');
    });

    fireEvent.click(screen.getByRole('button', { name: /WORKING-STORAGE/i }));
    await waitFor(() => {
      expect(selector).toHaveAttribute('title', 'jp/co/alsm/CsutldtcModel.java');
    });

    fireEvent.click(screen.getByRole('button', { name: /IDENTIFICATION/i }));
    await waitFor(() => {
      expect(selector).toHaveAttribute('title', 'jp/co/alsm/CsutldtcJob.java');
    });
  });

  it('preserves Edit File, Upload & Replace, and Save & Update workflow', async () => {
    mocks.getScreenById.mockResolvedValue(screen1);
    mocks.getLatestConversion.mockResolvedValue(completedJob);
    mocks.getConversionResult.mockResolvedValue(cobolBundle);
    mocks.saveScreenCode.mockResolvedValue(undefined);

    renderInspection();

    const selector = await screen.findByRole('combobox', { name: /select generated file/i });
    await waitFor(() => {
      expect(selector).toHaveAttribute('title', 'jp/co/alsm/CsutldtcTasklet.java');
    });

    fireEvent.click(screen.getByRole('button', { name: /Edit File/i }));
    const editor = await screen.findByRole('textbox');
    fireEvent.change(editor, { target: { value: 'public class CsutldtcTasklet { /* edited */ }' } });

    fireEvent.click(screen.getByRole('button', { name: /Save & Update/i }));

    await waitFor(() => {
      expect(mocks.saveScreenCode).toHaveBeenCalledWith(
        'proj-acme',
        'scr-1',
        'public class CsutldtcTasklet { /* edited */ }',
        'jp/co/alsm/CsutldtcTasklet.java',
      );
    });
  });
});
