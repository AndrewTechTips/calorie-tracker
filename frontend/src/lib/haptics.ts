// A short haptic tick on the taps that matter most on a phone. Silent where
// the API is missing (desktop, Safari).
export function vibrate(ms: number | number[]): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}
