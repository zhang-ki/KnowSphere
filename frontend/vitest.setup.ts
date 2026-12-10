import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Give cold React.lazy route imports enough headroom under parallel Vitest worker load
configure({ asyncUtilTimeout: 5000 });

// Align Node undici Request with jsdom AbortSignal in Vitest on Node 24
const NativeRequest = globalThis.Request;

function isAbortSignalMismatch(err: unknown): boolean {
  return err instanceof TypeError && /AbortSignal/i.test(err.message);
}

const PatchedRequest = new Proxy(NativeRequest, {
  construct(target, args: [RequestInfo | URL, RequestInit?], newTarget) {
    const [input, init] = args;
    try {
      return Reflect.construct(target, args, newTarget);
    } catch (err) {
      const signalFromInput =
        typeof input === 'object' && input !== null && 'signal' in input
          ? (input as Request).signal
          : undefined;
      const effectiveSignal = init?.signal ?? signalFromInput;

      if (!isAbortSignalMismatch(err) || !effectiveSignal) {
        throw err;
      }

      const cleanInit: Record<string, unknown> = { ...(init ?? {}), signal: undefined };
      let cleanInput: RequestInfo | URL = input;

      if (input instanceof NativeRequest) {
        const cloned = input.clone();
        const inputOverrides: Record<string, unknown> = {
          method: cloned.method,
          headers: cloned.headers,
          body: cloned.body,
        };
        if (cloned.body !== null) {
          inputOverrides.duplex = 'half';
        }
        cleanInput = new NativeRequest(cloned.url, inputOverrides as RequestInit);
      }

      if (cleanInit.body !== undefined && cleanInit.body !== null) {
        cleanInit.duplex = 'half';
      }

      const req = Reflect.construct(target, [cleanInput, cleanInit], newTarget) as Request;
      Object.defineProperty(req, 'signal', {
        value: effectiveSignal,
        configurable: true,
      });
      if (typeof input === 'object' && input !== null && '__ksMultipartUploadMeta' in input) {
        Object.defineProperty(req, '__ksMultipartUploadMeta', {
          value: (input as unknown as { __ksMultipartUploadMeta?: unknown }).__ksMultipartUploadMeta,
          enumerable: false,
          configurable: true,
        });
      }
      if (typeof input === 'object' && input !== null && '__ksMultipartFormData' in input) {
        Object.defineProperty(req, '__ksMultipartFormData', {
          value: (input as unknown as { __ksMultipartFormData?: unknown }).__ksMultipartFormData,
          enumerable: false,
          configurable: true,
        });
      }
      return req;
    }
  },
});

globalThis.Request = PatchedRequest;

afterEach(() => {
  cleanup();
});
