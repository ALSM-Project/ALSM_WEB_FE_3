import { describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/apiClient';
import { contractsApi } from './contracts.api';
vi.mock('@/services/api/apiClient', () => ({apiClient:{post:vi.fn().mockResolvedValue({})}}));
describe('Contract payment route', () => {
 it('uses the backend submit-payment action', async () => {
  await contractsApi.submitPayment('fixture /', {transactionRef:'SYNTHETIC'});
  expect(apiClient.post).toHaveBeenCalledWith('/enterprise-contracts/fixture%20%2F/submit-payment',{transactionRef:'SYNTHETIC'});
 });
});
