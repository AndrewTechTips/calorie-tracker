// The one doorway into the Train tab's React parts. No React import, so
// first-load modules can call it; each call loads src/train/mount.tsx on first
// use, its styles and its words. A failed load is retried on the next call.
import { styled } from "../app/screenStyles";
import { registerDictionary } from "../i18n/runtime";

type Mount = typeof import("./mount");

let loading: Promise<Mount> | null = null;

async function load(): Promise<Mount> {
  const [mount, words] = await Promise.all([styled(import("./mount")), import("../i18n/chunks/train")]);
  registerDictionary(words);
  return mount;
}

export function withTrain(run: (mount: Mount) => void, onError?: () => void): void {
  loading ??= load();
  loading.then(run).catch(() => {
    loading = null;
    onError?.();
  });
}
