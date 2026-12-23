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
    const serverMessage =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : '';
    if (serverMessage) {
      throw new ApiError(serverMessage, response.status);
    }
    if (response.status === 413) {
      throw new ApiError('Uploaded image is too large. Please choose a smaller photo.', 413);
    }
    if (response.status === 404) {
      throw new ApiError('API endpoint not found (404). Verify Vercel API routing and redeploy.', 404);
    }
    throw new ApiError(`Request failed with status ${response.status}.`, response.status);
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

const MAX_PHOTO_DIMENSION = 1200;
const PHOTO_PASSTHROUGH_BYTES = 600_000;
const PHOTO_TARGET_MAX_BYTES = 2_400_000;
const PHOTO_FALLBACK_MAX_BYTES = 2_800_000;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode selected image file.'));
    img.src = src;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Unable to optimize image file.'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Resizes and compresses large student photographs on the client so JSON base64
 * payloads stay comfortably under Vercel's 4.5 MB serverless body limit.
 */
export async function compressPhotoToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const width = img.naturalWidth;
    const height = img.naturalHeight;

    if (!width || !height) {
      throw new Error('Selected image appears to be invalid.');
    }

    if (
      file.size <= PHOTO_PASSTHROUGH_BYTES &&
      width <= MAX_PHOTO_DIMENSION &&
      height <= MAX_PHOTO_DIMENSION
    ) {
      return await fileToDataUrl(file);
    }

    const scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (file.size <= PHOTO_FALLBACK_MAX_BYTES) {
        return await fileToDataUrl(file);
      }
      throw new Error('Unable to optimize photo. Please choose a smaller image.');
    }

    // Paint white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let blob = await canvasToJpegBlob(canvas, 0.85);
    if (blob.size > PHOTO_TARGET_MAX_BYTES) {
      blob = await canvasToJpegBlob(canvas, 0.72);
    }
    return await blobToDataUrl(blob);
  } catch (error) {
    if (file.size <= PHOTO_FALLBACK_MAX_BYTES) {
      return await fileToDataUrl(file);
    }
    throw error instanceof Error
      ? error
      : new Error('Unable to process selected image. Please try another JPG or PNG photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
