import { resolveBaseUrl } from './client';
import { PlatformApiError } from './errors';
import type { ErrorCode } from './types';

export interface SendCodePayload {
  email: string;
  purpose: 'REGISTER' | 'LOGIN';
}

export interface SendCodeResult {
  email: string;
  purpose: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  message: string;
}

export interface RegisterPayload {
  email: string;
  code: string;
  password: string;
  displayName?: string;
  organizationName?: string;
}

export interface LoginPasswordPayload {
  email: string;
  password: string;
}

export interface LoginCodePayload {
  email: string;
  code: string;
}

export interface OrgInvitationItem {
  id: string;
  organizationId: string;
  spaceId: string | null;
  email: string;
  orgRole: string;
  spaceRole: string | null;
  status: string;
  createdAt: string;
  acceptedAt: string | null;
}

export interface CreateOrgInvitationPayload {
  email: string;
  orgRole: 'ADMIN' | 'MEMBER';
  spaceId?: string | null;
  spaceRole?: 'ADMIN' | 'EDITOR' | 'CONTRIBUTOR' | 'VIEWER' | null;
}

async function authRequest<T>(path: string, init: RequestInit): Promise<T> {
  const baseUrl = resolveBaseUrl();
  const res = await globalThis.fetch(`${baseUrl}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errObj = (parsed?.error ?? null) as Record<string, unknown> | null;
    const code = (typeof errObj?.code === 'string' ? errObj.code : 'INTERNAL_ERROR') as ErrorCode;
    const message =
      typeof errObj?.message === 'string'
        ? errObj.message
        : `请求失败（HTTP ${res.status}）`;
    const requestId =
      typeof errObj?.requestId === 'string' ? errObj.requestId : 'auth-client';
    throw new PlatformApiError(res.status, {
      code,
      message,
      requestId,
      details: [],
    });
  }

  return (parsed ?? {}) as T;
}

export function sendEmailCode(payload: SendCodePayload): Promise<SendCodeResult> {
  return authRequest<SendCodeResult>('/api/v1/auth/send-code', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerWithEmail(payload: RegisterPayload): Promise<unknown> {
  return authRequest('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginWithPassword(payload: LoginPasswordPayload): Promise<unknown> {
  return authRequest('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginWithEmailCode(payload: LoginCodePayload): Promise<unknown> {
  return authRequest('/api/v1/auth/login-code', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutSession(): Promise<{ loggedOut: boolean }> {
  return authRequest<{ loggedOut: boolean }>('/api/v1/auth/logout', {
    method: 'POST',
  });
}

export function createOrgInvitation(
  organizationId: string,
  payload: CreateOrgInvitationPayload
): Promise<OrgInvitationItem> {
  return authRequest<OrgInvitationItem>(`/api/v1/organizations/${organizationId}/invitations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listOrgInvitations(organizationId: string): Promise<OrgInvitationItem[]> {
  return authRequest<OrgInvitationItem[]>(`/api/v1/organizations/${organizationId}/invitations`, {
    method: 'GET',
  });
}
