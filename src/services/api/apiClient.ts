import axios from 'axios';
import type { AxiosError, AxiosInstance, AxiosProgressEvent, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { apiV1BaseUrl, env } from '@/shared/constants/env';
import { ApiError } from './apiError';
import { tokenStore, type AuthTokens } from './tokenStore';

// Shared API client (FE guideline 04 §2-5). Single place that owns:
// - base URL + /api/v1 prefix (from env, not duplicated in services);
// - Authorization header from the in-memory access token;
// - 401 → single-flight refresh → retry (avoids refresh storm);
// - error normalization to ApiError.
//
// Components must never call fetch/axios directly.

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  /** Send Authorization header. Defaults to true; set false for login/register/refresh. */
  auth?: boolean;
  headers?: Record<string, string>;
  onUploadProgress?: (progressEvent: AxiosProgressEvent) => void;
  /** Set 'blob' when the response body is binary (e.g. a downloaded zip), not JSON. */
  responseType?: 'json' | 'blob';
  timeout?: number;
  signal?: AbortSignal;
}

export const UPLOAD_TIMEOUT_MS = Number(import.meta.env.VITE_UPLOAD_TIMEOUT_MS ?? 180000);

const REFRESH_ENDPOINT = '/auth/refresh';

// Axios copies custom config fields through the pipeline, so we stash the
// skip-auth flag here and read it back in the interceptors. Named `_skipAuth`
// (not `auth`) because axios reserves `auth` for HTTP Basic credentials.
interface AuthedRequestConfig extends InternalAxiosRequestConfig {
  _skipAuth?: boolean;
  _retry?: boolean;
  _postRefreshRetry?: boolean;
  _authEpoch?: string;
  _accessToken?: string | null;
}

export class ApiClient {
  private readonly axios: AxiosInstance;
  private readonly baseUrl: string;
  private authFailureHandler: (() => void) | null = null;
  private readonly inFlightGets = new Map<string, Promise<unknown>>();

