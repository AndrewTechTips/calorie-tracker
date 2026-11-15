// The typed client must behave exactly like the legacy js/api.js request()
// it will replace, error by error.
import { describe, expect, expectTypeOf, test, vi } from "vitest";
import { ApiError, createApiClient } from "../../src/api/client";
import { bootEndpoints, type Targets } from "../../src/api/endpoints";

const BASE = "https://api.test";

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function setup(respond: (req: Request) => Promise<Response> | Response, token: string | null = "tok-123") {
  const seen: Request[] = [];
  const onUnauthorized = vi.fn();
  const api = createApiClient({
    baseUrl: BASE,
    getAccessToken: async () => token,
    onUnauthorized,
    fetch: (async (input: Request) => {
      seen.push(input);
      return respond(input);
    }) as typeof fetch,
  });
  return { api, seen, onUnauthorized, boot: bootEndpoints(api) };
}

async function caught(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return err as ApiError;
  }
  throw new Error("expected the call to throw");
}

describe("requests", () => {
  test("sends the bearer token and returns the parsed body", async () => {
    const { boot, seen } = setup(() => json(200, { daily_calories: 2100 }));
    const targets = await boot.getTargets();
    expect(targets.daily_calories).toBe(2100);
    expect(seen[0]?.url).toBe(`${BASE}/targets`);
    expect(seen[0]?.headers.get("Authorization")).toBe("Bearer tok-123");
  });

  test("query parameters are encoded", async () => {
    const { boot, seen } = setup(() => json(200, []));
    await boot.listLogs(3);
    expect(seen[0]?.url).toBe(`${BASE}/logs?days=3`);
  });

  test("no session: fails before any request is sent", async () => {
    const { boot, seen } = setup(() => json(200, {}), null);
    const err = await caught(boot.getTargets());
    expect(err.kind).toBe("unauthenticated");
    expect(seen).toHaveLength(0);
  });

  test("204 resolves to null", async () => {
    const { api } = setup(() => new Response(null, { status: 204 }));
    await expect(api.unwrap(api.raw.DELETE("/water/{entry_id}", { params: { path: { entry_id: "w1" } } }))).resolves.toBeNull();
  });
});

describe("errors", () => {
  test("401 signs the user out, then throws", async () => {
    const { boot, onUnauthorized } = setup(() => json(401, { detail: "Invalid or expired session" }));
    const err = await caught(boot.getTargets());
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect([err.kind, err.status]).toEqual(["http", 401]);
  });

  test("429 from the per-user AI quota carries its message and is flagged", async () => {
    const { boot } = setup(() => json(429, { detail: "You've used today's 8 scans" }));
    const err = await caught(boot.getTargets());
    expect(err.quotaExceeded).toBe(true);
    expect(err.message).toBe("You've used today's 8 scans");
  });

  test("429 from the rate limiter is not mistaken for the quota", async () => {
    const { boot } = setup(() => json(429, { error: "Rate limit exceeded: 120 per 1 minute" }));
    const err = await caught(boot.getTargets());
    expect(err.quotaExceeded).toBe(false);
  });

  test("an AI 503 exposes why it failed and whether it was charged", async () => {
    const { boot } = setup(() => json(503, { detail: "busy" }, { "X-AI-Error": "capacity", "X-AI-Charged": "1" }));
    const err = await caught(boot.getTargets());
    expect([err.status, err.aiError, err.aiCharged]).toEqual([503, "capacity", true]);
    expect(err.isConnectivity).toBe(false);
  });

  test("an unknown X-AI-Error value is ignored rather than trusted", async () => {
    const { boot } = setup(() => json(503, {}, { "X-AI-Error": "<script>" }));
    expect((await caught(boot.getTargets())).aiError).toBeNull();
  });

  test("a structured 422 detail does not become '[object Object]'", async () => {
    const { boot } = setup(() => json(422, { detail: [{ loc: ["body"], msg: "bad" }] }));
    const err = await caught(boot.getTargets());
    expect(err.message).toBe("Request failed (422)");
    expect(err.detail).toEqual({ detail: [{ loc: ["body"], msg: "bad" }] });
  });

  test("a transport failure is a connectivity error (the offline queue replays these)", async () => {
    const { boot } = setup(() => {
      throw new TypeError("Failed to fetch");
    });
    const err = await caught(boot.getTargets());
    expect([err.kind, err.isConnectivity]).toEqual(["network", true]);
  });
});

describe("deadlines and cancellation", () => {
  // Like a real fetch: never settles on its own, rejects once its signal
  // aborts (immediately if it already has).
  const hang = (req: Request) =>
    new Promise<Response>((_, reject) => {
      const fail = () => reject(new DOMException("aborted", "AbortError"));
      if (req.signal.aborted) fail();
      else req.signal.addEventListener("abort", fail);
    });

  test("a call that outlives its deadline fails as a timeout", async () => {
    const { api } = setup(hang);
    const err = await caught(api.unwrap(api.raw.GET("/targets", { fetch: api.withTimeout(20) })));
    expect([err.kind, err.isConnectivity]).toEqual(["timeout", true]);
  });

  test("a caller's own abort is reported as aborted, not as a failure", async () => {
    const { api } = setup(hang);
    const controller = new AbortController();
    const call = api.unwrap(api.raw.GET("/targets", { signal: controller.signal }));
    controller.abort();
    expect((await caught(call)).kind).toBe("aborted");
  });

  test("an abort while the request is already in flight is also reported as aborted", async () => {
    let inFlight!: () => void;
    const started = new Promise<void>((resolve) => (inFlight = resolve));
    const { api } = setup((req) => {
      inFlight();
      return hang(req);
    });
    const controller = new AbortController();
    const call = api.unwrap(api.raw.GET("/targets", { signal: controller.signal }));
    await started;
    controller.abort();
    expect((await caught(call)).kind).toBe("aborted");
  });
});

test("response types come from the backend's Pydantic models", () => {
  // A compile-time check: renaming or retyping one of these fields in
  // backend/models.py makes `npm run typecheck` fail once the schema is
  // regenerated (see backend/tests/test_openapi_snapshot.py).
  expectTypeOf<Targets["daily_calories"]>().toEqualTypeOf<number>();
  expectTypeOf<Targets>().toHaveProperty("daily_protein");
  expectTypeOf<Targets>().toHaveProperty("goal_type");
});
