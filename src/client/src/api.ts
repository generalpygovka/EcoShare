import type { Category, ListingFilters, ListingView, OwnedListing } from './types';

export type Building = {
  id: string;
  name: string;
  dormitory: string;
};

export type Profile = {
  id: string;
  email: string;
  displayName: string;
  buildingId: string;
  buildingName: string;
  dormitory: string;
  contact: string | null;
  notificationsEnabled: boolean;
  role: 'resident' | 'moderator' | 'admin';
  active: boolean;
};

export type Session = {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: Profile;
};

export type RegistrationResult = {
  email: string;
  activationRequired: boolean;
  expiresIn: number;
};

export type ActivationResult = {
  activated: boolean;
};

export type MessageResult = {
  message: string;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

async function request(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<Response> {
  const headers = new Headers(options.headers);

  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', 'Bearer ' + token);
  }

  const response = await fetch('/api' + path, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const message = data?.message;

    throw new ApiError(
      response.status,
      Array.isArray(message)
        ? message.join('; ')
        : typeof message === 'string'
          ? message
          : 'Помилка ' + response.status
    );
  }

  return response;
}

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await request(path, options, token);
  return response.status === 204 ? undefined as T : response.json();
}

export function getBuildings(signal?: AbortSignal) {
  return api<Building[]>('/auth/buildings', { signal });
}

export function getProfile(
  token: string,
  signal?: AbortSignal
) {
  return api<Profile>('/users/me', { signal }, token);
}

export function getListings(
  filters: ListingFilters,
  token: string,
  signal?: AbortSignal
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value?.trim()) params.set(key, value.trim());
  }
  return api<ListingView[]>(
    '/listings' + (params.size ? '?' + params.toString() : ''),
    { signal },
    token
  );
}

export function getListingCategories(token: string, signal?: AbortSignal) {
  return api<Category[]>('/listings/categories', { signal }, token);
}

export function getOwnListings(token: string, signal?: AbortSignal) {
  return api<OwnedListing[]>('/listings/mine', { signal }, token);
}

export function saveListing(token: string, body: FormData, id?: string) {
  const path = id ? '/listings/' + encodeURIComponent(id) : '/listings';
  return api<OwnedListing>(path, { method: id ? 'PATCH' : 'POST', body }, token);
}

export function changeListingStatus(token: string, id: string, action: 'close' | 'renew') {
  return api<OwnedListing>('/listings/' + encodeURIComponent(id) + '/' + action, { method: 'POST' }, token);
}

export async function getListingPhoto(photoUrl: string, token: string, signal?: AbortSignal) {
  if (!photoUrl.startsWith('/api/listings/')) throw new Error('Некоректна адреса фото');
  const response = await request(photoUrl.slice('/api'.length), { signal }, token);
  return response.blob();
}
