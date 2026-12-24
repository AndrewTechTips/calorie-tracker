// What a request turns into, and what its failures say. The session, the
// network and the clock are stand-ins.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({ token: "tok" as string | undefined, remembered: false, renewing: null as Promise<void> | null, signOut: vi.fn(async () => {}) }));
vi.mock("../../src/auth/supabaseClient", () => ({
  auth: {
    getSession: async () => {
      await h.renewing;
      return { data: { session: h.token ? { access_token: h.token } : null } };
    },
    signOut: h.signOut,
  },
}));
vi.mock("../../src/auth/remembered", () => ({ rememberedSession: () => (h.remembered ? {} : null) }));
vi.mock("../../src/i18n/runtime", () => ({ getLanguage: () => "ro", translate: (key: string) => key }));
vi.mock("../../src/i18n", () => ({ t: (key: string) => key }));

import { api, isConnectivityError, type RequestError, warmBackend } from "../../src/api/api";

const net = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const fails = async (p: Promise<unknown>): Promise<RequestError> => {
  try {
    await p;
  } catch (err) {
    return err as RequestError;
  }
  throw new Error("it did not fail");
};

beforeEach(() => {
  h.token = "tok";
  h.remembered = false;
  h.renewing = null;
  h.signOut.mockClear();
  net.mockReset();
  vi.stubGlobal("fetch", net);
  vi.stubGlobal("navigator", { onLine: true, userAgent: "ua" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a request carries the session and its body, and gives back the answer", async () => {
  net.mockResolvedValue(json(201, { id: "w1" }));
  expect(await api.addWater(250)).toEqual({ id: "w1" });
  const [url, init] = net.mock.calls[0] as [string, RequestInit];
  expect(url).toMatch(/\/water$/);
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({ Authorization: "Bearer tok", "Content-Type": "application/json" });
  expect(JSON.parse(init.body as string)).toEqual({ amount_ml: 250 });
});

test("a photo goes as a form, with no content type of our own", async () => {
  net.mockResolvedValue(json(200, {}));
  await api.scanFood(new Blob(["x"]), null, null);
  const init = net.mock.calls[0]?.[1] as RequestInit;
  expect(init.headers).toEqual({ Authorization: "Bearer tok" });
  const form = init.body as FormData;
  expect([form.get("context_text"), form.get("attached_items"), form.get("language")]).toEqual(["", "[]", "ro"]);
});

test("nothing to say is null", async () => {
  net.mockResolvedValue(new Response(null, { status: 204 }));
  expect(await api.deleteLog("a")).toBeNull();
});

test("with no session nothing is sent", async () => {
  h.token = undefined;
  const err = await fails(api.getTargets());
  expect(err.message).toBe("api.notSignedIn");
  expect(net).not.toHaveBeenCalled();
  expect(isConnectivityError(err)).toBe(true);
});

test("no connection, as opposed to a refusal", async () => {
  net.mockRejectedValue(new TypeError("Failed to fetch"));
  const offline = await fails(api.getTargets());
  expect([offline.message, isConnectivityError(offline)]).toEqual(["api.unreachable", true]);
  net.mockResolvedValue(json(409, { detail: "The day has ended" }));
  const refused = await fails(api.getTargets());
  expect([refused.message, refused.status, isConnectivityError(refused)]).toEqual(["The day has ended", 409, false]);
});

test("an answer cut short is not an answer", async () => {
  // It used to come back as null, which every caller took for a success.
  net.mockResolvedValue(json(200, '{"id": "lo'));
  const err = await fails(api.createLog({}));
  expect([err.message, isConnectivityError(err)]).toEqual(["api.unreachable", true]);
});

/** A server whose answer never finishes: at once, or after its headers. */
const stalls = (afterHeaders: boolean) =>
  net.mockImplementation((_url, init) => {
    const abort = new Promise<never>((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))));
    return afterHeaders ? Promise.resolve({ ok: true, status: 200, headers: new Headers(), text: () => abort } as unknown as Response) : abort;
  });

test.each([false, true])("one that takes too long is given up on (headers in: %s)", async (afterHeaders) => {
  vi.useFakeTimers();
  stalls(afterHeaders);
  const failed = fails(api.getTargets());
  await vi.advanceTimersByTimeAsync(15_000);
  const err = await failed;
  expect([err.message, isConnectivityError(err)]).toEqual(["api.timeout", true]);
});

