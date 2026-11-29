import type { AuthTokens } from '@/services/api/tokenStore';

const origins = {
  user: ['https://user.alsmplatform.id.vn', 'https://user.54-253-74-65.sslip.io', 'http://localhost:5173'],
  staff: ['https://staff.alsmplatform.id.vn', 'https://staff.54-253-74-65.sslip.io', 'http://localhost:3002'],
} as const;

type Portal = keyof typeof origins;
const portals = Object.keys(origins) as Portal[];

function parseUrl(value: string | null | undefined): URL | null {
  if (!value || !/^https?:\/\//i.test(value) || /[\\\s]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function developmentOrigin(url: URL | null): string | null {
  if (import.meta.env.PROD || !url || url.pathname !== '/' || url.search || url.hash) return null;
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url.origin : null;
}

function configuredOrigin(portal: Portal): string | null {
  const value = portal === 'staff' ? import.meta.env.VITE_STAFF_PORTAL_URL : import.meta.env.VITE_USER_PORTAL_URL;
  const configured = parseUrl(value);
  if (!configured || configured.pathname !== '/' || configured.search || configured.hash) return null;
  const [official, legacy] = origins[portal];
  if (configured.origin === official || configured.origin === legacy) return configured.origin;
  const dev = developmentOrigin(configured);
  return dev && !portals.some((other) => other !== portal && origins[other][2] === dev) ? dev : null;
}

function portalOf(origin: string): Portal | undefined {
  const explicit = portals.find((portal) => {
    const [official, legacy, local] = origins[portal];
    return origin === official || origin === legacy || (!import.meta.env.PROD && origin === local);
  });
  if (explicit) return explicit;
  const configured = portals.filter((portal) => configuredOrigin(portal) === origin);
  return configured.length === 1 ? configured[0] : undefined;
}

export function preferredOrigin(portal: Portal): string {
  const configured = configuredOrigin(portal);
  return configured && portalOf(configured) === portal
    ? configured
    : origins[portal][import.meta.env.PROD ? 1 : 2];
}

export function approvedCallback(value: string | null | undefined) {
  const url = parseUrl(value);
  if (!url || url.pathname !== '/auth/callback' || url.hash) return null;
  const portal = portalOf(url.origin);
  if (!portal) return null;
  const keys = Array.from(url.searchParams.keys());
  if (keys.length && (portal !== 'staff' || keys.length !== 1 || keys[0] !== 'next'
      || !staffDestination(url.searchParams.get('next')))) return null;
  return { portal, url };
}

export function fragmentHandoff(url: URL, { accessToken, refreshToken }: AuthTokens): string {
  const target = new URL(url.href);
  target.hash = new URLSearchParams({ access_token: accessToken, refresh_token: refreshToken }).toString();
  return target.href;
}

/** Accept only a same-origin app path, never a URL or network-path reference. */
export function localDestination(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\/(?!\/)/.test(value) || /[\\\s]/.test(value)) return null;
  try {
    const base = 'https://portal.invalid';
    const url = new URL(value, base);
    const path = decodeURIComponent(url.pathname);
    if (url.origin !== base || path.startsWith('//') || /[\\\s\p{Cc}]/u.test(path)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function staffDestination(value: unknown): string | null {
  const next = localDestination(value);
  if (!next || /^\/(?:auth(?:[/?#]|$)|login(?:[/?#]|$))/i.test(decodeURIComponent(next.split(/[?#]/, 1)[0]))) return null;
  const url = new URL(next, 'https://portal.invalid');
  if (['access_token', 'refresh_token'].some((key) =>
    url.searchParams.has(key) || new URLSearchParams(url.hash.slice(1)).has(key))) return null;
  return next;
}

/** Remove the fragment and any old query credentials before session work. */
export function consumeHandoff(callbackPath: string) {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const hasPassword = params.get('has_password') !== 'false';
  window.history.replaceState(null, '', callbackPath);
  return { accessToken, refreshToken, hasPassword };
}
