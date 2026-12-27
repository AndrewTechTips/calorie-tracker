// One language is brought before the app starts, the other when it is wanted.
// vitest.config.ts hands every other test both, by the name of the file: asked
// for with a query, runtime.ts comes as it ships.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Runtime = typeof import("../../src/i18n/runtime");
const BARE = "../../src/i18n/runtime?bare";
const fresh = async (stored: string): Promise<Runtime> => {
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: () => stored, setItem: vi.fn() });
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  return (await import(/* @vite-ignore */ BARE)) as Runtime;
};
const offline = (lang: "en" | "ro") =>
  vi.doMock(`../../src/i18n/core/${lang}`, () => {
    throw new Error("offline");
  });

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.doUnmock("../../src/i18n/core/en");
  vi.doUnmock("../../src/i18n/core/ro");
});

describe("the words", () => {
  it("come only in the language in use", async () => {
    const i18n = await fresh("ro");
    await i18n.bringFirstLanguage();
    expect(i18n.t("auth.submitSignup")).toBe("Creează cont");
    expect(i18n.dictionaryFor("en")).toEqual({});
  });

  it("come in the other one when that is all the device has", async () => {
    offline("ro");
    const i18n = await fresh("ro");
    await i18n.bringFirstLanguage();
    expect(i18n.getLanguage()).toBe("en");
    expect(i18n.t("auth.submitLogin")).toBe("Log in");
  });

  it("are brought before a switch, and keep a screen's own", async () => {
    const i18n = await fresh("en");
    await i18n.bringFirstLanguage();
    i18n.registerDictionary({ en: { common: { mine: "mine" } }, ro: { common: { mine: "al meu" } } });
    const told = vi.fn(() => i18n.t("common.close"));
    i18n.onLanguageChange(told);
    expect(await i18n.changeLanguage("ro")).toBe(true);
    expect(told).toHaveReturnedWith("Închide");
    expect(i18n.translate("common.mine")).toBe("al meu");
  });

  it("that cannot be downloaded leave the language as it was", async () => {
    offline("ro");
    const i18n = await fresh("en");
    await i18n.bringFirstLanguage();
    expect(await i18n.changeLanguage("ro")).toBe(false);
    expect(i18n.getLanguage()).toBe("en");
  });

  it("of the last language asked for win", async () => {
    const i18n = await fresh("en");
    await i18n.bringFirstLanguage();
    await Promise.all([i18n.changeLanguage("ro"), i18n.changeLanguage("en")]);
    expect(i18n.getLanguage()).toBe("en");
  });
});