  constructor() {
    this.baseUrl = apiV1BaseUrl(env.apiBaseUrl);
    this.axios = axios.create({
      baseURL: this.baseUrl,
      timeout: Number(import.meta.env.VITE_API_TIMEOUT_MS ?? 30000),
    });

    // Attach the Authorization header from the in-memory access token.
    this.axios.interceptors.request.use((config) => {
      const cfg = config as AuthedRequestConfig;
      if (!cfg._skipAuth) {
        cfg._authEpoch = tokenStore.epoch();
        cfg._accessToken = tokenStore.getAccessToken();
        const token = tokenStore.getAccessToken();
        if (token) {
          cfg.headers.Authorization = `Bearer ${token}`;
        }
      }
      return cfg;
    });

    // 401 → single-flight refresh → retry once.
    this.axios.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const cfg = error.config as AuthedRequestConfig | undefined;
        const isRefreshEndpoint = cfg?.url === REFRESH_ENDPOINT;
        const isPasswordRemediationEndpoint = ['/auth/change-password', '/auth/set-password'].includes(cfg?.url || '');
        const canRetry =
          error.response?.status === 401 && !cfg?._skipAuth && !cfg?._retry && !isRefreshEndpoint && !tokenStore.requiresPasswordChange() &&
          !isPasswordRemediationEndpoint;

        if (canRetry && cfg) {
          if (cfg._authEpoch !== tokenStore.epoch()) return Promise.reject(this.toApiError(error));
          cfg._retry = true;
          let newToken: string | null;
          try {
            const current = tokenStore.getAccessToken();
            newToken = current && current !== cfg._accessToken ? current : (await this.refreshSession())?.accessToken || null;
          } catch (refreshError) {
            if (!tokenStore.getRefreshToken() && !tokenStore.isLogoutPending() && cfg._authEpoch === tokenStore.epoch()) this.authFailureHandler?.();
            return Promise.reject(axios.isAxiosError(refreshError) ? this.toApiError(refreshError) : refreshError);
          }
          if (cfg._authEpoch !== tokenStore.epoch()) return Promise.reject(this.toApiError(error));
          if (newToken && !tokenStore.requiresPasswordChange()) {
            cfg._accessToken = newToken;
            cfg.headers.Authorization = `Bearer ${newToken}`;
            return this.axios(cfg);
          }
          if (!tokenStore.isLogoutPending() && !tokenStore.requiresPasswordChange()) this.authFailureHandler?.();
        } else if (
          error.response?.status === 401 &&
          cfg?._retry &&
          !cfg?._skipAuth &&
          !isRefreshEndpoint &&
          !tokenStore.requiresPasswordChange() &&
          !isPasswordRemediationEndpoint &&
          cfg._authEpoch === tokenStore.epoch()
        ) {
          const latest = tokenStore.getAccessToken();
          if (!cfg._postRefreshRetry && latest && latest !== cfg._accessToken) {
            cfg._postRefreshRetry = true;
            cfg._accessToken = latest;
            cfg.headers.Authorization = `Bearer ${latest}`;
            return this.axios(cfg);
          }
          if (!tokenStore.isLogoutPending()) {
            if (typeof (tokenStore as { clear?: () => void }).clear === 'function') {
              tokenStore.clear();
            }
            this.authFailureHandler?.();
          }
        }

        return Promise.reject(this.toApiError(error));
      },
    );
  }

  /** Called by the auth provider so a failed refresh clears the session state. */
  setAuthFailureHandler(handler: (() => void) | null): void {
    this.authFailureHandler = handler;
  }

  async get<T>(endpoint: string, options: Omit<RequestOptions, 'method'> = {}): Promise<T> {
    if (options.signal || options.responseType === 'blob') {
      return this.request<T>(endpoint, { ...options, method: 'GET' });
    }
    const authEpoch = options.auth === false ? 'noauth' : tokenStore.epoch();
    const headerKey = options.headers ? JSON.stringify(options.headers) : '';
    const dedupKey = `${authEpoch}|${endpoint}|${headerKey}`;
    const existing = this.inFlightGets.get(dedupKey);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = this.request<T>(endpoint, { ...options, method: 'GET' }).finally(() => {
      this.inFlightGets.delete(dedupKey);
    });
    this.inFlightGets.set(dedupKey, promise);
    return promise;
  }

  async post<T>(endpoint: string, body?: unknown, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'POST', body });
  }

  /** POSTs a multipart/form-data body (e.g. file uploads). Axios sets the boundary automatically. */
  async postForm<T>(
    endpoint: string,
    form: FormData,
    options: Omit<RequestOptions, 'method' | 'body'> = {},
  ): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      timeout: options.timeout ?? UPLOAD_TIMEOUT_MS,
      method: 'POST',
      body: form,
    });
  }

  async put<T>(endpoint: string, body?: unknown, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'PUT', body });
  }

  async patch<T>(endpoint: string, body?: unknown, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'PATCH', body });
  }

  async delete<T>(endpoint: string, options: Omit<RequestOptions, 'method'> = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const config: AxiosRequestConfig & { _skipAuth?: boolean } = {
      method: options.method ?? 'GET',
      url: endpoint,
      data: options.body,
      headers: options.headers,
      onUploadProgress: options.onUploadProgress,
      responseType: options.responseType,
      ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      _skipAuth: options.auth === false,
    };

    const response = await this.axios.request<T>(config);
    return response.data;
  }

  /** Shared by restoration and interceptors, including StrictMode remounts. */
  public refreshSession(): Promise<AuthTokens | null> {
    return tokenStore.refresh(async (refreshToken) => {
      const response = await axios.post<AuthTokens>(`${this.baseUrl}${REFRESH_ENDPOINT}`, { refreshToken }, { timeout: 30000 });
      return response.data;
    });
  }

  private toApiError(error: AxiosError): ApiError {
    const payload = error.response?.data as
      | { message?: string; code?: string; details?: unknown; requestId?: string }
      | undefined;

    const status = error.response?.status ?? 500;
    return new ApiError(
      payload?.message || error.message || 'Request failed',
      status,
      payload?.details,
      payload?.code,
      payload?.requestId,
    );
  }
}

export const apiClient = new ApiClient();
