// The lazy half of session.ts: the sign-in screen and its staging.
import { mountIsland } from "../react/island";
import { AuthScreen } from "./AuthScreen";
import { attachStage } from "./stage";

export { celebrate, finishIntro, leave, playIntro, reset } from "./stage";

/** Resolves once the screen is in the page. */
export function mountAuth(section: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    mountIsland(section, AuthScreen, {
      onReady: () => {
        attachStage(section);
        resolve();
      },
    });
  });
}
