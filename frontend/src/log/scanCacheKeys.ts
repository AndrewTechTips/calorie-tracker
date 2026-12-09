// Keys for the on-device AI answer cache (UPGRADE_PLAN.md 3.7d1; was in
// js/scan.js). A same-device, 24 h, best-effort cache: a hit shows the review
// at once, with no loading stage, no round trip and no AI quota spent. The
// storage side (TTL, cap, eviction) is db.js's getCachedAiResponse /
// putCachedAiResponse; this only builds the key, from exactly what shapes the
// answer: the photo's bytes or the normalised description, the context text,
// the attached products and the output language. Barcode lookups are never
// cached: they are a deterministic lookup, not an AI call.
//
// Any hashing failure (no crypto.subtle, an unreadable file) rejects, and
// every caller treats that as a miss.

interface Attached {
  food_name: string;
  weight_g: number;
  calories: number;
}

async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The attached items already carry the confirmed weight and scaled macros,
// so the same product at the same weight is the same question.
const fingerprint = (items: readonly Attached[]) => items.map((i) => `${i.food_name}:${i.weight_g}:${i.calories}`).join("|");

export async function photoCacheKey(file: Blob, contextText: string, attached: readonly Attached[], language: string): Promise<string> {
  const fileHash = await sha256Hex(await file.arrayBuffer());
  const metaHash = await sha256Hex(new TextEncoder().encode(`${contextText.trim().toLowerCase()}|${fingerprint(attached)}|${language}`));
  return `photo:${fileHash}:${metaHash}`;
}

export async function describeCacheKey(description: string, attached: readonly Attached[], language: string): Promise<string> {
  const normalized = description.trim().toLowerCase().replace(/\s+/g, " ");
  const metaHash = await sha256Hex(new TextEncoder().encode(`${normalized}|${fingerprint(attached)}|${language}`));
  return `describe:${metaHash}`;
}
