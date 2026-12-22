// @vitest-environment jsdom
// The React Sheet joins the legacy sheet system (src/components/sheets.ts) instead of running
// its own: same open/close path, closable from outside, and accessible.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// jsdom has no matchMedia; the toast and lists read it (reduced-motion checks).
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

import { Sheet, SheetClose } from "../../src/components/Sheet";
import { closeAllSheets, closeSheet } from "../../src/components/sheets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let onClosed: ReturnType<typeof vi.fn<() => void>>;
let setOpen: (open: boolean) => void;

function Harness() {
  const [open, set] = useState(false);
  setOpen = set;
  return (
    <>
      <button type="button" id="opener" onClick={() => set(true)}>
        open
      </button>
      <Sheet
        id="react-test-sheet"
        open={open}
        title="Test sheet"
        onClose={() => {
          onClosed();
          set(false);
        }}
      >
        <input id="first-field" />
        <SheetClose>Done</SheetClose>
      </Sheet>
    </>
  );
}

const overlay = () => document.getElementById("react-test-sheet") as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  container = document.createElement("div");
  document.getElementById("app")?.append(container);
  root = createRoot(container);
  onClosed = vi.fn<() => void>();
  act(() => root.render(<Harness />));
});
afterEach(() => {
  act(() => root.unmount());
});

const openViaButton = () => {
  const opener = document.getElementById("opener") as HTMLButtonElement;
  opener.focus();
  act(() => opener.click());
};

test("renders hidden, with the legacy structure and a labelled dialog", () => {
  expect(overlay().hidden).toBe(true);
  expect(overlay().className).toBe("sheet-overlay");
  const dialog = overlay().querySelector('[role="dialog"]') as HTMLElement;
  expect(dialog.className).toBe("sheet glass");
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(document.getElementById(dialog.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Test sheet");
  expect(overlay().querySelector(".sheet-handle")).not.toBeNull();
});

test("opens and closes through the legacy machinery, returning focus", () => {
  openViaButton();
  expect(overlay().hidden).toBe(false);
  expect(document.activeElement?.getAttribute("role")).toBe("dialog");

  act(() => (overlay().querySelector("[data-close]") as HTMLButtonElement).click());
  expect(overlay().hidden).toBe(true);
  expect(onClosed).toHaveBeenCalledTimes(1);
  expect(document.activeElement?.id).toBe("opener");
});

test("the close button carries data-close, which the system back button presses", () => {
  expect(overlay().querySelector("[data-close]")?.getAttribute("data-close")).toBe("react-test-sheet");
});

test("closed from outside React (drag, back, sign-out) is reported back", async () => {
  openViaButton();
  act(() => closeSheet("react-test-sheet"));
  await act(() => Promise.resolve()); // MutationObserver callbacks are microtasks
  expect(onClosed).toHaveBeenCalledTimes(1);

  openViaButton();
  act(() => closeAllSheets()); // sign-out: the sheet is registered, so it is included
  await act(() => Promise.resolve());
  expect(overlay().hidden).toBe(true);
  expect(onClosed).toHaveBeenCalledTimes(2);
});

test("a backdrop tap closes; a tap inside the sheet does not", () => {
  openViaButton();
  act(() => (overlay().querySelector("#first-field") as HTMLElement).click());
  expect(onClosed).not.toHaveBeenCalled();
  act(() => {
    overlay().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    overlay().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(onClosed).toHaveBeenCalledTimes(1);
});

test("Escape closes it, and Tab stays inside", () => {
  openViaButton();
  const first = overlay().querySelector("#first-field") as HTMLElement;
  const last = overlay().querySelector("[data-close]") as HTMLElement;
  last.focus();
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  });
  expect(document.activeElement).toBe(first);
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }));
  });
  expect(document.activeElement).toBe(last);
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(onClosed).toHaveBeenCalledTimes(1);
  expect(overlay().hidden).toBe(true);
});

test("unmounting while open releases it from the legacy system", () => {
  act(() => setOpen(true));
  act(() => root.unmount());
  expect(document.getElementById("react-test-sheet")).toBeNull();
  // A later sign-out must not trip over a sheet that no longer exists.
  expect(() => closeAllSheets()).not.toThrow();
  root = createRoot(container); // for afterEach
});
