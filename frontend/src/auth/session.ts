// Who is signed in, and which of the two screens that puts in front of them.
// Loaded at boot, so no React: the sign-in screen itself (mountAuth.tsx) is
// downloaded only by someone who needs it.
import { styled } from "../app/screenStyles";
import { auth } from "./supabaseClient";
import { commitPendingDeletes } from "../components/deleteWithUndo";
import { onLanguageChange } from "../i18n/runtime";
import { t } from "../i18n";
import { arrival } from "./arrival";
import { freshForms, setAuthView } from "./authStore";
import { fillProfile, type SignedInUser } from "./profileFill";
import { rememberedSession } from "./remembered";

export interface Session {
  access_token: string;
  user: SignedInUser;
}

export interface SessionHost {
  /** Resolves once the account's data has loaded (or failed to). */
  onSignedIn(session: Session): Promise<unknown>;
  onSignedOut(): void;
  /** Someone asked to sign out, and still is signed in. */
  onLeaving?(): Promise<unknown>;
}

type Screen = typeof import("./mountAuth");

const LEAVE_MS = 420; // .auth-screen.is-exiting's fade

let host: SessionHost | null = null;
let signedInUserId: string | null = null;
/** A reset link was followed and its new password is not set yet. */
let recovering = false;
let recoveryToken = arrival.recoveryToken;

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

// ---------------------------------------------------------------------------
// The sign-in screen
// ---------------------------------------------------------------------------
let screen: Screen | null = null;
let loading: Promise<Screen> | null = null;
let wanted = false; // the screen should be up
let leaving = 0;

function loadScreen(): Promise<Screen> {
  loading ??= styled(import("./mountAuth"))
    .then(async (mod) => {
      await mod.mountAuth(el("auth-screen"));
      screen = mod;
      return mod;
    })
    .catch((err) => {
      loading = null; // the next try may work
      throw err;
    });
  return loading;
}

/** The spinner, or (with no connection to download the screen) a way to try again. */
function boot(state: "loading" | "failed" | "done"): void {
  const loader = el("boot-loader");
  loader.hidden = state === "done";
  if (state === "done") return;
  if (state === "loading") {
    const spinner = document.createElement("div");
    spinner.className = "spinner";
    loader.replaceChildren(spinner);
    return;
  }
  const box = document.createElement("div");
  box.className = "boot-failed";
  const message = document.createElement("p");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn btn-primary";
  const words = () => {
    message.textContent = t("common.openFailed");
    retry.textContent = t("common.retry");
  };
  words();
  const stop = onLanguageChange(words);
  retry.addEventListener("click", () => {
    stop();
    openScreen();
  });
  box.append(message, retry);
  loader.replaceChildren(box);
}

function openScreen(): void {
  if (!screen) boot("loading");
  loadScreen()
    .then((mod) => {
      if (!wanted) return;
      boot("done");
      el("auth-screen").hidden = false;
      mod.playIntro();
    })
    .catch((err) => {
      console.error("The sign-in screen failed to load", err);
      if (wanted) boot("failed");
    });
}

function showScreen(form: "forms" | "recovery"): void {
  clearTimeout(leaving); // one left a moment ago must not hide this one
  const section = el("auth-screen");
  section.classList.remove("is-exiting");
  wanted = true;
  el("app").hidden = true;
  setAuthView({ form });
  openScreen();
}

function leaveScreen(): void {
  const section = el("auth-screen");
  wanted = false;
  boot("done");
  const gone = () => {
    section.hidden = true;
    section.classList.remove("is-exiting");
    freshForms();
  };
  // Nobody is looking at it on a reload with a remembered account, or on the
  // way back from Google: those are signed in before it was ever shown.
  if (section.hidden) gone();
  else {
    // The fade goes over the dashboard (is-exiting is out of the flow), so it
    // costs no time.
    screen?.celebrate();
    screen?.leave();
    section.classList.add("is-exiting");
    leaving = window.setTimeout(gone, LEAVE_MS);
  }
  el("app").hidden = false;
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------
function enter(session: Session): void {
  const user = session.user;
  signedInUserId = user.id;
  screen?.finishIntro(); // it may land mid-opening
  leaveScreen();
  const loaded = host?.onSignedIn(session) ?? Promise.resolve();
  void fillProfile(user, loaded, () => signedInUserId === user.id);
}

/** The sign-in library's events. Exported for the tests. */
export function onAuthEvent(event: string, session: Session | null): void {
  // The new password is set: this is what the reset link was for.
  if (event === "USER_UPDATED" && recovering && session) {
    recovering = false;
    recoveryToken = null;
    enter(session);
    return;
  }
  // A silent token renewal. Running onSignedIn for it would reload the
  // dashboard under someone using it.
  if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") return;

  // The session a reset link gives is only good for choosing a new password.
  // The library announces it as a plain sign-in too, before or after
  // PASSWORD_RECOVERY, hence the token.
  if (session && (event === "PASSWORD_RECOVERY" || session.access_token === recoveryToken)) recovering = true;
  if (session && recovering) {
    if (signedInUserId !== null) {
      signedInUserId = null;
      host?.onSignedOut();
    }
    showScreen("recovery");
    return;
  }

  // "Nobody", from a library that could not reach Supabase to renew the
  // session: it is still here. Believed, it put someone with no connection in
  // front of the sign-in screen and deleted their copy from the phone.
  if (!session && event === "INITIAL_SESSION") session = rememberedSession();

  if (!session) {
    recovering = false;
    recoveryToken = null;
    signedInUserId = null;
    freshForms();
    if (arrival.linkFailed) {
      setAuthView({ linkFailed: true });
      arrival.linkFailed = false;
      // Not again on a reload.
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    showScreen("forms");
    screen?.reset();
    host?.onSignedOut();
    return;
  }

  // The library repeats SIGNED_IN for the same account when the app comes
  // back to the front, and follows it with INITIAL_SESSION at boot. Treating
  // either as a new sign-in closed whatever sheet was open and loaded
  // everything twice.
  if (session.user.id === signedInUserId) return;
  enter(session);
}

/** Opened from a link that signs in by itself: only the library knows who. */
const signingIn = (): boolean => /access_token|[?&]code=/.test(window.location.href);

export function initAuth(sessionHost: SessionHost): void {
  host = sessionHost;
  // Now rather than when the library says so. It first renews a session older
  // than an hour, for which the first opening of every day waited, and with no
  // connection it tries for half a minute.
  if (!signingIn() && !arrival.recoveryToken) {
    const remembered = rememberedSession();
    if (remembered) enter(remembered);
    else loadScreen().catch(() => {});
  }
  auth.onAuthStateChange(onAuthEvent);
  // Kept at hand for a sign-out with no connection.
  const later = typeof window.requestIdleCallback === "function" ? window.requestIdleCallback : (fn: () => void) => window.setTimeout(fn, 4000);
  window.setTimeout(() => later(() => void styled(import("./mountAuth")).catch(() => {})), 4000);
}

/** Whether someone is signed in right now. Module state outlives a sign-out
 *  (nothing reloads the page), so anything that says "my data is loaded" has
 *  to ask this too. */
export const isSignedIn = (): boolean => signedInUserId !== null;

export async function logOut(): Promise<void> {
  await commitPendingDeletes();
  await host?.onLeaving?.();
  // This device only: without it Supabase ends the person's every session, so
  // logging out on a laptop would also log the phone out.
  await auth.signOut({ scope: "local" });
}