test("a scan is given longer than the backend may take", async () => {
  vi.useFakeTimers();
  stalls(false);
  let done = false;
  const failed = fails(api.scanDescription("ciorba")).finally(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(64_000);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect((await failed).message).toBe("api.timeout");
});

test("one the caller cancels says so, and is no failure", async () => {
  stalls(false);
  const stop = new AbortController();
  const failed = fails(api.searchProducts({ q: "ou" }, { signal: stop.signal }));
  await vi.waitFor(() => expect(net).toHaveBeenCalled());
  stop.abort();
  expect((await failed).name).toBe("AbortError");
});

test("a refused session signs out here, and only here", async () => {
  net.mockResolvedValue(json(401, { detail: "x" }));
  const err = await fails(api.getTargets());
  expect(err.message).toBe("api.sessionExpired");
  expect(h.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  // What was being written is kept and sent after the next sign-in.
  expect(isConnectivityError(err)).toBe(true);
});

test("a refusal meant for the account before this one signs nobody out", async () => {
  net.mockImplementation(async () => {
    h.token = "someone else's";
    return json(401, {});
  });
  await fails(api.getTargets());
  expect(h.signOut).not.toHaveBeenCalled();
});

test("too fast is one thing, the day's AI allowance another", async () => {
  net.mockResolvedValue(json(429, { error: "Rate limit exceeded" }));
  expect(await fails(api.getTargets())).toMatchObject({ message: "api.rateLimited", status: 429, quotaExceeded: false });
  net.mockResolvedValue(json(429, { detail: "No scans left today" }));
  expect(await fails(api.getTargets())).toMatchObject({ message: "No scans left today", status: 429, quotaExceeded: true });
  net.mockResolvedValue(json(429, { detail: "No scans left today", code: "ai_limit_coach_chat" }));
  expect(await fails(api.getTargets())).toMatchObject({ message: "apiErrors.aiLimitCoach", quotaExceeded: true });
});

test("why an AI answer failed, and whether it counted", async () => {
  net.mockResolvedValue(json(503, { detail: "x" }, { "X-AI-Error": "capacity", "X-AI-Charged": "1" }));
  expect(await fails(api.getTargets())).toMatchObject({ status: 503, aiError: "capacity", aiCharged: true });
  net.mockResolvedValue(json(503, { detail: "x" }));
  expect(await fails(api.getTargets())).toMatchObject({ aiError: null, aiCharged: false });
});

test("an error with no words of its own still has some", async () => {
  net.mockResolvedValue(json(502, "<html>Bad gateway</html>"));
  expect(await fails(api.getTargets())).toMatchObject({ message: "apiErrors.busy", status: 502 });
  net.mockResolvedValue(json(422, { detail: [{ loc: ["body"] }] }));
  expect((await fails(api.getTargets())).message).toBe("apiErrors.invalid");
});

test("waiting for the backend: until it answers, for twelve seconds", async () => {
  vi.useFakeTimers();
  net.mockRejectedValueOnce(new TypeError("down")).mockResolvedValueOnce(json(502, "")).mockResolvedValue(json(200, {}));
  const up = warmBackend();
  await vi.advanceTimersByTimeAsync(4000);
  expect(await up).toBe(true);

  net.mockReset().mockRejectedValue(new TypeError("down"));
  let answer: boolean | undefined;
  void warmBackend().then((a) => {
    answer = a;
  });
  await vi.advanceTimersByTimeAsync(11_000);
  expect(answer).toBeUndefined();
  await vi.advanceTimersByTimeAsync(3_000);
  expect(answer).toBe(false);
});

test("a backend that takes the call and says nothing is not waited for longer than that", async () => {
  vi.useFakeTimers();
  stalls(false);
  const up = warmBackend();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(await up).toBe(false);
});

test("a session that could not be renewed is the connection's fault, not a sign-out", async () => {
  h.token = undefined;
  expect((await fails(api.getTargets())).message).toBe("api.notSignedIn");
  h.remembered = true;
  expect(await fails(api.getTargets())).toMatchObject({ message: "api.unreachable" });
});

test("a renewal that does not come is waited for eight seconds; with no network, not at all", async () => {
  vi.useFakeTimers();
  h.remembered = true;
  h.renewing = new Promise(() => {});
  let failed: RequestError | undefined;
  void fails(api.getTargets()).then((err) => {
    failed = err;
  });
  await vi.advanceTimersByTimeAsync(7_900);
  expect(failed).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(failed?.message).toBe("api.unreachable");
  expect(isConnectivityError(failed)).toBe(true); // so what was logged waits in the queue

  vi.stubGlobal("navigator", { onLine: false });
  const offline = fails(api.getTargets());
  await vi.advanceTimersByTimeAsync(1);
  expect((await offline).message).toBe("api.unreachable");
  expect(net).not.toHaveBeenCalled();
});

test("with no network at all it does not wait", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  expect(await warmBackend()).toBe(false);
  expect(net).not.toHaveBeenCalled();
});
