// Typed API client (UPGRADE_PLAN.md Phase 1.4).
//
// Every request and response is typed from the backend's own OpenAPI schema
// (src/api/schema.d.ts, generated from src/api/openapi.json, which a backend
// test keeps in step with the Pydantic models). A field renamed on the server
// therefore fails `npm run typecheck` here instead of failing on a user's
// screen.
//
// It reproduces the behaviour of the legacy js/api.js request() exactly, so
// screens can move onto it one at a time:
//   * a bearer token on every call, from whatever session provider is passed in;
//   * a default 15s timeout, overridable per call, combined with any caller
//     AbortSignal (a superseded search aborts without being an "error");
//   * 401 -> onUnauthorized() (sign out), because the backend, not the cached
//     client session, is the authority on whether a token is still good;
//   * 429 split into the per-user AI quota (a {"detail": "..."} body) and the
//     generic rate limiter (slowapi's {"error": "..."} body);
//   * X-AI-Error / X-AI-Charged read off AI 503s.
// Errors are thrown as ApiError with a `kind`, never as translated text: what
// to tell the user is the UI's decision, in the user's language.
import createClient, { type Client } from "openapi-fetch";
import type { paths } from "./schema";

export const DEFAULT_TIMEOUT_MS = 15_000;
/** POST /scan and /scan/describe. Must stay above the backend's own worst
 *  case (gemini_service.py's deadline block); same value as js/api.js. */
export const SCAN_TIMEOUT_MS = 65_000;

export type ApiErrorKind =
  | "http" // the server answered with a non-2xx status
  | "timeout" // our own deadline expired
  | "aborted" // the caller cancelled (e.g. a newer search superseded this one)
  | "network" // the request never got an answer (offline, DNS, CORS, reset)
  | "unauthenticated"; // no session to send

/** Why an AI route answered 503 (routers/scan.py's AI_ERROR_HEADER). */
export type AiErrorCause = "capacity" | "timeout" | "unusable" | "failed";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | undefined;
  readonly detail: unknown;
  /** 429 from ai_usage_service's per-user daily quota, not the rate limiter. */
  readonly quotaExceeded: boolean;
  readonly aiError: AiErrorCause | null;
  /** The failed AI attempt still counted against the user's quota. */
  readonly aiCharged: boolean;

  constructor(
    kind: ApiErrorKind,
    message: string,
    init: { status?: number; detail?: unknown; quotaExceeded?: boolean; aiError?: AiErrorCause | null; aiCharged?: boolean } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = init.status;
    this.detail = init.detail;
    this.quotaExceeded = init.quotaExceeded ?? false;
    this.aiError = init.aiError ?? null;
    this.aiCharged = init.aiCharged ?? false;
  }

  /** "The request never reached the server" — the case the offline write
   *  queue replays. A real HTTP answer (e.g. a 409) must never be replayed. */
  get isConnectivity(): boolean {
    return this.kind === "network" || this.kind === "timeout";
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Current access token, or null when signed out. */
  getAccessToken: () => Promise<string | null>;
  /** Called once per 401 before the error is thrown (the app signs out). */
  onUnauthorized?: () => Promise<void> | void;
  fetch?: typeof globalThis.fetch;
}

const AI_ERROR_CAUSES: readonly AiErrorCause[] = ["capacity", "timeout", "unusable", "failed"];

function readAiError(response: Response): AiErrorCause | null {
  const value = response.headers.get("X-AI-Error");
  return AI_ERROR_CAUSES.includes(value as AiErrorCause) ? (value as AiErrorCause) : null;
}

/** Sends `request` with a deadline, keeping the caller's own signal working.
 *  Built from one AbortController rather than AbortSignal.any(), which is
 *  missing on iOS Safari before 17.4 — and vite.config.js targets ios16.4. */
async function fetchWithDeadline(
  doFetch: typeof globalThis.fetch,
  request: Request,
  timeoutMs: number,
): Promise<Response> {
  const callerSignal = request.signal;
  // Cancelled while the token was being read: never touch the network.
  if (callerSignal.aborted) throw new ApiError("aborted", "Request was cancelled");
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort(callerSignal.reason);
  callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await doFetch(new Request(request, { signal: controller.signal }));
  } catch (err) {
    if (timedOut) throw new ApiError("timeout", `No response within ${timeoutMs / 1000}s`);
    if (callerSignal.aborted) throw new ApiError("aborted", "Request was cancelled");
    throw new ApiError("network", err instanceof Error ? err.message : "Network request failed");
  } finally {
    clearTimeout(timer);
    callerSignal.removeEventListener("abort", onCallerAbort);
  }
}

export interface ApiClient {
  /** The raw typed client: `api.raw.GET("/targets")`. */
  raw: Client<paths>;
  /** Unwraps an openapi-fetch result: returns the data or throws ApiError. */
  unwrap<T>(result: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T>;
  /** A fetch with a non-default deadline, for the `fetch` option of one call. */
  withTimeout(timeoutMs: number): (request: Request) => Promise<Response>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const deadlineFetch = (timeoutMs: number) => (request: Request) => fetchWithDeadline(baseFetch, request, timeoutMs);

  const raw = createClient<paths>({ baseUrl: options.baseUrl, fetch: deadlineFetch(DEFAULT_TIMEOUT_MS) });
  raw.use({
    async onRequest({ request }) {
      const token = await options.getAccessToken();
      if (!token) throw new ApiError("unauthenticated", "Not signed in");
      request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
  });

  async function unwrap<T>(result: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
    const { data, error, response } = await result;
    if (response.ok) return (response.status === 204 ? null : data) as T;

    if (response.status === 401) {
      await options.onUnauthorized?.();
      throw new ApiError("http", "Session expired", { status: 401, detail: error });
    }
    const detail = (error as { detail?: unknown } | undefined)?.detail;
    if (response.status === 429) {
      const quotaExceeded = typeof detail === "string";
      throw new ApiError("http", quotaExceeded ? (detail as string) : "Too many requests", {
        status: 429,
        detail: error,
        quotaExceeded,
      });
    }
    throw new ApiError("http", typeof detail === "string" ? detail : `Request failed (${response.status})`, {
      status: response.status,
      detail: error,
      aiError: readAiError(response),
      aiCharged: response.headers.get("X-AI-Charged") === "1",
    });
  }

  return { raw, unwrap, withTimeout: deadlineFetch };
}
