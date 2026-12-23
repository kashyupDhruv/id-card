/**
 * Thin API client for the Express + Neon PostgreSQL backend.
 * Admin session token is stored strictly in JS memory (never localStorage/sessionStorage).
 */

let inMemoryAdminToken = '';

export function setAdminSessionToken(token: string): void {
  inMemoryAdminToken = token;
}

export function getAdminSessionToken(): string {
  return inMemoryAdminToken;
}

export function clearAdminSessionToken(): void {
  inMemoryAdminToken = '';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { requireAuth?: boolean } = {},
): Promise<T> {
  const { requireAuth = false, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (rest.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (inMemoryAdminToken && (requireAuth || !headers.has('Authorization'))) {
    headers.set('Authorization', `Bearer ${inMemoryAdminToken}`);
  }

  const response = await fetch(path, {
    ...rest,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${response.status}.`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to encode image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to encode image data.'));
    reader.readAsDataURL(blob);
  });
}

export function parseFriendlyError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred. Please try again.';
}
