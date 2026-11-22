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

export function createFetchAdapter(config: ApiClientConfig): typeof globalThis.fetch {
  if (config.mode === 'mock') {
    if (!config.mockFetch) {
      throw new Error('Mock mode requires a mockFetch adapter.');
    }
    return config.mockFetch;
  }

  return async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const headers = new Headers(req.headers);
    const token = config.getLiveBearerToken ? config.getLiveBearerToken() : null;
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const attachedFormData = (req as unknown as { __ksMultipartFormData?: FormData })
      .__ksMultipartFormData;
    if (attachedFormData) {
      headers.delete('content-type');
      return globalThis.fetch(req.url, {
        method: req.method,
        headers,
        body: attachedFormData,
        credentials: 'include',
        signal: req.signal,
      });
    }
    const nextReq = new Request(req, {
      headers,
      credentials: 'include',
    });
    return globalThis.fetch(nextReq);
  };
}

export function createPlatformClient(config: ApiClientConfig): PlatformFetchClient {
  const baseUrl = resolveBaseUrl(config.baseUrl);
  const fetchAdapter = createFetchAdapter(config);

  return createClient<paths>({
    baseUrl,
    fetch: fetchAdapter,
  });
}
