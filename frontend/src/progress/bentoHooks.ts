// What a bento tile and the target-review banner do when tapped (UPGRADE_PLAN.md
// Phase 3.4c). Opening a detail sheet stays index.ts's until the sheet
// shell moves (3.4f), and opening Settings is src/main.ts's; index.ts hands
// both in at init. Its own module so index.ts does not import the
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
