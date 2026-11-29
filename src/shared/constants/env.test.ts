import { describe, it, expect, vi, afterEach } from 'vitest';

describe('STG-02 env configuration (Web 3)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uses configured staging portal URLs in env and getCentralAuthUrls', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api-staging.alsm.local');
    vi.stubEnv('VITE_USER_PORTAL_URL', 'https://staging.alsm.local');
    vi.stubEnv('VITE_STAFF_PORTAL_URL', 'https://staff-staging.alsm.local');
    vi.stubEnv('VITE_WEB3_PORTAL_URL', 'https://partner-staging.alsm.local');

    const { env } = await import('./env');
    const { getCentralAuthUrls } = await import('./routes');

    expect(env.apiBaseUrl).toBe('https://api-staging.alsm.local');
    expect(env.userPortalUrl).toBe('https://staging.alsm.local');
    expect(env.staffPortalUrl).toBe('https://staff-staging.alsm.local');
    expect(env.web3PortalUrl).toBe('https://partner-staging.alsm.local');

    const authUrls = getCentralAuthUrls();
    expect(authUrls.login).toContain('https://staging.alsm.local/login?returnTo=');
    expect(authUrls.register).toContain('https://staging.alsm.local/register?returnTo=');
  });
});
