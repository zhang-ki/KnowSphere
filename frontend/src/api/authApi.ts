import { resolveBaseUrl } from './client';
import { PlatformApiError } from './errors';
import type {
  AuthSessionResponse,
  CreateOrganizationInvitationRequest,
  ErrorCode,
  LoginWithEmailCodeRequest,
  LoginWithPasswordRequest,
  LogoutResponse,
  OrganizationInvitation,
  RegisterWithEmailRequest,
  SendEmailCodeRequest,
  SendEmailCodeResponse,
} from './types';

export type SendCodePayload = SendEmailCodeRequest;
export type SendCodeResult = SendEmailCodeResponse;
export type RegisterPayload = RegisterWithEmailRequest;
export type LoginPasswordPayload = LoginWithPasswordRequest;
export type LoginCodePayload = LoginWithEmailCodeRequest;
export type OrgInvitationItem = OrganizationInvitation;
export type CreateOrgInvitationPayload = CreateOrganizationInvitationRequest;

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

export function registerWithEmail(payload: RegisterPayload): Promise<AuthSessionResponse> {
  return authRequest<AuthSessionResponse>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginWithPassword(payload: LoginPasswordPayload): Promise<AuthSessionResponse> {
  return authRequest<AuthSessionResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginWithEmailCode(payload: LoginCodePayload): Promise<AuthSessionResponse> {
  return authRequest<AuthSessionResponse>('/api/v1/auth/login-code', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutSession(): Promise<LogoutResponse> {
  return authRequest<LogoutResponse>('/api/v1/auth/logout', {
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
