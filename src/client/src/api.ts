import type { ListingView } from './types';

export type Building = { id: string; name: string; dormitoryName: string };
export type Profile = {
  id: string;
  email: string;
  displayName: string;
  buildingId: string;
  buildingName: string;
  dormitoryName: string;
  contact: string | null;
  notificationsEnabled: boolean;
  role: 'resident' | 'moderator' | 'admin';
};
export type Session = { accessToken: string; user: Profile };

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(
  path: string, options: RequestInit = {}, token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);

  const response = await fetch('/api' + path, { ...options, headers });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const message = data?.message;
    throw new ApiError(response.status, Array.isArray(message)
      ? message.join('; ')
      : typeof message === 'string' ? message : 'Помилка ' + response.status);
  }

  return response.status === 204 ? undefined as T : await response.json();
}

export function getListings(search = '', token?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ search });
  return api<ListingView[]>('/listings?' + params.toString(), { signal }, token);
}
