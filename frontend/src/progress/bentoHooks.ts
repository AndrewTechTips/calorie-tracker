// What a bento tile and the target-review banner do when tapped.
// Opening a detail sheet is index.ts's and opening Settings is src/main.ts's;
// index.ts hands both in at init. Its own module so index.ts does not import the
// components to reach a setter.
export type BentoTile = "calories" | "macros" | "weight" | "training";

let hooks: { openDetail?: (tile: BentoTile) => void; openTargets?: () => void } = {};

export function setBentoHooks(next: typeof hooks): void {
  hooks = next;
}

export function openBentoDetail(tile: BentoTile): void {
  hooks.openDetail?.(tile);
}

export function openTargetsFromReview(): void {
  hooks.openTargets?.();
}
