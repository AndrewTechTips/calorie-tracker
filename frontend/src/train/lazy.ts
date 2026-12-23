// The one doorway into the Train tab's React parts. No React import, so first-load modules can call
// it; each call loads src/train/mount.tsx on first use. A failed load is
// retried on the next call.
import { styled } from "../app/screenStyles";

type Mount = typeof import("./mount");

let loading: Promise<Mount> | null = null;

export function withTrain(run: (mount: Mount) => void, onError?: () => void): void {
  loading ??= styled(import("./mount"));
  loading.then(run).catch(() => {
    loading = null;
    onError?.();
  });
}
