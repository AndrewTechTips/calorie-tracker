// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { readArrival } from "../../src/auth/arrival";
import { missingFromProfile } from "../../src/auth/profileFill";
import { STORAGE_KEY } from "../../src/auth/remembered";

vi.mock("../../src/components/deleteWithUndo", () => ({ commitPendingDeletes: async () => {} }));
vi.mock("../../src/auth/supabaseClient", () => ({ auth: { onAuthStateChange: () => {}, signOut: async () => {} } }));

describe("readArrival", () => {
  test("an ordinary open", () => {
    expect(readArrival("")).toEqual({ recoveryToken: null, linkFailed: false });
    expect(readArrival("#progress")).toEqual({ recoveryToken: null, linkFailed: false });
  });
  test("a reset link gives its token, a confirmation or Google's does not", () => {
    expect(readArrival("#access_token=abc&type=recovery")).toEqual({ recoveryToken: "abc", linkFailed: false });
    expect(readArrival("#access_token=abc&type=signup").recoveryToken).toBeNull();
    expect(readArrival("#access_token=abc").recoveryToken).toBeNull();
  });
  test("a refused link", () => {
    expect(readArrival("#error=access_denied&error_code=otp_expired&error_description=x")).toEqual({ recoveryToken: null, linkFailed: true });
  });
});

describe("missingFromProfile", () => {
  const empty = { display_name: null, avatar_url: null };
  const user = (meta: object, provider = "email") => ({ id: "u", app_metadata: { provider }, user_metadata: meta as Record<string, unknown> });
  test("fills only what is empty", () => {
    expect(missingFromProfile(user({ full_name: " Ana " }), empty)).toEqual({ display_name: "Ana" });
    expect(missingFromProfile(user({ full_name: "Ana" }), { ...empty, display_name: "Mama" })).toEqual({});
    expect(missingFromProfile(user({}), empty)).toEqual({});
  });
  test("a picture only from Google, or picked here", () => {
    expect(missingFromProfile(user({ avatar_url: "https://x/y" }), empty)).toEqual({});
    expect(missingFromProfile(user({ picture: "https://x/y" }, "google"), empty)).toEqual({ avatar_url: "https://x/y" });
    expect(missingFromProfile(user({}), empty, "data:p")).toEqual({ avatar_url: "data:p" });
    expect(missingFromProfile(user({}), { ...empty, avatar_url: "mine" }, "data:p")).toEqual({});
  });
  test("a name the backend would refuse is cut, and junk is ignored", () => {
    expect(missingFromProfile(user({ full_name: "x".repeat(90) }), empty).display_name).toHaveLength(40);
    expect(missingFromProfile(user({ full_name: 7, name: {} }), empty)).toEqual({});
  });
});

describe("the session", () => {
  const onSignedIn = vi.fn(async () => {});
  const onSignedOut = vi.fn();
  const s = (id: string, token = `t-${id}`) => ({ access_token: token, user: { id } });
  type Session = typeof import("../../src/auth/session");
  let mod: Session;

  beforeEach(async () => {
    vi.resetModules();
    onSignedIn.mockClear();
    onSignedOut.mockClear();
    document.body.innerHTML = '<div id="boot-loader"></div><section id="auth-screen" hidden></section><div id="app" hidden></div>';
    window.location.hash = "";
    localStorage.clear();
    vi.doMock("../../src/auth/mountAuth", () => ({ mountAuth: async () => {}, playIntro: () => {}, finishIntro: () => {}, celebrate: () => {}, leave: () => {}, reset: () => {} }));
  });
  async function start(hash = "") {
    window.location.hash = hash;
    mod = await import("../../src/auth/session");
    mod.initAuth({ onSignedIn, onSignedOut });
  }

  test("the same account again is not a new sign-in; another one is", async () => {
    await start();
    mod.onAuthEvent("SIGNED_IN", s("a"));
    mod.onAuthEvent("INITIAL_SESSION", s("a"));
    mod.onAuthEvent("SIGNED_IN", s("a", "renewed"));
    mod.onAuthEvent("TOKEN_REFRESHED", s("a", "renewed"));
    mod.onAuthEvent("USER_UPDATED", s("a"));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    mod.onAuthEvent("SIGNED_IN", s("b"));
    expect(onSignedIn).toHaveBeenCalledTimes(2);
  });

  const remember = (id: string) => localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...s(id), refresh_token: "r", expires_at: 1 }));

  test("a remembered account is let in before the library answers, once", async () => {
    remember("a");
    await start();
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    mod.onAuthEvent("SIGNED_IN", s("a", "renewed"));
    mod.onAuthEvent("INITIAL_SESSION", s("a", "renewed"));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  test("a library that could not ask is not a sign-out; a session refused is", async () => {
    remember("a");
    await start();
    mod.onAuthEvent("INITIAL_SESSION", null);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(mod.isSignedIn()).toBe(true);
    localStorage.clear(); // the library's own doing, once Supabase refuses
    mod.onAuthEvent("SIGNED_OUT", null);
    mod.onAuthEvent("INITIAL_SESSION", null);
    expect(onSignedOut).toHaveBeenCalled();
    expect(mod.isSignedIn()).toBe(false);
  });

  test("a reset link never opens the app of the account remembered here", async () => {
    remember("a");
    await start("#access_token=reset&type=recovery");
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  test("half a session is nobody", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: "t", user: { id: "a" } }));
    await start();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  test("isSignedIn follows the session", async () => {
    await start();
    expect(mod.isSignedIn()).toBe(false);
    mod.onAuthEvent("SIGNED_IN", s("a"));
    expect(mod.isSignedIn()).toBe(true);
    mod.onAuthEvent("SIGNED_OUT", null);
    expect(mod.isSignedIn()).toBe(false);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  test("a reset link: no order of events opens the app before the new password", async () => {
    await start("#access_token=reset&type=recovery");
    for (const event of ["SIGNED_IN", "INITIAL_SESSION", "PASSWORD_RECOVERY", "SIGNED_IN"]) mod.onAuthEvent(event, s("a", "reset"));
    mod.onAuthEvent("SIGNED_IN", s("a", "renewed"));
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(document.getElementById("app")?.hidden).toBe(true);
    mod.onAuthEvent("USER_UPDATED", s("a", "renewed"));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(document.getElementById("app")?.hidden).toBe(false);
  });

  test("a reset link whose token was refused does not ask for the signed-in account's password", async () => {
    await start("#access_token=made-up&type=recovery");
    mod.onAuthEvent("INITIAL_SESSION", s("a", "own"));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  test("a reset followed while signed in puts the app's data away first", async () => {
    await start();
    mod.onAuthEvent("SIGNED_IN", s("a"));
    mod.onAuthEvent("PASSWORD_RECOVERY", s("a"));
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(document.getElementById("app")?.hidden).toBe(true);
    mod.onAuthEvent("USER_UPDATED", s("a"));
    expect(onSignedIn).toHaveBeenCalledTimes(2);
  });
});
