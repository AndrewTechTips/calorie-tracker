// The one doorway from the legacy Train code into its React parts
// (UPGRADE_PLAN.md Phase 3.2). No React import, so first-load modules can call
// it; each call loads src/train/mount.tsx on first use. A failed load is
// retried on the next call.
type Mount = typeof import("./mount");

let loading: Promise<Mount> | null = null;

export function withTrain(run: (mount: Mount) => void, onError?: () => void): void {
  loading ??= import("./mount");
  loading.then(run).catch(() => {
    loading = null;
    onError?.();
  });
}
