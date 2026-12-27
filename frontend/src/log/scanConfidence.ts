// How far to trust a scan result. Pure: no DOM, no i18n.
//
// Two independent reads, combined:
//   * the model's own free-text caveat (confidence_note). There is no numeric
//     confidence in the response schema, so a note carrying one of a few
//     plain-language doubt markers reads as low, any other note as medium,
//     none as high;
//   * macro_source per ingredient, the one VERIFIABLE signal: a figure from a
//     real database or the user's own words, versus the model recalling one.
//     A confidently wrong estimate, the actual hallucination failure, never
//     writes a doubtful note, which is why the note alone was not enough.
// The model's own doubt always wins: a grounded macro figure does not help
// if it was not sure it saw the right food or portion.

export type ConfidenceTier = "verified" | "db-verified" | "mixed" | "ai-estimated" | "uncertain";

interface Sourced {
  macro_source?: string | null;
}

// The model writes its note in the app's language: both are here, Romanian
// without its diacritics. The backend's own fallback note is worded NOT to
// contain any of these (see
// test_the_fallback_note_does_not_trip_the_frontend_uncertain_tier).
export const LOW_CONFIDENCE_PHRASES = [
  "hard to tell",
  "hard to see",
  "difficult to",
  "couldn't fully",
  "could not fully",
  "partially obscured",
  "low light",
  "blurry",
  "rough estimate",
  "uncertain",
  "not clearly visible",
  "guess",
  "unclear",
  "greu de ", // not "mai greu decat"
  "dificil de ",
  "nu se vede",
  "nu se vad",
  "nu se disting",
  "partial acoperit",
  "partial vizibil",
  "partial ascuns",
  "lumina slaba",
  "estimare aproximativa",
  "incert",
  "nesigur",
  "neclar",
];

export function noteConfidence(note: string | null | undefined): "high" | "medium" | "low" {
  if (!note) return "high";
  const lower = note.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return LOW_CONFIDENCE_PHRASES.some((phrase) => lower.includes(phrase)) ? "low" : "medium";
}

/** A database, a label, or the user's own stated number. */
export const isVerifiedSource = (s: string | null | undefined): boolean => s === "usda" || s === "openfoodfacts" || s === "user_stated";

export function macroSourceConfidence(ingredients: readonly Sourced[] | null | undefined): "high" | "medium" | "low" {
  if (!ingredients?.length) return "high";
  // A missing macro_source means "not tagged" (a row the user added, an
  // attached barcode item), never "guessed": a user typing their own row
  // must not be flagged as low confidence.
  const sources = ingredients.map((i) => i.macro_source).filter(Boolean);
  if (!sources.length) return "high";
  if (sources.every(isVerifiedSource)) return "high";
  if (sources.some(isVerifiedSource)) return "medium";
  return "low";
}

/** The tier of an AI result (a barcode match is always "verified"). */
export function classifyConfidence(note: string | null | undefined, ingredients: readonly Sourced[] | null | undefined): Exclude<ConfidenceTier, "verified"> {
  if (noteConfidence(note) === "low") return "uncertain";
  const source = macroSourceConfidence(ingredients);
  if (source === "high") return "db-verified";
  if (source === "medium") return "mixed";
  return "ai-estimated";
}

/** The i18n label of each AI tier (under `scan.`). */
export const CONFIDENCE_LABEL_KEYS = {
  "db-verified": "scan.confidenceDbVerified",
  mixed: "scan.confidenceMixed",
  "ai-estimated": "scan.confidenceAiEstimated",
  uncertain: "scan.confidenceUncertain",
} as const;

/** How many of the rows are verified, for the facts panel's provenance line. */
export function verifiedCount(ingredients: readonly Sourced[]): number {
  return ingredients.filter((i) => isVerifiedSource(i.macro_source)).length;
}

// Shield-check for anything backed by a real match (a barcode, a database,
// a manual correction), layers for a blend, a sparkle for a plain AI recall,
// a warning triangle for the one tier where the model itself doubted.
export const CONFIDENCE_ICONS: Record<ConfidenceTier, string> = {
  verified:
    '<path d="M12 3l7 3v6c0 4.97-3.13 8.66-7 10-3.87-1.34-7-5.03-7-10V6l7-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12.3l2 2 4-4.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  "db-verified":
    '<path d="M12 3l7 3v6c0 4.97-3.13 8.66-7 10-3.87-1.34-7-5.03-7-10V6l7-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12.3l2 2 4-4.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  mixed:
    '<path d="M12 3l8 4.5-8 4.5-8-4.5L12 3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 12l8 4.5 8-4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  "ai-estimated": '<path d="M12 2.5l1.7 5.8 5.8 1.7-5.8 1.7-1.7 5.8-1.7-5.8L4.5 10l5.8-1.7L12 2.5z" fill="currentColor"/>',
  uncertain:
    '<path d="M12 3.5l9.5 16.5H2.5L12 3.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v4.2M12 16.6v.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};
