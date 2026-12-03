// Discover's display labels and small text helpers (UPGRADE_PLAN.md Phase
// 3.3a). No React: unit-tested on their own.
import { t as legacyT } from "../../js/i18n.js";

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** Tags and levels are fixed English filter keys (discover_data.py), so
 *  filtering never depends on the language; only the label is translated.
 *  A key with no translation shows as itself: t() returns the key on a
 *  miss, which is how the miss is detected. */
function labelOr(prefix: string, key: string): string {
  const translated = translate(`${prefix}.${key}`);
  return translated === `${prefix}.${key}` ? key : translated;
}

export function tagLabel(tag: string): string {
  return labelOr("discover.tag", tag);
}

export function levelLabel(level: string): string {
  return labelOr("discover.level", level);
}

/** A plan's reps scheme is a display string ("8-10", "AMRAP", "30-45s"); the
 *  logger's reps field is one number, so this takes the first number in it
 *  (the low end of a range) and leaves a scheme with none ("AMRAP") blank. */
export function firstNumberFrom(text: string): number | null {
  const match = String(text).match(/\d+/);
  return match ? Number(match[0]) : null;
}

/** One product card's meta line: brand (when known) and kcal per 100 g. */
export function productMeta(product: { brand?: string | null; calories: number }): string {
  const kcal = `${Math.round(product.calories)} kcal/100g`;
  return product.brand ? `${product.brand} · ${kcal}` : kcal;
}
