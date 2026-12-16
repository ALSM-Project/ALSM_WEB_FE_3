import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ValidateBuildView } from './ValidateBuildView';
import { ApiError } from '@/services/api/apiError';
import { conversionService } from '@/features/conversion/services/conversion.service';
import { validationService } from '@/features/conversion/services/validation.service';
import { ValidationRunStatus } from '@/features/conversion/types/validation';
import type { LegacyScreen } from '../types/screen';

vi.mock('@/features/conversion/services/conversion.service', () => ({
  conversionService: {
    getProjectConversions: vi.fn(),
  },
}));

vi.mock('@/features/conversion/services/validation.service', () => ({
  validationService: {
    checkAiValidationReadiness: vi.fn(),
    listValidationRuns: vi.fn(),
    triggerAiValidation: vi.fn(),
    getValidationRun: vi.fn(),
  },
}));

const mockPrograms: LegacyScreen[] = [
  {
    id: 'prg-1',
    projectId: 'proj-1',
    name: 'CSUTLDTC.cbl',
    sourceType: 'COBOL',
    status: 'Completed',
    framework: 'React',
    lastUpdated: 'now',
  },
  {
    id: 'prg-2',
    projectId: 'proj-1',
    name: 'CBACT01C.cbl',
    sourceType: 'COBOL',
    status: 'Completed',
    framework: 'React',
    lastUpdated: 'now',
  },
];

