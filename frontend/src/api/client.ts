import createClient from 'openapi-fetch';
import type { paths } from './generated/schema';

export type ApiMode = 'mock' | 'live';

export function resolveApiMode(rawValue: string | undefined = import.meta.env.VITE_API_MODE): ApiMode {
  return rawValue === 'live' ? 'live' : 'mock';
}

export interface ApiClientConfig {
  mode: ApiMode;
  baseUrl?: string;
  mockFetch?: typeof globalThis.fetch;
  getLiveBearerToken?: () => string | null;
}

export type PlatformFetchClient = ReturnType<typeof createClient<paths>>;

export function resolveBaseUrl(explicitBaseUrl?: string): string {
  const configured = explicitBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '';
  if (configured) {
    return configured;
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    window.location.origin !== 'null'
  ) {
    return window.location.origin;
  }
  return 'http://localhost';
}

export function createPlatformClient(config: ApiClientConfig): PlatformFetchClient {
  const baseUrl = resolveBaseUrl(config.baseUrl);

  if (config.mode === 'mock') {
    if (!config.mockFetch) {
      throw new Error('Mock mode requires a mockFetch adapter.');
    }
    return createClient<paths>({
      baseUrl,
      fetch: config.mockFetch,
    });
  }

  const liveFetch: typeof globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const headers = new Headers(req.headers);
    const token = config.getLiveBearerToken ? config.getLiveBearerToken() : null;
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const nextReq = new Request(req, {
      headers,
      credentials: 'include',
    });
    return globalThis.fetch(nextReq);
  };

  return createClient<paths>({
    baseUrl,
    fetch: liveFetch,
  });
}
