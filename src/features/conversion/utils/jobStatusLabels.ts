import type { ConversionJob } from '../services/conversion.service';

export const JOB_STATUS_LABELS: Record<ConversionJob['status'], string> = {
  QUEUED: 'Queued',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  DEAD: 'Dead-lettered',
  CANCELLED: 'Cancelled',
};
