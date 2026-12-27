// public/sw.js, run as it ships, in a stand-in for a worker's world. It lives
// at andrewtechtips.github.io/calorie-tracker/: an origin shared with other
// projects, which it must leave alone.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, test, vi } from "vitest";
import { API_BASE_URL, VAPID_PUBLIC_KEY } from "../../src/config";

const SCOPE = "https://example.github.io/calorie-tracker/";
const source = readFileSync("public/sw.js", "utf8");

interface Shown {
  body: string;
  tag: string;
  silent?: boolean;
  vibrate?: number[];
  actions: { action: string; title: string }[];
  data: { url: string };
}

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
  const registration = { scope: SCOPE, showNotification: vi.fn(async (_title: string, _options: Shown) => {}) };
  const self = {
    addEventListener: (type: string, fn: (event: object) => void) => void handlers.set(type, fn),
    location: new URL(`${SCOPE}sw.js`),
    skipWaiting: () => {},
    registration,
    clients,
  };
  runInNewContext(source, { self, clients, caches: caches.api, fetch, URL, URLSearchParams, Response, Request, Set, File, atob, Uint8Array });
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

describe("a photo shared from the gallery", () => {
  const share = (...photos: File[]) => {
    const body = new FormData();
    for (const photo of photos) body.append("photo", photo);
    return { request: new Request(`${SCOPE}share`, { method: "POST", body }) };
  };
  const kept = (caches: ReturnType<typeof fakeCaches>) => Object.fromEntries(caches.stores.get("ironlog-shared-v1") ?? []);
  const photo = (words: string) => new File([words], "IMG_1.jpg", { type: "image/jpeg" });

  test("is kept for the app, which is opened on it", async () => {
    const caches = fakeCaches();
    const fetch = vi.fn();
    const w = worker({ caches, fetch });
    const answer = (await w.send("fetch", share(photo("one"), photo("two")))) as Response;
    expect([answer.status, answer.headers.get("Location")]).toEqual([303, `${SCOPE}index.html?view=shared_photo`]);
    expect(kept(caches)).toEqual({ [`${SCOPE}shared-photo`]: "one" });
    expect(fetch).not.toHaveBeenCalled(); // it goes nowhere else
    await w.send("fetch", share(photo("three")));
    expect(kept(caches)).toEqual({ [`${SCOPE}shared-photo`]: "three" });
  });

  test("without one, the app opens all the same, and not with an older one", async () => {
    const caches = fakeCaches({ "ironlog-shared-v1": { [`${SCOPE}shared-photo`]: "older" } });
    const answer = (await worker({ caches }).send("fetch", share())) as Response;
    expect(answer.status).toBe(303);
    expect(kept(caches)).toEqual({});
  });

  test("a new version of the app does not throw it away", async () => {
    const caches = fakeCaches({ "ironlog-shared-v1": { [`${SCOPE}shared-photo`]: "one" }, "ironlog-old": {} });
    await worker({ caches }).send("activate");
    expect([...caches.stores.keys()]).toEqual(["ironlog-shared-v1"]);
  });
});

