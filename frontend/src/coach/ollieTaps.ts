// Lifetime taps on Ollie, per account. Its own module so the Progress tab's
// milestones can read it without loading the 3D companion (ollie3d.ts).
import { readAccountItem, writeAccountItem } from "../data/accountStorage";
import { checkBadges } from "./wardrobe";

const KEY = "ollieTapCount";

export const ollieTaps = (): number => Number(readAccountItem(KEY)) || 0;

export function recordOllieTap(): void {
  const taps = ollieTaps() + 1;
  writeAccountItem(KEY, String(taps));
  checkBadges({ taps });
}
