// Discover's artwork and photo sizing (was the
// top of js/discover.js, which imports it back until it is deleted, so there
// is one copy).
//
// A distinct pictogram and accent tint per category instead of one
// placeholder repeated across every card: the backend tags each recipe and
// plan with an `icon` key (backend/data/discover_data.py), this maps it to the
// app's own stroke-based currentColor line icons, tinted from the macro-ring
// palette (--c-*-rgb) rather than new brand colours. The markup is constant
// and authored here, never data, which is what makes injecting it safe.
export const ICONS: Record<string, string> = {
  soup: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 11h16a7 7 0 01-7 7h-2a7 7 0 01-7-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 4c-1 1-1 2 0 3M12 3c-1 1-1 2 0 3M15 4c-1 1-1 2 0 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  grill: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 9h18M3 15h18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 5v14M12 5v14M17 5v14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/></svg>',
  stew: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 11h16v3a6 6 0 01-6 6h-4a6 6 0 01-6-6v-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M2 11h20M9 11V8a3 3 0 016 0v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  mash: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12h11a5.5 5.5 0 01-5.5 5.5A5.5 5.5 0 014 12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M17 5v6M19 5v4M21 5v4M19 9v8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  salad: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 11h16a7 7 0 01-7 7h-2a7 7 0 01-7-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 11c-1-3 1-5 4-5 0 3-2 5-4 5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  bowl: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 11h16a7 7 0 01-7 7h-2a7 7 0 01-7-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 11v7M8 12.5c0 2 .8 3.8 2 5M16 12.5c0 2-.8 3.8-2 5" stroke="currentColor" stroke-width="1.2" opacity="0.7"/></svg>',
  parfait: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 4h10l-1.5 15a1 1 0 01-1 .9h-5a1 1 0 01-1-.9L7 4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.6 10h8.8M8.2 15h7.6" stroke="currentColor" stroke-width="1.3"/></svg>',
  oats: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12h13a5.5 5.5 0 01-5.5 5.5A5.5 5.5 0 014 12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><ellipse cx="18.5" cy="6" rx="2" ry="2.7" stroke="currentColor" stroke-width="1.4"/><path d="M18.5 8.7V17" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  fish: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12c3-4 8-6 13-4 2 .8 4 2.3 5 4-1 1.7-3 3.2-5 4-5 2-10 0-13-4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M16 9l3-3M16 15l3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8.5" cy="11.2" r="0.9" fill="currentColor"/></svg>',
  stirfry: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12c0 3.3 4 6 9 6s9-2.7 9-6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3 12h18M20 9l2.5-1.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  curry: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 11h16v2a6 6 0 01-6 6h-4a6 6 0 01-6-6v-2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 4.5c1.2.5 1.2 1.5 0 2s-1.2 1.5 0 2M13 4.5c1.2.5 1.2 1.5 0 2s-1.2 1.5 0 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  omelette: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 13c0 4 4 6 9 6s9-2 9-6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3 13h18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 9.5c1.5-2 6.5-2 8 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  dessert: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M7 8c1 1 2 1 3 0M14 8c1 1 2 1 3 0M7 16c1-1 2-1 3 0M14 16c1-1 2-1 3 0" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  sandwich: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10l8-6 8 6" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 10h16v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5 17h14M6 20h12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  pizza: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3l9 16H3L12 3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="10" cy="15.5" r="1" fill="currentColor"/><circle cx="14" cy="15.5" r="1" fill="currentColor"/></svg>',
  smoothie: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 8h10l-1.3 10.5a1.5 1.5 0 01-1.5 1.3h-4.4a1.5 1.5 0 01-1.5-1.3L7 8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15 8l1.5-4.5M9 3.5L10.5 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  pasta: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12h13a5.5 5.5 0 01-5.5 5.5A5.5 5.5 0 014 12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 7c1.5 1 1.5 2.5 0 3.5M11 6.5c1.5 1 1.5 2.5 0 3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M17 5v6M19 5v4M21 5v4M19 9v8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  split: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10v4M2.5 9v6M7 8v8M17 8v8M19.5 9v6M21.5 10v4M7 12h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  fullbody: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 5l14 14M4 9l3-3M20 15l-3 3M8 8l8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="6" r="2" stroke="currentColor" stroke-width="1.4"/><circle cx="18" cy="18" r="2" stroke="currentColor" stroke-width="1.4"/></svg>',
  bodyweight: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="4.5" r="1.8" stroke="currentColor" stroke-width="1.5"/><path d="M5 18c0-4 1-6 3-7-1-2 0-4 2-4.5 2.5-.6 4 1 4 3 0 1.5-.8 2-1.5 2.5 2 .3 3.5 2 3.5 4.5v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  upperlower: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v7M9 7l3 3 3-3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 21v-7M9 17l3-3 3 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  brosplit: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="9" r="4" stroke="currentColor" stroke-width="1.6"/><path d="M9.5 12.5L7 20M14.5 12.5L17 20M8 20h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  hiit: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="8" stroke="currentColor" stroke-width="1.6"/><path d="M10 2h4M12 5v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M13 9l-4 5h3l-1 4 4-5h-3l1-4z" fill="currentColor"/></svg>',
  dumbbell: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="10" y="9" width="4" height="6" rx="1" stroke="currentColor" stroke-width="1.6"/><path d="M10 11H6M14 11h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4 9.5v3M6 8.5v5M18 8.5v5M20 9.5v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  mobility: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="4.5" r="1.8" stroke="currentColor" stroke-width="1.5"/><path d="M12 6.5v6M8 9l4-1.5 4 1.5M9 20l3-7 3 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
// Thematic accent per icon — reuses the app's existing macro-ring palette
// (--c-*-rgb custom properties) rather than inventing new brand colors, just
// like the Settings profile card's decorative pattern already does.
export const ICON_COLOR: Record<string, string> = {
  soup: "calories", grill: "calories", stew: "calories", curry: "calories", brosplit: "calories", hiit: "calories",
  mash: "fiber", salad: "fiber", sandwich: "fiber", bodyweight: "fiber",
  bowl: "protein", stirfry: "protein", omelette: "protein", split: "protein", fullbody: "protein", upperlower: "protein", dumbbell: "protein",
  parfait: "carbs", oats: "carbs", pizza: "carbs", pasta: "carbs",
  fish: "water", smoothie: "water",
  dessert: "fats", mobility: "fats",
};
export const DEFAULT_RECIPE_ICON = "bowl";
export const DEFAULT_PLAN_ICON = "split";

/** The icon key to draw: the item's own when it has artwork, else `fallback`. */
export function iconKeyFor(icon: string | null | undefined, fallback = DEFAULT_RECIPE_ICON): string {
  return icon && Object.hasOwn(ICONS, icon) ? icon : fallback;
}

/** The accent class suffix for an icon key (discover-icon-<tint>). */
export function iconTint(key: string): string {
  return ICON_COLOR[key] || "protein";
}

// Recipe and plan photos are hotlinked from Wikimedia Commons through its
// Special:FilePath redirect, which by default serves the ORIGINAL upload,
// often several megabytes. Its documented `width` parameter redirects to a
// pre-generated thumbnail instead (a 480px thumbnail of a ~2 MB original
// measured ~28 KB). Exercise and product photos (wger.de, Open Food Facts)
// come pre-sized, so any other URL is left alone.
export const CARD_IMAGE_WIDTH = 480;
export const DETAIL_IMAGE_WIDTH = 960;

export function wikimediaThumb(url: string | null | undefined, width: number): string | null {
  if (!url) return null;
  if (!url.includes("commons.wikimedia.org")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}width=${width}`;
}
