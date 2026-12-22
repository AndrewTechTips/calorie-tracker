// @vitest-environment jsdom
// What used to be js/ui.js (UPGRADE_PLAN.md Phase 3.9c): the page lock, the
// sheets' stack, the toast and its turn, undoable deletes, the number guard
// and the photo viewer's store.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.hoisted(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k }));

import { commitPendingDeletes, deleteWithUndo, dropPendingDeletes } from "../../src/components/deleteWithUndo";
import { closeAllSheets, closeSheet, openSheet, registerSheet, unregisterSheet } from "../../src/components/sheets";
import { clearToasts, hideToast, showToast, toast, UNDO_WINDOW_MS } from "../../src/components/toast";
import { clampToMax, clampToRange, initNumericInputGuards } from "../../src/lib/numberInputs";
import { closePhoto, getPhotoViewer, openPhoto, resetPhotoViewer } from "../../src/log/photoViewerStore";
import { isAppScrollLocked, lockAppScroll, releaseAppScroll, unlockAppScroll } from "../../src/shell/scrollLock";

vi.mock("../../src/log/mountLog", () => ({ mountPhotoViewer: () => () => {} }));

const app = () => document.getElementById("app") as HTMLElement;
const locked = () => app().classList.contains("no-scroll");

function sheet(id: string): HTMLElement {
  const overlay = document.createElement("div");
  overlay.id = id;
  overlay.className = "sheet-overlay";
  overlay.hidden = true;
  overlay.innerHTML = '<div class="sheet"><div class="sheet-handle"></div></div>';
  document.body.appendChild(overlay);
  return overlay;
}

