// Entry points src/app/firstRun.ts loads with a dynamic import(), so React and these
// islands are only downloaded by an account that is shown one of them.
import { mountIsland } from "../react/island";
import { FirstSteps, type FirstStepsProps } from "./FirstSteps";
import { Onboarding, type OnboardingProps } from "./Onboarding";
import { WhatsNew, type WhatsNewProps } from "./WhatsNew";

/** Puts the onboarding over the app. Returns a function that removes it. */
export function mountOnboarding(props: Omit<OnboardingProps, "onClosed"> & { onClosed?: () => void }): () => void {
  const host = document.createElement("div");
  host.className = "ob-host";
  document.body.append(host);
  let unmount: (() => void) | null = null;
  const remove = () => {
    if (!unmount) return;
    unmount();
    unmount = null;
    host.remove();
  };
  unmount = mountIsland(host, Onboarding, {
    ...props,
    onClosed: () => {
      remove();
      props.onClosed?.();
    },
  });
  return remove;
}

/** Renders the First steps card into `container`. Returns the unmount. */
export function mountFirstSteps(
  container: Element,
  props: Omit<FirstStepsProps, "onClosed"> & { onClosed?: () => void },
): () => void {
  let unmount: (() => void) | null = null;
  const remove = () => {
    unmount?.();
    unmount = null;
  };
  unmount = mountIsland(container, FirstSteps, {
    ...props,
    onClosed: () => {
      remove();
      props.onClosed?.();
    },
  });
  return remove;
}

/** Renders the existing-account card into `container`. Returns the unmount. */
export function mountWhatsNew(
  container: Element,
  props: Omit<WhatsNewProps, "onClosed"> & { onClosed?: () => void },
): () => void {
  let unmount: (() => void) | null = null;
  const remove = () => {
    unmount?.();
    unmount = null;
  };
  unmount = mountIsland(container, WhatsNew, {
    ...props,
    onClosed: () => {
      remove();
      props.onClosed?.();
    },
  });
  return remove;
}
