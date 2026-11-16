import axios, { type AxiosInstance } from "axios";

/**
 * The only way the browser talks to the CRM: same-origin calls to /api, which the Next.js proxy forwards to
 * FastAPI with the session cookie. Errors carry the backend's own words ({"error": "..."}).
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
  /** Another team saved first (stale revision). Refresh and keep the form. */
  get conflict() {
    return this.status === 409;
  }
}

let shared: AxiosInstance | null = null;

export function createApiClient(): AxiosInstance {
  if (shared) return shared;
  const client = axios.create({ timeout: 20000, headers: { Accept: "application/json" } });
  client.interceptors.response.use(undefined, (error) => {
    const status = axios.isAxiosError(error) ? (error.response?.status ?? 0) : 0;
    if (status === 401 && typeof location !== "undefined" && !location.pathname.startsWith("/login"))
      location.assign("/login?expired=1");
    return Promise.reject(new ApiError(apiError(error), status));
  });
  shared = client;
  return client;
}

export function apiError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data as { error?: unknown; detail?: unknown } | undefined;
    const reason = data?.error ?? data?.detail;
    if (typeof reason === "string" && reason) return reason;
    if (status === 401) return "Your session has ended. Please sign in again.";
    if (status === 403) return "This action belongs to another team.";
    if (status === 409) return "Another team updated this order. Refresh and review before retrying; your form is retained.";
    if (status === 413) return "That file is too large.";
    if (status === 503) return "The CRM backend is not running. Try again in a moment.";
    if (error.code === "ECONNABORTED") return "The CRM took too long to answer. Check your connection and try again.";
    if (!error.response) return "No connection. Check your network and try again.";
    return "Something went wrong. Please try again.";
  }
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

/**
 * Upload one file. No timeout (phones on site can be slow; files are up to 20 MB) and progress from 0 to 1.
 */
export async function uploadFile<T>(
  path: string,
  file: Blob,
  contentType: string,
  params: Record<string, string | number>,
  onProgress?: (fraction: number) => void,
): Promise<T> {
  const response = await createApiClient().put<T>(path, file, {
    params,
    timeout: 0,
    headers: { "Content-Type": contentType },
    onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
  });
  return response.data;
}
