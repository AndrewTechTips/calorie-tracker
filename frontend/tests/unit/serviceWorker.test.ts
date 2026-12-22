// public/sw.js, run as it ships, in a stand-in for a worker's world. It lives
// at andrewtechtips.github.io/calorie-tracker/: an origin shared with other
// projects, which it must leave alone.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, test, vi } from "vitest";
import { VAPID_PUBLIC_KEY } from "../../src/config";

const SCOPE = "https://example.github.io/calorie-tracker/";
const source = readFileSync("public/sw.js", "utf8");

function fakeCaches(initial: Record<string, Record<string, string>> = {}) {
  const stores = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
  const urlOf = (r: string | Request) => (typeof r === "string" ? new URL(r, SCOPE).href : r.url);
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, string>();
    stores.set(name, store);
    return {
      match: async (r: string | Request, { ignoreSearch = false } = {}) => {
        const wanted = urlOf(r);
        const plain = (u: string) => (ignoreSearch ? (u.split("?")[0] as string) : u);
        const hit = [...store].find(([u]) => plain(u) === plain(wanted));
        return hit ? new Response(hit[1]) : undefined;
      },
      put: async (r: string | Request, res: Response) => void store.set(urlOf(r), await res.text()),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (r: string | Request) => store.delete(urlOf(r)),
    };
  };
  return { stores, api: { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) } };
}

function worker({ tabs = [], caches = fakeCaches(), fetch = vi.fn() }: { tabs?: string[]; caches?: ReturnType<typeof fakeCaches>; fetch?: ReturnType<typeof vi.fn> } = {}) {
  const handlers = new Map<string, (event: object) => void>();
  const windows = tabs.map((url) => ({ url, focus: vi.fn(async () => {}), postMessage: vi.fn() }));
  const clients = { matchAll: async () => windows, openWindow: vi.fn(async (_url: string) => {}), claim: async () => {} };
  const registration = { scope: SCOPE, showNotification: vi.fn(async () => {}) };
  const self = {
    addEventListener: (type: string, fn: (event: object) => void) => void handlers.set(type, fn),
    location: new URL(`${SCOPE}sw.js`),
    skipWaiting: () => {},
    registration,
    clients,
  };
  runInNewContext(source, { self, clients, caches: caches.api, fetch, URL, URLSearchParams, Response, Request, Set, atob, Uint8Array });
  const send = async (type: string, event: object = {}): Promise<unknown> => {
    let work: Promise<unknown> | undefined;
    handlers.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => (work = p), respondWith: (p: Promise<unknown>) => (work = p) });
    return work;
  };
  return { windows, clients, registration, send };
}

const tap = (url?: string) => ({ notification: { close: vi.fn(), data: url === undefined ? undefined : { url } } });

describe("a tapped notification", () => {
  // The backend sends "/" for the dashboard, which is the site's root: another
  // page altogether when the app lives in a folder of it.
  test.each([
    ["/", SCOPE],
    ["?view=weekly_recap", `${SCOPE}?view=weekly_recap`],
    ["/?view=weekly_recap", `${SCOPE}?view=weekly_recap`],
    [undefined, SCOPE],
  ])("%s opens the app", async (url, opened) => {
    const w = worker();
    await w.send("notificationclick", tap(url));
    expect(w.clients.openWindow).toHaveBeenCalledExactlyOnceWith(opened);
  });

  test("goes to the open app, on the right screen", async () => {
    const w = worker({ tabs: [`${SCOPE}#/progress`] });
    await w.send("notificationclick", tap("?view=weekly_recap"));
    expect(w.windows[0]?.focus).toHaveBeenCalledOnce();
    expect(w.windows[0]?.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "ironlog:notification-navigate", view: "weekly_recap" });
    expect(w.clients.openWindow).not.toHaveBeenCalled();
  });

  test("does not take another project's tab for the app", async () => {
    const w = worker({ tabs: ["https://example.github.io/other/"] });
    await w.send("notificationclick", tap("/"));
    expect(w.windows[0]?.focus).not.toHaveBeenCalled();
    expect(w.clients.openWindow).toHaveBeenCalledExactlyOnceWith(SCOPE);
  });
});

test("a push nobody can read still shows something", async () => {
  const w = worker();
  await w.send("push", { data: { json: () => JSON.parse("oops") } });
  expect(w.registration.showNotification).toHaveBeenCalledExactlyOnceWith("Iron Log", expect.objectContaining({ body: "", tag: "ironlog" }));
});

test("taking over drops this app's old caches and nobody else's", async () => {
  const caches = fakeCaches({ "ironlog-shell-v3": {}, "ironlog-shell-v4": {}, "ironlog-media-v1": {}, "other-project": {} });
  await worker({ caches }).send("activate");
  expect([...caches.stores.keys()]).toEqual(["ironlog-shell-v4", "ironlog-media-v1", "other-project"]);
});

describe("offline", () => {
  const get = async (w: ReturnType<typeof worker>, path: string) => {
    const answer = (await w.send("fetch", { request: new Request(new URL(path, SCOPE)) })) as Response;
    return answer.text();
  };
  const offline = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });

  // Visited as ".../", installed as ".../index.html", opened from a
  // notification as ".../?view=…": one page.
  test.each(["", "index.html", "?view=weekly_recap", "index.html?x=1"])("the app opens at %s whichever address was saved", async (path) => {
    for (const saved of [SCOPE, `${SCOPE}index.html`]) {
      expect(await get(worker({ caches: fakeCaches({ "ironlog-shell-v4": { [saved]: "app" } }), fetch: offline }), path)).toBe("app");
    }
  });

  test("every address leads to the page of the last deploy seen", async () => {
    const page = (hash: string) => `<script src="./assets/main-${hash}.js"></script>`;
    const caches = fakeCaches({ "ironlog-shell-v4": { [SCOPE]: page("aaaaaaaa"), [`${SCOPE}assets/main-aaaaaaaa.js`]: "old" } });
    await get(worker({ caches, fetch: vi.fn(async () => new Response(page("bbbbbbbb"))) }), "index.html");
    expect([...(caches.stores.get("ironlog-shell-v4")?.keys() ?? [])]).toEqual([SCOPE]);
    expect(await get(worker({ caches, fetch: offline }), "")).toBe(page("bbbbbbbb"));
  });

  test("a page never saved fails, instead of showing the app in its place", async () => {
    const w = worker({ caches: fakeCaches({ "ironlog-shell-v4": { [SCOPE]: "app" } }), fetch: offline });
    await expect(get(w, "privacy.html")).rejects.toThrow("offline");
  });
});

test("push is renewed with the key the app subscribes with", () => {
  expect(source).toContain(`const VAPID_PUBLIC_KEY = "${VAPID_PUBLIC_KEY}";`);
});
