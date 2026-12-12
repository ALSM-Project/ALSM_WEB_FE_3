import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ValidateBuildView } from './ValidateBuildView';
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
  });

  it('runs AI validation directly inside Stage 4 without redirecting to Review Results', async () => {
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
    fireEvent.click(runButtons[0]);

    await waitFor(() => {
      expect(validationService.triggerAiValidation).toHaveBeenCalledWith('proj-1', 'job-1');
      expect(validationService.triggerAiValidation).toHaveBeenCalledWith('proj-1', 'job-2');
      expect(screen.getByText('Validation Issues Found · 2')).toBeInTheDocument();
    });

    // Crucial: staying on Stage 4 without auto-navigating to Review Results
    expect(screen.getByText('Build Not Executed')).toBeInTheDocument();
    expect(screen.queryByText(/BUILD SUCCESS|EXIT CODE 0/i)).not.toBeInTheDocument();
    expect(onProceedToReview).not.toHaveBeenCalled();

    // User can still proceed to Review Results explicitly
    fireEvent.click(screen.getByRole('button', { name: /Proceed to Review Results/i }));
    expect(onProceedToReview).toHaveBeenCalledWith('prg-1');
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
      await screen.findByText(/No completed conversions found yet/i),
    ).toBeInTheDocument();
    expect(onProceedToReview).not.toHaveBeenCalled();
  });
});
