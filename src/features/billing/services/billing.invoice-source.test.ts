import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/apiClient';
import { mockInvoices } from '@/mocks/billing.mock';
import { billingService } from './billing.service';
vi.mock('@/services/api/apiClient', () => ({apiClient:{get:vi.fn()}}));
describe('Invoice data comes from the backend', () => {
 beforeEach(() => vi.clearAllMocks());
 it('keeps an empty invoice list empty', async () => {
  vi.mocked(apiClient.get).mockResolvedValue([]);
  await expect(billingService.getInvoices()).resolves.toEqual([]);
 });
 it('propagates list failures instead of returning invented invoices', async () => {
  const error=new Error('HTTP 503');vi.mocked(apiClient.get).mockRejectedValue(error);
  await expect(billingService.getInvoices()).rejects.toBe(error);
 });
 it('does not replace a failed invoice detail request with a matching sample', async () => {
  const error=new Error('HTTP 403');vi.mocked(apiClient.get).mockRejectedValue(error);
  await expect(billingService.getInvoiceById(mockInvoices[0].id)).rejects.toBe(error);
 });
 it('preserves an explicit zero VAT in list and detail', async () => {
  const data={id:'fixture',amount:100000,amountVnd:100000,totalAmountVnd:100000,subtotal:100000,subtotalVnd:100000,tax:0,taxAmountVnd:0,currency:'VND',status:'pending'};
  vi.mocked(apiClient.get).mockResolvedValue([data]);const [invoice]=await billingService.getInvoices();expect(invoice.tax).toBe(0);expect(invoice.subtotal).toBe(100000);
  vi.mocked(apiClient.get).mockResolvedValue(data);expect((await billingService.getInvoiceById('fixture')).tax).toBe(0);
 });
 it('does not infer a missing historical tax breakdown', async () => {
  vi.mocked(apiClient.get).mockResolvedValue([{id:'legacy',amount:110000,amountVnd:110000,currency:'VND',status:'pending'}]);
  const [invoice]=await billingService.getInvoices();expect(invoice.tax).toBeUndefined();expect(invoice.subtotal).toBeUndefined();expect(invoice.amount).toBe(110000);
 });
});
