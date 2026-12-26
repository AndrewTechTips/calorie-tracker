// @vitest-environment jsdom
// What the app says about its own faults, and what it leaves out.
import { beforeEach, describe, expect, test, vi } from "vitest";

const reportFault = vi.fn((_fault: unknown) => Promise.resolve(null));
vi.mock("../../src/api/api", () => ({ api: { reportFault } }));
vi.mock("../../src/shell/views", () => ({ getView: () => "dashboard" }));
let account: string | null = "a";
vi.mock("../../src/data/accountStorage", () => ({ currentAccount: () => account }));

const { describeFault, initErrorReports } = await import("../../src/app/errorReports");

const fault = (message: string, stack = "", kind = TypeError) => Object.assign(new kind(message), { stack });

describe("what is sent", () => {
  test("the fault and where it was, without what it quotes or the address", () => {
    const said = describeFault(
      fault(
        `Unexpected token 's', "sarmale cu smantana" is not valid JSON`,
        `SyntaxError: "sarmale cu smantana"\n    at parse (https://example.com/app/assets/main-abc.js?x=1:3:14)\n    at https://example.com/app/?view=scan#access_token=secret:1:1`,
      ),
    );
    expect(said?.message).toBe("TypeError: Unexpected token 's', '…' is not valid JSON");
    expect(said?.stack).toContain("at parse (main-abc.js");
    expect(JSON.stringify(said)).not.toMatch(/sarmale|secret|example\.com|view=scan/);
  });

  test("the name of a property stays, and the line in the file", () => {
    const said = describeFault(fault("Cannot read properties of undefined (reading 'calories')", "    at Hero (https://e.com/a/Hero-1.js:3:14)"));
    expect(said).toEqual({ message: "TypeError: Cannot read properties of undefined (reading 'calories')", stack: "at Hero (Hero-1.js:3:14)" });
  });

  test("not what is no fault of the app", () => {
    for (const other of [undefined, "text", { message: "x" }, fault("Failed to fetch"), fault("Load failed"), Object.assign(new Error("Too many"), { status: 429 }), new DOMException("gone", "AbortError")])
      expect(describeFault(other)).toBeNull();
    expect(describeFault(fault("x", "at chrome-extension://abc/x.js:1:1"))).toBeNull();
    // The app's own words for the screen, in a promise; React's come as an error.
    expect(describeFault(new Error("Could not reach the server"), true)).toBeNull();
    expect(describeFault(new Error("Minified React error #310"))).not.toBeNull();
  });

  test("never longer than the server takes", () => {
    const said = describeFault(fault("x".repeat(900), `at ${"y".repeat(5000)}`));
    expect([said?.message.length, said?.stack.length]).toEqual([300, 1500]);
  });
});

describe("when", () => {
  const breaks = (error: Error) => window.dispatchEvent(new ErrorEvent("error", { error }));
  beforeEach(() => reportFault.mockClear());

  test("once for each fault, a few in a visit, and only for someone signed in", () => {
    initErrorReports();
    account = null;
    breaks(fault("nobody"));
    expect(reportFault).not.toHaveBeenCalled();
    account = "a";
    document.body.innerHTML = '<div class="sheet-overlay" id="scan-sheet"></div>';
    breaks(fault("one"));
    breaks(fault("one"));
    expect(reportFault).toHaveBeenCalledTimes(1);
    expect(reportFault.mock.calls[0]?.[0]).toMatchObject({ message: "TypeError: one", screen: "dashboard > scan-sheet", browser: navigator.userAgent });
    for (let i = 0; i < 20; i++) breaks(fault(`fault ${i}`));
    expect(reportFault).toHaveBeenCalledTimes(5);
  });
});
