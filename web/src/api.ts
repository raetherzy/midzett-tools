import type {
  AccountConfig,
  AccountView,
  LogEntry,
  Snapshot,
  User,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

let onUnauthorized: (() => void) | null = null;
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl}/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
    credentials: 'include',
  });

  if (response.status === 401) {
    onUnauthorized?.();
    throw new ApiError('Session expired — please sign in again', 401);
  }

  const text = await response.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new ApiError(String(data.error ?? `Request failed (${response.status})`), response.status);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  health: () => request<{ ok: boolean; version: string; uptime: number; users: number; registrationOpen: boolean }>('/health'),

  me: () => request<{ user: User }>('/auth/me'),
  login: (username: string, password: string) => post<{ user: User }>('/auth/login', { username, password }),
  register: (username: string, password: string) =>
    post<{ user: User; firstUser: boolean }>('/auth/register', { username, password }),
  logout: () => post<{ ok: boolean }>('/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<{ ok: boolean }>('/auth/password', { currentPassword, newPassword }),

  listAccounts: () => request<{ accounts: AccountView[] }>('/accounts'),
  createAccount: (payload: {
    name: string;
    token: string;
    channelId: string;
    guildId?: string;
    skipVerify?: boolean;
    start?: boolean;
  }) => post<{ account: AccountView }>('/accounts', payload),
  updateAccount: (
    id: string,
    payload: { name?: string; channelId?: string; guildId?: string; token?: string },
  ) => request<{ account: AccountView }>(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAccount: (id: string) => request<{ ok: boolean }>(`/accounts/${id}`, { method: 'DELETE' }),
  verifyAccount: (id: string, token?: string) =>
    post<{ ok: boolean; user: { id: string; username: string; globalName: string | null } }>(
      `/accounts/${id}/verify`,
      token ? { token } : undefined,
    ),

  getConfig: (id: string) => request<{ config: AccountConfig }>(`/accounts/${id}/config`),
  saveConfig: (id: string, config: AccountConfig) =>
    request<{ config: AccountConfig }>(`/accounts/${id}/config`, {
      method: 'PUT',
      body: JSON.stringify({ config }),
    }),

  getStats: (id: string, range = '24h') =>
    request<{ series: Snapshot[]; range: string }>(`/accounts/${id}/stats?range=${range}`),
  getLogs: (id: string, limit = 250, level = 'all') =>
    request<{ logs: LogEntry[] }>(`/accounts/${id}/logs?limit=${limit}&level=${level}`),

  control: (id: string, action: 'start' | 'stop' | 'restart' | 'pause' | 'resume' | 'reset-gambling') =>
    post<{ ok: boolean; account: AccountView }>(`/accounts/${id}/control`, { action }),
  command: (id: string, content: string) => post<{ ok: boolean }>(`/accounts/${id}/command`, { content }),
  solveCaptcha: (id: string, answer?: string) => post<{ ok: boolean }>(`/accounts/${id}/captcha`, { answer }),
};
