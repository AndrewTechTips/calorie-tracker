// The app's routes (UPGRADE_PLAN.md Phase 2.3).
//
// One typed table that says which screen a URL means and which URL a screen
// has. The views are still shown and hidden by src/shell/views.ts; this
// module only translates between them and the address bar.
//
// Hash URLs (`#/progress`) because GitHub Pages has no SPA fallback: a real
// path like /progress would 404 on reload. The dashboard has no hash at all,
// so the app's plain URL is still its home.
//
// Why not TanStack Router yet. A router library owns the history stack: it
// pushes an entry per navigation and renders the matching route component.
// Here the history stack is already owned by backButton.js, whose whole
// design (one entry per open layer, never pushed from a back press) is what
// stops the Android back gesture from closing the app. Two owners of one
// stack would fight, and there are no React route components to render
// until the shell itself moves (Phase 3.8). So the URL is kept in sync by
// REPLACING the current entry, never pushing, and backButton.js stays the
// only thing that adds entries. This table is what a router takes over then.
//
// Not followed: a hash typed into the address bar of a page that is already
// open (no reload). The installed PWA has no address bar, nothing in the app
// links by hash, and the browser reports such an edit as a history
// traversal, which backButton.js would have to tell apart from a back press.
// A reload or a fresh launch on that URL does land on the screen.
//
// Two ways in from outside:
//   - the hash, on a reload or a shared link (`#/train`);
//   - `?view=<id>` on a notification's URL (backend
//     notification_scheduler.py's _DEEP_LINK_BY_KIND, read by sw.js too).
//     It accepts a screen as well as the sheets below. The shortcuts on the
//     app's icon and a photo shared to it come this way too
//     (public/manifest.json, sw.js).

export const VIEWS = ["dashboard", "progress", "saved", "discover", "train"] as const;
export type View = (typeof VIEWS)[number];

/** URL segment per view. The Pantry is "saved" internally (its DOM id and
 *  nav data-view) but the user knows it as the pantry, so its URL says so. */
const SLUG: Record<View, string> = {
  dashboard: "",
  progress: "progress",
  saved: "pantry",
  discover: "discover",
  train: "train",
};

/** Sheets reachable by a deep link. Each needs a handler in src/app/destination.ts. */
export const DEEP_LINK_SHEETS = ["weekly_recap", "scan", "shared_photo", "water"] as const;
export type DeepLinkSheet = (typeof DEEP_LINK_SHEETS)[number];

export type Destination = { kind: "view"; view: View } | { kind: "sheet"; sheet: DeepLinkSheet };

const VIEW_BY_SLUG = new Map<string, View>(VIEWS.map((view) => [SLUG[view], view]));

/** Is this hash one the router writes? Anything else, notably Supabase's
 *  `#access_token=…` / `#error=…` after an OAuth or recovery redirect, belongs
 *  to someone else and must be left exactly as it is. */
export function isRouteHash(hash: string): boolean {
  return hash === "" || hash === "#" || hash.startsWith("#/");
}

export function viewFromHash(hash: string): View | null {
  if (!hash.startsWith("#/")) return null;
  const slug = hash.slice(2).split(/[/?#]/)[0]?.toLowerCase() ?? "";
  return VIEW_BY_SLUG.get(slug) ?? null;
}

export function hashForView(view: View): string {
  const slug = SLUG[view];
  return slug ? `#/${slug}` : "";
}

/** `?view=` value -> destination. Accepts the views' internal ids and their
 *  URL slugs, so `?view=train` and `?view=pantry` both work. */
export function destinationFromParam(value: string | null | undefined): Destination | null {
  if (!value) return null;
  const id = value.toLowerCase();
  if ((DEEP_LINK_SHEETS as readonly string[]).includes(id)) return { kind: "sheet", sheet: id as DeepLinkSheet };
  if ((VIEWS as readonly string[]).includes(id)) return { kind: "view", view: id as View };
  const bySlug = VIEW_BY_SLUG.get(id);
  return bySlug ? { kind: "view", view: bySlug } : null;
}

/** Where a URL asks to land. `?view=` wins over the hash: it is the more
 *  deliberate of the two (a notification, not a leftover from a reload). */
export function destinationFromUrl(url: { search: string; hash: string }): Destination | null {
  const fromParam = destinationFromParam(new URLSearchParams(url.search).get("view"));
  if (fromParam) return fromParam;
  const view = viewFromHash(url.hash);
  return view ? { kind: "view", view } : null;
}

/** The URL with `?view=` removed (it is a one-shot instruction: a reload
 *  must not reopen the sheet), or null when there is none. */
export function urlWithoutViewParam(url: { pathname: string; search: string; hash: string }): string | null {
  const params = new URLSearchParams(url.search);
  if (!params.has("view")) return null;
  params.delete("view");
  const qs = params.toString();
  return url.pathname + (qs ? `?${qs}` : "") + url.hash;
}

/** The URL the address bar should show for this view, or null to leave it
 *  alone (a hash the router does not own, or already correct). */
export function syncedUrl(url: { pathname: string; search: string; hash: string }, view: View): string | null {
  if (!isRouteHash(url.hash)) return null;
  const hash = hashForView(view);
  if (url.hash === hash || (hash === "" && url.hash === "#")) return null;
  return url.pathname + url.search + hash;
}

/** Read once at boot, before anything rewrites the URL: where this launch
 *  was asked to land. Strips `?view=` from the address bar on the way. */
export function takeBootDestination(): Destination | null {
  const destination = destinationFromUrl(location);
  const stripped = urlWithoutViewParam(location);
  if (stripped !== null) history.replaceState(history.state, "", stripped);
  return destination;
}