describe("the glass of water on its reminder", () => {
  const actions = [
    { action: "water", title: "+250 ml" },
    { action: "open", title: "Deschide" },
  ];
  const push = { title: "Ollie", body: "Un pahar?", tag: "water_nudge", url: "/", actions, water: { token: "a.b", added: "Azi: {total} din {target} ml.", failed: "Nu am putut." } };
  /** The reminder arrives, and its button is tapped. */
  async function drink(fetch: ReturnType<typeof vi.fn>, tabs: string[] = []) {
    const w = worker({ fetch, tabs });
    await w.send("push", { data: { json: () => push } });
    const arrived = w.registration.showNotification.mock.calls[0]?.[1] as Shown;
    await w.send("notificationclick", { action: "water", notification: { close: vi.fn(), data: arrived.data } });
    return { w, arrived, after: w.registration.showNotification.mock.calls[1]?.[1] as Shown };
  }
  const ok = () => vi.fn(async () => Response.json({ total_ml: 1250, target_ml: 2500 }));

  test("is added without opening the app, and said so without a sound", async () => {
    const fetch = ok();
    const { w, arrived, after } = await drink(fetch);
    expect(arrived.actions).toEqual(actions);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`${API_BASE_URL}/water/quick`, expect.objectContaining({ method: "POST", body: '{"token":"a.b"}' }));
    expect(after).toMatchObject({ body: "Azi: 1250 din 2500 ml.", tag: "water_nudge", silent: true, actions: [] });
    expect(after.vibrate).toBeUndefined(); // a silent one that vibrates is refused
    expect(w.clients.openWindow).not.toHaveBeenCalled();
  });

  test("shows in the app, if it is open", async () => {
    const { w } = await drink(ok(), [SCOPE, "https://example.github.io/other/"]);
    expect(w.windows[0]?.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "ironlog:water-added" });
    expect(w.windows[1]?.postMessage).not.toHaveBeenCalled();
  });

  test("refused: says so, and the button goes", async () => {
    const { w, after } = await drink(vi.fn(async () => new Response("", { status: 403 })), [SCOPE]);
    expect(after).toMatchObject({ body: "Nu am putut.", actions: [] });
    expect(w.windows[0]?.postMessage).not.toHaveBeenCalled();
  });

  test("with no connection the button stays, and works the next time", async () => {
    const fetch = vi.fn(async () => Response.json({ total_ml: 250, target_ml: 2500 }));
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { w, after } = await drink(fetch);
    expect(after).toMatchObject({ body: "Nu am putut.", actions });
    await w.send("notificationclick", { action: "water", notification: { close: vi.fn(), data: after.data } });
    expect(w.registration.showNotification.mock.calls[2]?.[1]).toMatchObject({ body: "Azi: 250 din 2500 ml." });
  });

  test("a tap beside the button opens the app", async () => {
    const w = worker();
    await w.send("notificationclick", { action: "", notification: { close: vi.fn(), data: { url: "/", push } } });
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
  const get = async (w: ReturnType<typeof worker>, path: string, mode = "navigate") => {
    const request = Object.defineProperty(new Request(new URL(path, SCOPE)), "mode", { value: mode });
    const answer = (await w.send("fetch", { request })) as Response;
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

  test("opened, the page is asked for afresh, not taken from the browser's copy", async () => {
    const fetch = vi.fn(async (_request: Request) => new Response("app"));
    await get(worker({ fetch }), "?view=weekly_recap");
    expect(fetch.mock.calls[0]?.[0]).toMatchObject({ url: `${SCOPE}?view=weekly_recap`, cache: "no-cache" });
  });

  // src/app/newVersion.ts asks from a page that still needs its own files.
  test("the app asking which version is out loses nothing of its own", async () => {
    const mine = { [SCOPE]: "page 1", [`${SCOPE}assets/progress-aaaaaaaa.js`]: "1" };
    const caches = fakeCaches({ "ironlog-shell-v4": mine });
    expect(await get(worker({ caches, fetch: vi.fn(async () => new Response("page 2")) }), "", "cors")).toBe("page 2");
    expect(Object.fromEntries(caches.stores.get("ironlog-shell-v4") ?? [])).toEqual(mine);
  });

  test("on a first visit the app has its page kept", async () => {
    const caches = fakeCaches();
    await get(worker({ caches, fetch: vi.fn(async () => new Response("app")) }), "", "cors");
    expect(await get(worker({ caches, fetch: offline }), "index.html")).toBe("app");
  });

  test("a page never saved fails, instead of showing the app in its place", async () => {
    const w = worker({ caches: fakeCaches({ "ironlog-shell-v4": { [SCOPE]: "app" } }), fetch: offline });
    await expect(get(w, "privacy.html")).rejects.toThrow("offline");
  });
});

test("push is renewed with the key the app subscribes with", () => {
  expect(source).toContain(`const VAPID_PUBLIC_KEY = "${VAPID_PUBLIC_KEY}";`);
});

test("the glass of water goes to the app's own server", () => {
  expect(source).toContain(`const API_BASE_URL = "${API_BASE_URL}";`);
});
