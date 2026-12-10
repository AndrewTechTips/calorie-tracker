// Lifetime taps on Ollie, per account. Its own module so the Progress tab's
// milestones can read it without loading the 3D companion (ollie3d.ts).
import { readAccountItem, writeAccountItem } from "../data/accountStorage";

export const OLLIE_TAP_COUNT_KEY = "ollieTapCount";

export function recordOllieTap(): void {
  writeAccountItem(OLLIE_TAP_COUNT_KEY, String((Number(readAccountItem(OLLIE_TAP_COUNT_KEY)) || 0) + 1));
}
