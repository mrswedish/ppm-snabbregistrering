// Klientfunktioner för inloggning och admin-API mot den lokala webbservern.
import type { Catalog, Option, Question } from './catalog';
import type { ModuleId } from './types';

export interface Hospital {
  id: string;
  name: string;
}

export interface WardConfig {
  id: string;
  hospitalId: string;
  name: string;
  modules: ModuleId[];
}

export interface AuthWard extends WardConfig {
  hospitalName: string;
}

export interface AuthUser {
  id: string;
  username: string;
  role: 'admin' | 'ward';
  wardId: string | null;
  ward: AuthWard | null;
  created: string;
}

export interface Organization {
  hospitals: Hospital[];
  wards: WardConfig[];
}

export interface AuthSession {
  authenticated: boolean;
  user: AuthUser | null;
  organization: Organization | null;
}

export interface AdminOverview extends Organization {
  users: AuthUser[];
}

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Fel (${res.status}).`);
  }
  return data as T;
}

/**
 * Kontrollerar om en lokal webbserver med inloggning körs.
 * Returnerar null om appen körs via file:// eller utan backend.
 */
export async function probeAuthSession(): Promise<AuthSession | null> {
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') return null;
  try {
    const res = await fetch('./api/auth/me', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.authenticated !== 'boolean') return null;
    return data as AuthSession;
  } catch {
    return null;
  }
}

export function loginRequest(username: string, password: string): Promise<AuthSession> {
  return apiJson<AuthSession>('./api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function logoutRequest(): Promise<void> {
  await apiJson('./api/auth/logout', { method: 'POST', body: '{}' });
}

export function fetchAdminOverview(): Promise<AdminOverview> {
  return apiJson<AdminOverview>('./api/admin/overview');
}

export function createHospitalRequest(name: string): Promise<{ hospital: Hospital }> {
  return apiJson('./api/admin/hospitals', { method: 'POST', body: JSON.stringify({ name }) });
}

export function deleteHospitalRequest(id: string): Promise<{ ok: boolean }> {
  return apiJson(`./api/admin/hospitals/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function createWardRequest(payload: {
  hospitalId: string; name: string; modules: ModuleId[];
}): Promise<{ ward: WardConfig }> {
  return apiJson('./api/admin/wards', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateWardRequest(id: string, payload: {
  hospitalId?: string; name?: string; modules?: ModuleId[];
}): Promise<{ ward: WardConfig }> {
  return apiJson(`./api/admin/wards/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteWardRequest(id: string): Promise<{ ok: boolean }> {
  return apiJson(`./api/admin/wards/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function createUserRequest(payload: {
  username: string; password: string; role: 'admin' | 'ward'; wardId: string | null;
}): Promise<{ user: AuthUser }> {
  return apiJson('./api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateUserPasswordRequest(id: string, password: string): Promise<{ ok: boolean }> {
  return apiJson(`./api/admin/users/${encodeURIComponent(id)}/password`, {
    method: 'PATCH',
    body: JSON.stringify({ password }),
  });
}

export function deleteUserRequest(id: string): Promise<{ ok: boolean }> {
  return apiJson(`./api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchCatalogRequest(): Promise<{ catalog: Catalog }> {
  return apiJson<{ catalog: Catalog }>('./api/catalog');
}

export function createModuleRequest(label: string): Promise<{ module: { id: string; label: string }; catalog: Catalog }> {
  return apiJson('./api/admin/catalog/modules', { method: 'POST', body: JSON.stringify({ label }) });
}

export function updateModuleRequest(
  id: string,
  payload: { label?: string; archived?: boolean },
): Promise<{ module: { id: string; label: string; archived?: boolean }; catalog: Catalog }> {
  return apiJson(`./api/admin/catalog/modules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface QuestionDraftPayload {
  module: ModuleId;
  tag: Question['tag'];
  type: Question['type'];
  label: string;
  options: Option[];
  showIf?: { id: string; equals: string } | null;
  allowNone?: boolean;
  archived?: boolean;
}

export function createQuestionRequest(payload: QuestionDraftPayload): Promise<{ question: Question; catalog: Catalog }> {
  return apiJson('./api/admin/catalog/questions', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateQuestionRequest(
  id: string,
  payload: Partial<QuestionDraftPayload>,
): Promise<{ question: Question; catalog: Catalog }> {
  return apiJson(`./api/admin/catalog/questions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function reorderModuleQuestionsRequest(
  moduleId: string,
  questionIds: string[],
): Promise<{ catalog: Catalog }> {
  return apiJson(`./api/admin/catalog/modules/${encodeURIComponent(moduleId)}/reorder`, {
    method: 'POST',
    body: JSON.stringify({ questionIds }),
  });
}

export function deleteQuestionRequest(id: string): Promise<{ archived: boolean; catalog: Catalog }> {
  return apiJson(`./api/admin/catalog/questions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
