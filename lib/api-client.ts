export function getApiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    return "";
  }
  const port = process.env.PORT || 5000;
  return `http://127.0.0.1:${port}`;
}

export interface ApiError extends Error {
  status?: number;
  details?: unknown;
}

export async function getAuthToken(): Promise<string | null> {
  if (typeof window !== "undefined") {
    const localToken =
      localStorage.getItem("flowmetrics_token") ||
      localStorage.getItem("flowmetrics_admin_token");
    if (localToken) return localToken;
  }

  return null;
}

export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  requireAuth = false
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (requireAuth) {
    const token = await getAuthToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const response = await fetch(url, {
    ...options,
    headers,
    cache: "no-store",
    credentials: "include",
  });

  if (!response.ok) {
    let errorData: { message?: string; error?: string; details?: unknown } = {};
    try {
      errorData = (await response.json()) as {
        message?: string;
        error?: string;
        details?: unknown;
      };
    } catch {
      errorData = { message: response.statusText };
    }

    const err: ApiError = new Error(
      errorData.message || errorData.error || `Request failed with status ${response.status}`
    );
    err.status = response.status;
    err.details = errorData.details;
    throw err;
  }

  return response.json();
}
