export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type HttpOptions = {
  method?: HttpMethod;
  body?: unknown;
  headers?: HeadersInit;
  baseUrl?: string;
  cache?: RequestCache;
  next?: NextFetchRequestConfig;
  signal?: AbortSignal;
};

export type HttpErrorPayload = {
  status: number;
  message: string;
  details?: unknown;
};

export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(payload: HttpErrorPayload) {
    super(payload.message);
    this.name = "HttpError";
    this.status = payload.status;
    this.details = payload.details;
  }
}

async function getAccessToken() {
  if (typeof window === "undefined") {
    const { getServerSession } = await import("@/shared/auth/getServerSession");
    const session = await getServerSession();
    return session?.accessToken;
  }

  const { getSession } = await import("next-auth/react");
  const session = await getSession();
  if (session?.error === "SessionExpired") {
    window.location.replace("/login");
    throw new HttpError({ status: 401, message: "Sessão expirada" });
  }
  if (session?.error === "RefreshAccessTokenError") {
    throw new HttpError({ status: 503, message: "Não foi possível renovar a sessão" });
  }
  return session?.accessToken;
}

export async function http<T>(path: string, options: HttpOptions = {}): Promise<T> {
  const baseUrl = options.baseUrl ?? process.env.NEXT_PUBLIC_API_URL ?? "";
  const url = `${baseUrl}${path}`;
  const hasBody = typeof options.body !== "undefined";
  const isFormData = hasBody && options.body instanceof FormData;
  const accessToken = await getAccessToken();
  const headers = new Headers(options.headers);

  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: hasBody ? (isFormData ? (options.body as FormData) : JSON.stringify(options.body)) : undefined,
    cache: options.cache,
    next: options.next,
    signal: options.signal,
  });

  if (!response.ok) {
    const responseBody = await response.text();
    let details: unknown = responseBody || undefined;
    try {
      details = responseBody ? JSON.parse(responseBody) : undefined;
    } catch {
      // Keep non-JSON error responses as text without reading the stream twice.
    }

    const message = typeof details === "object" && details !== null && "detail" in details
      && typeof details.detail === "string"
      ? details.detail
      : "Request failed";

    throw new HttpError({
      status: response.status,
      message,
      details,
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const httpClient = {
  get: <T>(path: string, options?: HttpOptions) => http<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: HttpOptions) =>
    http<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: HttpOptions) =>
    http<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: HttpOptions) =>
    http<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: HttpOptions) => http<T>(path, { ...options, method: "DELETE" }),
};
