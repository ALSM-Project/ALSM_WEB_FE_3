import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/apiClient';
import { billingService } from './billing.service';
vi.mock('@/services/api/apiClient', () => ({ apiClient: { get:vi.fn() } }));
describe('Authenticated invoice PDF download', () => {
  beforeEach(() => vi.clearAllMocks());
  it('propagates an HTTP failure instead of inventing a successful receipt', async () => {
    const error=new Error('PDF service unavailable'); vi.mocked(apiClient.get).mockRejectedValue(error);
    await expect(billingService.downloadReceiptPdf('fixture')).rejects.toBe(error);
  });
  it('rejects a non-PDF response', async () => {
    vi.mocked(apiClient.get).mockResolvedValue(new Blob(['unavailable'],{type:'text/html'}));
    await expect(billingService.downloadReceiptPdf('fixture')).rejects.toThrow();
  });
  it('preserves a valid PDF blob and uses the authenticated invoice route', async () => {
    const blob=new Blob(['%PDF-1.4'],{type:'application/pdf'}); vi.mocked(apiClient.get).mockResolvedValue(blob);
    await expect(billingService.downloadReceiptPdf('fixture /')).resolves.toBe(blob);
    expect(apiClient.get).toHaveBeenCalledWith('/billing/invoices/fixture%20%2F/receipt.pdf',{responseType:'blob'});
  });
});
