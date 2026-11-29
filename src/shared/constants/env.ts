export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
  userPortalUrl: import.meta.env.VITE_USER_PORTAL_URL || 'http://localhost:5173',
  staffPortalUrl: import.meta.env.VITE_STAFF_PORTAL_URL || 'http://localhost:3002',
  web3PortalUrl: import.meta.env.VITE_WEB3_PORTAL_URL || 'http://localhost:3003',
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || '',
  isDev: import.meta.env.DEV,
};

export function apiV1BaseUrl(value: string): string {
  const normalized = value.replace(/\/+$/, '');
  return normalized.endsWith('/api/v1') ? normalized : `${normalized}/api/v1`;
}
