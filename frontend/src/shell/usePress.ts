// A button whose tap is seen before what it opens covers it: it plays its
// `pulse` (style.css) and acts a moment later. A second tap meanwhile does
// nothing.
import { useRef } from "react";
import { vibrate } from "../../js/ui.js";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function usePress(ms: number, act: () => void, haptic: number) {
  const pending = useRef(false);
  return (e: { currentTarget: HTMLElement }) => {
    if (pending.current) return;
    const button = e.currentTarget;
    button.classList.remove("pulse");
    void button.offsetWidth; // so that it plays again
    button.classList.add("pulse");
    // After the pulse's first frame: on some phones this call is slow.
    requestAnimationFrame(() => vibrate(haptic));
    if (reducedMotion()) return act();
    pending.current = true;
    setTimeout(() => {
      pending.current = false;
      // Signed out in that moment: nothing opens over the login screen.
      if (!document.getElementById("app")?.hidden) act();
    }, ms);
  };
}