describe('ValidateBuildView Stage 4 AI Code Validator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validationService.checkAiValidationReadiness).mockResolvedValue({ ready: true });
  });

  it('shows the readiness blocker and keeps the AI buttons disabled without starting jobs', async () => {
    vi.mocked(conversionService.getProjectConversions).mockResolvedValue([]);
    vi.mocked(validationService.checkAiValidationReadiness)
      .mockRejectedValueOnce(new ApiError('Provider approval required', 503, undefined, 'AI_PROVIDER_PROFILE_UNAPPROVED'));

    render(<ValidateBuildView projectId="proj-1" programs={mockPrograms} onProceedToReview={vi.fn()} />);

    expect(await screen.findByText(/AI provider approval is incomplete/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Run AI Code Validator/i }).every((button) => button.hasAttribute('disabled'))).toBe(true);
    expect(validationService.triggerAiValidation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Run AI Code Validator/i })[0]).toBeEnabled());
  });

  it.each([
    ['AI_ORGANIZATION_TRIAL', 403, /your workspace is on trial/i],
    ['AI_ORGANIZATION_SUSPENDED', 403, /your workspace is suspended/i],
    ['AI_ORGANIZATION_CONSENT_REQUIRED', 403, /approve AI validation in AI processing consent/i],
    ['AI_PLATFORM_ENTITLEMENT_REQUIRED', 403, /enable AI validation for your organization/i],
    ['AI_CONTRACT_ENTITLEMENT_REQUIRED', 403, /needs an active contract/i],
    ['AI_PROVIDER_PROFILE_UNAPPROVED', 503, /AI provider approval is incomplete/i],
  ] as const)('explains why the API returned %s', async (code, status, message) => {
    vi.mocked(conversionService.getProjectConversions).mockResolvedValue([
      { id: 'job-1', screenId: 'prg-1', status: 'COMPLETED', createdAt: '2026-12-03T10:00:00Z' },
    ]);
    vi.mocked(validationService.listValidationRuns).mockResolvedValue([]);
    vi.mocked(validationService.triggerAiValidation).mockRejectedValueOnce(new ApiError('Blocked', status, undefined, code));

    render(<ValidateBuildView projectId="proj-1" programs={[mockPrograms[0]]} onProceedToReview={vi.fn()} />);
    await waitFor(() => expect(validationService.listValidationRuns).toHaveBeenCalledWith('proj-1', 'job-1'));
    const [runButton] = screen.getAllByRole('button', { name: /Run AI Code Validator/i });
    await waitFor(() => expect(runButton).toBeEnabled());
    fireEvent.click(runButton);

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('runs AI validation and navigates directly to Review Results', async () => {
    vi.mocked(conversionService.getProjectConversions).mockResolvedValue([
      {
        id: 'job-1',
        screenId: 'prg-1',
        status: 'COMPLETED',
        createdAt: '2026-12-03T10:00:00Z',
      },
      {
        id: 'job-2',
        screenId: 'prg-2',
        status: 'COMPLETED',
        createdAt: '2026-12-03T10:05:00Z',
      },
    ]);
    vi.mocked(validationService.listValidationRuns).mockResolvedValue([]);
    vi.mocked(validationService.triggerAiValidation)
      .mockResolvedValueOnce({
        id: 'run-1',
        organizationId: 'org-1',
        projectId: 'proj-1',
        conversionJobId: 'job-1',
        status: ValidationRunStatus.COMPLETED,
        ruleValidationEnabled: true,
        aiValidationEnabled: true,
        findingCount: 2,
        createdAt: '2026-12-03T11:00:00Z',
        updatedAt: '2026-12-03T11:00:05Z',
      })
      .mockResolvedValueOnce({
        id: 'run-2',
        organizationId: 'org-1',
        projectId: 'proj-1',
        conversionJobId: 'job-2',
        status: ValidationRunStatus.COMPLETED,
        ruleValidationEnabled: true,
        aiValidationEnabled: true,
        findingCount: 0,
        createdAt: '2026-12-03T11:00:00Z',
        updatedAt: '2026-12-03T11:00:05Z',
      });

    const onProceedToReview = vi.fn();

    render(
      <ValidateBuildView
        projectId="proj-1"
        projectName="coboolll"
        programs={mockPrograms}
        onProceedToReview={onProceedToReview}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('CSUTLDTC.cbl')).toBeInTheDocument();
      expect(screen.getByText('CBACT01C.cbl')).toBeInTheDocument();
    });

    const runButtons = screen.getAllByRole('button', { name: /Run AI Code Validator/i });
    expect(runButtons).toHaveLength(1);
    fireEvent.click(runButtons[0]);

    await waitFor(() => {
      expect(validationService.triggerAiValidation).toHaveBeenCalledWith('proj-1', 'job-1');
      expect(validationService.triggerAiValidation).toHaveBeenCalledWith('proj-1', 'job-2');
      expect(onProceedToReview).toHaveBeenCalledWith('prg-1', { summary: true });
    });
  });

  it('shows clear feedback when no completed conversions exist yet', async () => {
    vi.mocked(conversionService.getProjectConversions).mockResolvedValue([]);
    const onProceedToReview = vi.fn();

    render(
      <ValidateBuildView
        projectId="proj-1"
        programs={mockPrograms}
        onProceedToReview={onProceedToReview}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('CSUTLDTC.cbl')).toBeInTheDocument();
    });

    const runButtons = screen.getAllByRole('button', { name: /Run AI Code Validator/i });
    fireEvent.click(runButtons[0]);

    expect(
      await screen.findByText(/Convert a program before validating it/i),
    ).toBeInTheDocument();
    expect(onProceedToReview).not.toHaveBeenCalled();
  });

  it('reports partial validation when one program succeeded and another failed', async () => {
    vi.mocked(conversionService.getProjectConversions).mockResolvedValue(
      mockPrograms.map((program) => ({
        id: `job-${program.id}`,
        screenId: program.id,
        status: 'COMPLETED',
        createdAt: '2026-12-03T10:00:00Z',
      })),
    );
    vi.mocked(validationService.listValidationRuns).mockImplementation(async (_, jobId) => [{
      id: `run-${jobId}`,
      organizationId: 'org-1',
      projectId: 'proj-1',
      conversionJobId: jobId,
      status: jobId === 'job-prg-1' ? ValidationRunStatus.COMPLETED : ValidationRunStatus.FAILED,
      ruleValidationEnabled: true,
      aiValidationEnabled: true,
      findingCount: 0,
      createdAt: '2026-12-03T11:00:00Z',
      updatedAt: '2026-12-03T11:00:05Z',
    }]);

    render(
      <ValidateBuildView
        projectId="proj-1"
        projectName="COBOL"
        programs={mockPrograms}
        onProceedToReview={vi.fn()}
      />,
    );

    expect(await screen.findByText('1/2 validated · 1 failed')).toBeInTheDocument();
    expect(screen.queryByText('Validation Completed · No findings')).not.toBeInTheDocument();
  });
});
