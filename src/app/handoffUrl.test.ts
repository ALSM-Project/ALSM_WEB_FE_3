import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/features/auth/types/auth';
import { tokenStore } from '@/services/api/tokenStore';
import { approvedCallback, consumeHandoff } from './handoffUrl';
import { getTargetHandoffUrl, redirectUserToPortal } from './providers';

const staff = { role: 'INTERNAL_SUPPORT' } as User;
const partner = { hasWeb3Access: true } as User;
const customer = { role: 'CUSTOMER' } as User;
const staffCallback = 'https://staff.alsmplatform.id.vn/auth/callback';
function returnTo(value: string) {
  window.history.replaceState(null, '', `/login?${new URLSearchParams({ returnTo: value })}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('cross-portal handoff', () => {
  it.each([
    'https://external.example.invalid/auth/callback',
    'https://staff.alsmplatform.id.vn.example.invalid/auth/callback',
    'http://staff.alsmplatform.id.vn/auth/callback',
    'https://fixture@staff.alsmplatform.id.vn/auth/callback',
    'https://staff.alsmplatform.id.vn/account',
    'https://staff.alsmplatform.id.vn/auth/callback?next=https://external.example.invalid/',
  ])('rejects invalid returnTo %s', (url) => {
    expect(approvedCallback(url)).toBeNull();
    returnTo(url);
    expect(getTargetHandoffUrl(staff)).not.toBe(url);
  });

  it('preserves the approved staff callback only for staff', () => {
    const callback = `${staffCallback}?next=%2Fcrm%2Fleads%2Ffixture`;
    returnTo(callback);
    expect(getTargetHandoffUrl(staff)).toBe(callback);
    expect(getTargetHandoffUrl(customer)).not.toBe(callback);
    expect(getTargetHandoffUrl(partner)).not.toBe(callback);
  });

  it('rejects retired legacy domains but accepts an explicitly configured loopback port', () => {
    vi.stubEnv('VITE_STAFF_PORTAL_URL', 'http://127.0.0.1:4312');
    expect(approvedCallback('http://127.0.0.1:4312/auth/callback')?.portal).toBe('staff');
    expect(approvedCallback('http://127.0.0.1:4313/auth/callback')).toBeNull();
    expect(approvedCallback('https://staff.54-253-74-65.sslip.io/auth/callback')).toBeNull();
    expect(approvedCallback('https://user.54-253-74-65.sslip.io/auth/callback')).toBeNull();
  });

  it('scrubs query credentials without using them to establish a session', () => {
    window.history.replaceState(null, '', '/auth/callback?access_token=old-access&refresh_token=old-refresh');
    expect(consumeHandoff('/auth/callback')).toMatchObject({ accessToken: null, refreshToken: null });
    expect(window.location.search).toBe('');
  });

  it('uses the approved User Portal callback for a customer', () => {
    const callback = 'https://user.alsmplatform.id.vn/auth/callback';
    returnTo(callback);
    expect(getTargetHandoffUrl(customer)).toBe(callback);
  });

  it('sends FE3 handoff credentials in the fragment only', () => {
    const assign = vi.fn();
    vi.stubGlobal('window', { location: { assign } });
    const handoff = vi.spyOn(tokenStore, 'handoff').mockImplementation(async (send) => {
      send({ accessToken: 'fixture-access', refreshToken: 'fixture-refresh' });
    });
    redirectUserToPortal('https://external.example.invalid/auth/callback');
    expect(handoff).not.toHaveBeenCalled();
    redirectUserToPortal(staffCallback);
    const target = new URL(assign.mock.calls[0][0]);
    expect(target.search).toBe('');
    expect(new URLSearchParams(target.hash.slice(1)).get('refresh_token')).toBe('fixture-refresh');
  });
});