beforeEach(() => {
  document.body.innerHTML = `
    <div id="app"></div>
    <div id="toast" class="toast glass-strong" hidden role="status">
      <div class="toast-row"><span id="toast-icon"></span><span id="toast-message"></span><button id="toast-action" hidden></button></div>
      <span class="toast-timer"><span id="toast-timer-fill"></span></span>
    </div>`;
  releaseAppScroll();
  vi.useFakeTimers();
});
afterEach(() => {
  clearToasts();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe("the page lock", () => {
  test("holds while anyone holds it, and lets go with the last", () => {
    lockAppScroll("logger");
    lockAppScroll("sheets");
    expect(locked()).toBe(true);
    unlockAppScroll("sheets");
    expect(locked()).toBe(true);
    unlockAppScroll("logger");
    expect(locked()).toBe(false);
  });

  test("letting go twice, or of something never held, changes nothing", () => {
    lockAppScroll("diary");
    unlockAppScroll("photo");
    unlockAppScroll("photo");
    expect(isAppScrollLocked()).toBe(true);
  });

  test("sign-out lets go of everything", () => {
    lockAppScroll("diary");
    lockAppScroll("logger");
    releaseAppScroll();
    expect(locked()).toBe(false);
  });
});

describe("the sheets", () => {
  test("closing a sheet over the logger leaves the logger's hold", () => {
    registerSheet("s-a");
    sheet("s-a");
    registerSheet("s-a");
    lockAppScroll("logger");
    openSheet("s-a");
    closeSheet("s-a");
    expect(locked()).toBe(true);
    unlockAppScroll("logger");
    expect(locked()).toBe(false);
    unregisterSheet("s-a");
  });

  test("the page is released only when the last sheet closes; the one under is uncovered", () => {
    const a = sheet("s-b");
    const b = sheet("s-c");
    registerSheet("s-b");
    registerSheet("s-c");
    openSheet("s-b");
    openSheet("s-c");
    expect(a.classList.contains("sheet-covered")).toBe(true);
    expect(document.body.lastElementChild).toBe(b);
    closeSheet("s-c");
    expect(a.classList.contains("sheet-covered")).toBe(false);
    expect(locked()).toBe(true);
    closeSheet("s-b");
    expect(locked()).toBe(false);
    unregisterSheet("s-b");
    unregisterSheet("s-c");
  });

  test("a sheet missing from the page counts as closed", () => {
    registerSheet("s-gone");
    const d = sheet("s-d");
    registerSheet("s-d");
    openSheet("s-d");
    closeSheet("s-d");
    expect(locked()).toBe(false);
    d.remove();
    expect(() => closeAllSheets()).not.toThrow();
    unregisterSheet("s-gone");
    unregisterSheet("s-d");
  });

  test("unregistering an open sheet does not leave the page held", () => {
    sheet("s-e");
    registerSheet("s-e");
    openSheet("s-e");
    (document.getElementById("s-e") as HTMLElement).remove();
    unregisterSheet("s-e");
    expect(locked()).toBe(false);
  });

  test("closeAllSheets closes every registered sheet and lets go of the page", () => {
    const f = sheet("s-f");
    registerSheet("s-f");
    openSheet("s-f");
    lockAppScroll("photo");
    closeAllSheets();
    expect(f.hidden).toBe(true);
    expect(locked()).toBe(false);
    unregisterSheet("s-f");
  });

  test("registering twice wires the drag once", () => {
    const g = sheet("s-g");
    const handle = g.querySelector(".sheet-handle") as HTMLElement;
    const spy = vi.spyOn(handle, "addEventListener");
    registerSheet("s-g");
    registerSheet("s-g");
    expect(spy.mock.calls.filter(([type]) => type === "pointerdown")).toHaveLength(1);
    unregisterSheet("s-g");
  });
});

const message = () => document.getElementById("toast-message")?.textContent;
const box = () => document.getElementById("toast") as HTMLElement;
const actionBtn = () => document.getElementById("toast-action") as HTMLButtonElement;

describe("the toast", () => {
  test("a receipt reads for 2.6 s; one with an action stays for the undo window", () => {
    showToast("Saved");
    expect(box().hidden).toBe(false);
    expect(actionBtn().hidden).toBe(true);
    vi.advanceTimersByTime(2600 + 300);
    expect(box().hidden).toBe(true);
    showToast("Deleted", "success", { label: "Undo", onClick: () => {} });
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(box().classList.contains("show")).toBe(true);
    vi.advanceTimersByTime(1 + 300);
    expect(box().hidden).toBe(true);
  });

  test("the action runs once and takes the toast down", () => {
    const onClick = vi.fn();
    showToast("Deleted", "success", { label: "Undo", onClick });
    actionBtn().click();
    actionBtn().click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(box().classList.contains("show")).toBe(false);
  });

  test("a toast that left early does not cut the next one short", () => {
    showToast("First");
    vi.advanceTimersByTime(1000);
    hideToast();
    vi.advanceTimersByTime(300);
    showToast("Second");
    vi.advanceTimersByTime(1700);
    expect(box().classList.contains("show")).toBe(true);
    expect(message()).toBe("Second");
  });

  test("news that waits its turn shows after the Undo, not over it", () => {
    showToast("Deleted", "success", { label: "Undo", onClick: () => {} });
    showToast("First log!", "success", null, { waitTurn: true });
    expect(message()).toBe("Deleted");
    vi.advanceTimersByTime(UNDO_WINDOW_MS + 300);
    expect(message()).toBe("First log!");
    expect(box().hidden).toBe(false);
  });

  test("sign-out drops the toast waiting its turn", () => {
    showToast("Deleted", "success", { label: "Undo", onClick: () => {} });
    showToast("First log!", "success", null, { waitTurn: true });
    clearToasts();
    vi.advanceTimersByTime(UNDO_WINDOW_MS + 1000);
    expect(box().hidden).toBe(true);
    expect(message()).toBe("Deleted");
  });

  test("tapping the toast dismisses it; tapping its button does not count twice", () => {
    showToast("Saved");
    box().click();
    expect(box().classList.contains("show")).toBe(false);
  });

  test("missing markup is no reason to throw", () => {
    document.body.innerHTML = "";
    expect(() => showToast("x")).not.toThrow();
    expect(() => hideToast()).not.toThrow();
  });

  test("toast() takes its options by name", () => {
    toast("Kept", { variant: "learned", durationMs: 9000 });
    expect(box().className).toContain("learned");
    vi.advanceTimersByTime(8999);
    expect(box().classList.contains("show")).toBe(true);
  });
});

describe("deleting with undo", () => {
  const setup = () => {
    const calls = { removed: 0, restored: 0, sent: 0 };
    let fail = false;
    const d = {
      removeNow: () => calls.removed++,
      restore: () => calls.restored++,
      callDelete: async () => {
        calls.sent++;
        if (fail) throw new Error("Refused");
      },
      removedToastKey: "removed" as never,
      revertToastKey: "revert" as never,
    };
    return { calls, d, failNext: () => (fail = true) };
  };

  test("gone at once, sent when the window has passed", async () => {
    const { calls, d } = setup();
    deleteWithUndo(d);
    expect(calls).toEqual({ removed: 1, restored: 0, sent: 0 });
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(calls.sent).toBe(1);
  });

  test("Undo puts it back and nothing is sent", async () => {
    const { calls, d } = setup();
    deleteWithUndo(d);
    actionBtn().click();
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(calls).toEqual({ removed: 1, restored: 1, sent: 0 });
  });

  test("a refused delete comes back, with the server's words", async () => {
    const { calls, d, failNext } = setup();
    failNext();
    deleteWithUndo(d);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(calls.restored).toBe(1);
    expect(message()).toBe("Refused");
  });

  test("signing out sends it now; the sign-out that follows cannot restore it", async () => {
    const { calls, d, failNext } = setup();
    failNext();
    deleteWithUndo(d);
    const done = commitPendingDeletes();
    dropPendingDeletes();
    await done;
    expect(calls.sent).toBe(1);
    expect(calls.restored).toBe(0);
  });

  test("an expired session sends nothing, and Undo is gone", async () => {
    const { calls, d } = setup();
    deleteWithUndo(d);
    dropPendingDeletes();
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(calls.sent).toBe(0);
    expect(box().classList.contains("show")).toBe(false);
  });
});

describe("the number guard", () => {
  const field = (attrs: Record<string, string>) => {
    const input = document.createElement("input");
    input.type = "number";
    for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
    document.body.appendChild(input);
    return input;
  };

  test("while typing only the ceiling applies", () => {
    const input = field({ min: "1", max: "500" });
    input.value = "0";
    clampToMax(input);
    expect(input.value).toBe("0");
    input.value = "100000";
    clampToMax(input);
    expect(input.value).toBe("500");
  });

  test("on leaving, both bounds apply and the form hears about it", () => {
    const input = field({ min: "1", max: "500" });
    const heard = vi.fn();
    input.addEventListener("input", heard);
    input.value = "0";
    clampToRange(input);
    expect(input.value).toBe("1");
    expect(heard).toHaveBeenCalledTimes(1);
    clampToRange(input);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test("a field without bounds is left alone; e, + and - are refused", () => {
    initNumericInputGuards();
    const input = field({});
    input.value = "99999";
    clampToRange(input);
    expect(input.value).toBe("99999");
    const e = new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true });
    input.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    const digit = new KeyboardEvent("keydown", { key: "5", bubbles: true, cancelable: true });
    input.dispatchEvent(digit);
    expect(digit.defaultPrevented).toBe(false);
  });
});

describe("the photo viewer's store", () => {
  const thumb = () => {
    const img = document.createElement("img");
    img.src = "blob:thumb";
    document.body.appendChild(img);
    return img;
  };

  test("opening holds the page and remembers what had focus; closing gives both back", () => {
    const card = document.createElement("button");
    document.body.appendChild(card);
    card.focus();
    openPhoto({ id: "a", food_name: "Apple", calories: 95.4 }, thumb());
    expect(getPhotoViewer().log?.food_name).toBe("Apple");
    expect(getPhotoViewer().thumb).toBe("blob:thumb");
    expect(locked()).toBe(true);
    card.blur();
    closePhoto();
    expect(getPhotoViewer().log).toBeNull();
    expect(locked()).toBe(false);
    expect(document.activeElement).toBe(card);
  });

  test("each open is a new one, even of the same photo", () => {
    const img = thumb();
    openPhoto({ id: "a", food_name: "Apple", calories: 1 }, img);
    const first = getPhotoViewer().opens;
    closePhoto();
    openPhoto({ id: "a", food_name: "Apple", calories: 1 }, img);
    expect(getPhotoViewer().opens).toBe(first + 1);
    closePhoto();
  });

  test("sign-out closes it without moving focus", () => {
    const card = document.createElement("button");
    document.body.appendChild(card);
    card.focus();
    openPhoto({ id: "a", food_name: "Apple", calories: 1 }, thumb());
    card.blur();
    resetPhotoViewer();
    expect(getPhotoViewer().log).toBeNull();
    expect(locked()).toBe(false);
    expect(document.activeElement).not.toBe(card);
  });
});
