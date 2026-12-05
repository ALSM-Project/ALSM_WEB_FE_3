import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './apiClient';

const mocks = vi.hoisted(() => ({
  epoch: 'epoch-1',
  access: 'old-access' as string | null,
  refreshToken: 'refresh-1' as string | null,
  adapter: vi.fn(),
  refresh: vi.fn(),
  clear: vi.fn(),
}));

vi.mock('axios', async (original) => {
  const actual = await original<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: object) => actual.default.create({ ...config, adapter: mocks.adapter }),
    },
  };
});

vi.mock('./tokenStore', () => ({
  tokenStore: {
    epoch: () => mocks.epoch,
    getAccessToken: () => mocks.access,
    getRefreshToken: () => mocks.refreshToken,
    requiresPasswordChange: () => false,
    isLogoutPending: () => false,
    refresh: mocks.refresh,
    clear: mocks.clear,
  },
}));

describe('ApiClient 401 recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.epoch = 'epoch-1';
    mocks.access = 'old-access';
    mocks.refreshToken = 'refresh-1';
    apiClient.setAuthFailureHandler(null);
  });

  it('invokes authFailureHandler when refresh clears the session at the same epoch', async () => {
    const failedIdentity = vi.fn();
    apiClient.setAuthFailureHandler(failedIdentity);

    mocks.adapter.mockImplementationOnce(async (config) => {
      throw {
        config,
        response: { status: 401, data: { message: 'Access token expired' } },
      };
    });
    mocks.refresh.mockImplementationOnce(async () => {
      mocks.refreshToken = null;
      mocks.access = null;
      throw { response: { status: 401, data: { message: 'Refresh revoked' } } };
    });

    await expect(apiClient.get('/projects')).rejects.toBeDefined();
    expect(failedIdentity).toHaveBeenCalledTimes(1);
  });

  it('clears session and invokes authFailureHandler when the post-refresh retry still returns 401', async () => {
    const failedIdentity = vi.fn();
    apiClient.setAuthFailureHandler(failedIdentity);

    mocks.adapter.mockImplementation(async (config) => {
      throw { config, response: { status: 401, data: { message: 'Session revoked' } } };
    });
    mocks.refresh.mockImplementationOnce(async () => {
      mocks.access = 'refreshed-access';
      return { accessToken: 'refreshed-access', refreshToken: 'refresh-2' };
    });

    await expect(apiClient.get('/projects')).rejects.toMatchObject({ status: 401 });
    expect(mocks.adapter).toHaveBeenCalledTimes(2);
    expect(mocks.clear).toHaveBeenCalledTimes(1);
    expect(failedIdentity).toHaveBeenCalledTimes(1);
  });

  it('replays once with a newer concurrently rotated access token before giving up', async () => {
    const failedIdentity = vi.fn();
    apiClient.setAuthFailureHandler(failedIdentity);

    let call = 0;
    mocks.adapter.mockImplementation(async (config) => {
      call += 1;
      if (call === 1) {
        throw { config, response: { status: 401, data: { message: 'Expired' } } };
      }
      if (call === 2) {
        // Simulate another tab rotating the access token while our retry was in-flight
        mocks.access = 'concurrent-tab-access';
        throw { config, response: { status: 401, data: { message: 'Version superseded' } } };
      }
      return {
        data: [{ id: 'proj-1' }],
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    });
    mocks.refresh.mockImplementationOnce(async () => {
      mocks.access = 'refreshed-access';
      return { accessToken: 'refreshed-access', refreshToken: 'refresh-2' };
    });

    const data = await apiClient.get<{ id: string }[]>('/projects');
    expect(data).toEqual([{ id: 'proj-1' }]);
    expect(mocks.adapter).toHaveBeenCalledTimes(3);
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(failedIdentity).not.toHaveBeenCalled();
  });
});
