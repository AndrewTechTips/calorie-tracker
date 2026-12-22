// @vitest-environment jsdom
// Typed translations (UPGRADE_PLAN.md 2.4). The @ts-expect-error lines are
// the compile-time half: `npm run typecheck` fails if any of them stops
// being an error. The rest checks the runtime behaviour.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { chunkT, loadChunk, setLanguage, t, useChunkT, useLanguage, useT } from "../../src/i18n";
import { dictionaryFor } from "../../src/i18n/runtime";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Title() {
  const tr = useT();
  return <p>{`${useLanguage()}:${tr("addSheet.manualTitle")}`}</p>;
}

function Toast() {
  const tp = useChunkT("progress");
  return <p>{tp ? tp("milestones.unlockedToast", { name: "Streak" }) : "loading"}</p>;
}

describe("compile-time checks", () => {
  test("keys and placeholders are checked", () => {
    setLanguage("en");
    expect(t("addSheet.manualTitle")).toBe("Log Manually");
    expect(t("aiCoach.aCaloriesLeft", { left: 5, target: 9 })).toContain("5 kcal");

    // @ts-expect-error a misspelled key
    t("addSheet.manualTitel");
    // @ts-expect-error a key that takes placeholders, called without them
    t("aiCoach.aCaloriesLeft");
    // @ts-expect-error a placeholder is missing
    t("aiCoach.aCaloriesLeft", { left: 5 });
    // @ts-expect-error a key that takes none, given some
    t("addSheet.manualTitle", { x: 1 });
    // @ts-expect-error a lazy-chunk key through the core t(): raw key until the chunk loads
    t("milestones.unlockedToast", { name: "x" });
  });

  test("chunk keys go through their chunk", async () => {
    const tp = await chunkT("progress");
    expect(tp("milestones.unlockedToast", { name: "Streak" })).toContain("Streak");
    // @ts-expect-error a core key is not in the progress chunk's t()
    tp("addSheet.manualTitle");
    // @ts-expect-error unknown chunk
    await expect(chunkT("nope")).rejects.toThrow(/unknown translation chunk/);
  });
});

describe("chunks", () => {
  test("loadChunk registers the chunk's strings in both languages", async () => {
    await loadChunk("onboarding");
    const firstStepsEn = dictionaryFor("en").firstSteps as Record<string, string>;
    const firstStepsRo = dictionaryFor("ro").firstSteps as Record<string, string>;
    expect(firstStepsEn.title).toBeTruthy();
    expect(firstStepsRo.title).toBeTruthy();
    expect(loadChunk("onboarding")).toBe(loadChunk("onboarding")); // loaded once
  });
});

describe("hooks", () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    setLanguage("en");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test("useT re-renders on a language change, and stops listening on unmount", () => {
    act(() => root.render(<Title />));
    expect(container.textContent).toBe("en:Log Manually");
    act(() => setLanguage("ro"));
    expect(container.textContent).toBe("ro:Adaugă Manual");
    act(() => root.unmount());
    expect(() => setLanguage("en")).not.toThrow(); // no update on an unmounted root
    root = createRoot(container);
  });

  test("useChunkT is null until the chunk is loaded, then translates", async () => {
    act(() => root.render(<Toast />));
    await act(() => loadChunk("progress"));
    expect(container.textContent).toContain("Streak");
    expect(container.textContent).not.toContain("milestones.");
    act(() => setLanguage("ro"));
    expect(container.textContent).toContain("Streak");
  });
});
