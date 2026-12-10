// The optional sign-up CAPTCHA. Inert while TURNSTILE_SITE_KEY is blank: no
// script, no request. Rendered explicitly, because the key is only known here.
import { TURNSTILE_SITE_KEY } from "../../js/config.js";

interface TurnstileApi {
  render(host: Element, options: { sitekey: string; theme: "dark" }): string;
  getResponse(id: string): string;
  reset(id: string): void;
  remove(id: string): void;
}
interface TurnstileWindow extends Window {
  turnstile?: TurnstileApi;
  onTurnstileLoad?: () => void;
}
const w = window as TurnstileWindow;
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit";

export const captchaOn = Boolean(TURNSTILE_SITE_KEY);

let widget: string | null = null;

/** Puts the CAPTCHA in `host`. Returns what takes it out again. */
export function mountCaptcha(host: Element): () => void {
  if (!captchaOn) return () => {};
  let live = true;
  const render = () => {
    if (live && w.turnstile) widget = w.turnstile.render(host, { sitekey: TURNSTILE_SITE_KEY, theme: "dark" });
  };
  if (w.turnstile) render();
  else {
    w.onTurnstileLoad = render;
    if (!document.querySelector(`script[src="${SCRIPT}"]`)) {
      const script = document.createElement("script");
      script.src = SCRIPT;
      script.async = true;
      script.defer = true;
      document.head.append(script);
    }
  }
  return () => {
    live = false;
    if (widget !== null) w.turnstile?.remove(widget);
    widget = null;
  };
}

/** "" or undefined when not done: Supabase decides whether it was needed. */
export const captchaToken = (): string | undefined => (widget === null ? undefined : w.turnstile?.getResponse(widget));

/** A token works once; a second try needs a fresh one. */
export function resetCaptcha(): void {
  if (widget !== null) w.turnstile?.reset(widget);
}
