import type { ErrorCode, ErrorDetail, ErrorPayload, ErrorResponse } from './types';

export class PlatformApiError extends Error {
  readonly status: number;
  readonly payload: ErrorPayload;

  constructor(status: number, payload: ErrorPayload) {
    super(payload.message);
    this.name = 'PlatformApiError';
    this.status = status;
    this.payload = payload;
  }

  get code(): ErrorCode {
    return this.payload.code;
  }

  get requestId(): string {
    return this.payload.requestId;
  }

  get details(): ErrorDetail[] {
    return this.payload.details;
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  return false;
}

export function isErrorResponseShape(value: unknown): value is ErrorResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const err = candidate.error;
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const errObj = err as Record<string, unknown>;
  return (
    typeof errObj.code === 'string' &&
    typeof errObj.message === 'string' &&
    typeof errObj.requestId === 'string' &&
    Array.isArray(errObj.details)
  );
}

export function toPlatformApiError(error: unknown, fallbackStatus = 500): PlatformApiError {
  if (error instanceof PlatformApiError) {
    return error;
  }
  if (isErrorResponseShape(error)) {
    return new PlatformApiError(fallbackStatus, error.error);
  }
  const message = error instanceof Error ? error.message : '请求平台 API 时发生未知错误';
  return new PlatformApiError(fallbackStatus, {
    code: fallbackStatus === 503 ? 'DEPENDENCY_UNAVAILABLE' : 'INTERNAL_ERROR',
    message,
    requestId: 'client-fallback',
    details: [],
  });
}

export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}
