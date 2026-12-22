// The scan sheet around the answer: picking and dropping a photo, the
// loading stage, attached products, the cameras' lifetime, and what happens
// when the sheet is closed or reopened mid-flight (UPGRADE_PLAN.md 3.7d3).
// e2e/scanSheet.spec.ts covers the flows themselves.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { type DeviceOptions, installDevices, photo } from "./scanDevices";

type Schemas = components["schemas"];

const sheet = (page: Page) => page.locator("#scan-sheet");
const toast = (page: Page) => page.locator("#toast");
const tab = (page: Page, mode: string) => page.locator(`.scan-mode-tab[data-mode="${mode}"]`);
const loading = (page: Page) => page.locator("#scan-loading-stage");
const result = (page: Page) => page.locator("#scan-result-stage");
const upload = (page: Page) => page.locator("#scan-upload-stage");

async function openScan(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-scan").click();
  await expect(sheet(page)).toBeVisible();
}
async function open(page: Page, devices: DeviceOptions = {}) {
  await installDevices(page, devices);
  await openApp(page);
  await openScan(page);
}
/** Closes the sheet the way a swipe or Back does: no Cancel button involved. */
const back = (page: Page) => page.evaluate(() => history.back());
const liveTracks = (page: Page) => page.evaluate(() => window.__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === "live").length);
const setBarcode = (page: Page, code: string | null) =>
  page.evaluate((c) => {
    window.__barcode = c;
  }, code);

/** Keeps a route's answer in flight until the returned function is called. */
function hold(api: MockApi, key: string): () => void {
  let release = () => {};
  api.holding.set(
    key,
    new Promise((resolve) => {
      release = () => {
        api.holding.delete(key);
        resolve();
      };
    }),
  );
  return () => release();
}

const product = (food_name = "Greek yogurt 2%", over: Partial<Schemas["ScanResult"]> = {}) =>
  ({
    food_name, brand: "Olympus", image_url: null, weight_g: 100, calories: 73, protein: 10, carbs: 4, fats: 2,
    fiber: 0, sugar: 4, sodium: 40, confidence_note: null, ingredients: [], ...over,
  }) as unknown as Schemas["ScanResult"];

test.describe("picking a photo", () => {
  test("only an image is taken; a photo survives a look at another tab, which offers a re-pick", async ({ page, api: _api }) => {
    await open(page);
    await page.locator("#scan-file-input").setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await expect(page.locator("#scan-preview")).toBeHidden();
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 400, 300));
    await expect(page.locator("#scan-preview")).toBeVisible();
    await page.locator("#scan-context").fill("half of it");
    await tab(page, "describe").click();
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await tab(page, "photo").click();
    await expect(page.locator("#scan-preview")).toBeVisible();
    await expect(page.locator("#photo-source-row")).toBeVisible();
    await expect(page.locator("#scan-context")).toHaveValue("half of it");
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 500, 300));
    await expect.poll(() => page.locator("#scan-preview").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(500);
  });

  test("a reopened sheet starts at the dropzone with nothing in it", async ({ page, api: _api }) => {
    await open(page);
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 400, 300));
    await expect(page.locator("#scan-preview")).toBeVisible();
    await page.locator("#scan-context").fill("half of it");
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await expect(sheet(page)).toBeHidden();
    // The photo's Blob is handed back at once, not at the next open.
    await expect(page.locator("#scan-preview")).not.toHaveAttribute("src", /blob:/);
    await openScan(page);
    await expect(page.locator("#photo-source-row")).toBeVisible();
    await expect(page.locator("#scan-preview")).toBeHidden();
    await expect(page.locator("#scan-context")).toHaveValue("");
    // Or picking the same photo again would not count as a change.
    await expect(page.locator("#scan-file-input")).toHaveValue("");
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
  });

  test.describe("on a laptop", () => {
    test.use({ hasTouch: false, isMobile: false });
    test("there is no camera button, and a photo can be dropped in", async ({ page, api: _api }) => {
      await open(page);
      await expect(page.locator("#dropzone-label")).toHaveText("Click to upload, or drag & drop a photo");
      await expect(page.locator("#open-photo-camera-btn")).toBeHidden();
      const drag = (type: string, withFile = false) =>
        page.locator("#dropzone").evaluate(
          async (zone, { type, withFile }) => {
            const data = new DataTransfer();
            if (withFile) {
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 64;
              const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r));
              data.items.add(new File([blob as Blob], "p.png", { type: "image/png" }));
            }
            const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data });
            zone.dispatchEvent(event);
            return event.defaultPrevented;
          },
          { type, withFile },
        );
      // Prevented, or the browser would not allow the drop at all.
      expect(await drag("dragover")).toBe(true);
      await expect(page.locator("#dropzone")).toHaveClass(/dropzone-active/);
      await drag("dragleave");
      await expect(page.locator("#dropzone")).not.toHaveClass(/dropzone-active/);
      await drag("dragenter");
      expect(await drag("drop", true)).toBe(true);
      await expect(page.locator("#scan-preview")).toBeVisible();
      await expect(page.locator("#dropzone")).not.toHaveClass(/dropzone-active/);
    });
  });
});

test.describe("while it waits", () => {
  test("a photo stays on screen under the scanning beam, with the caption moving through its stages", async ({ page, api }) => {
    const release = hold(api, "POST /scan");
    await open(page);
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 400, 300));
    await page.locator("#scan-analyze-btn").click();
    await expect(loading(page)).toBeVisible();
    await expect(upload(page)).toBeHidden();
    await expect(page.locator("#scan-loading-photo")).toHaveAttribute("src", /^blob:/);
    await expect(page.locator("#scan-loading-photo-wrap")).toBeVisible();
    await expect(page.locator("#scan-loading-spinner")).toBeHidden();
    await expect(page.locator(".scan-loading-skeleton")).toBeVisible();
    for (const [stage, text] of [["identify", "Identifying your food…"], ["portion", "Estimating portion size…"], ["macros", "Calculating macros…"], ["identify", "Identifying your food…"]] as const) {
      await expect(loading(page)).toHaveAttribute("data-analyzing-stage", stage);
      await expect(page.locator("#scan-loading-text")).toHaveText(text);
    }
    release();
    await expect(result(page)).toBeVisible();
    await expect(loading(page)).toBeHidden();
  });

  test("a description has no photo to show, only the spinner", async ({ page, api }) => {
    const release = hold(api, "POST /scan/describe");
    await open(page);
    // A photo picked on the other tab has nothing to do with this request.
    await page.locator("#scan-file-input").setInputFiles(await photo(page, 400, 300));
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-loading-spinner")).toBeVisible();
    await expect(page.locator("#scan-loading-photo-wrap")).toBeHidden();
    await expect(page.locator(".scan-loading-skeleton")).toBeVisible();
    release();
    await expect(result(page)).toBeVisible();
  });

  test("a barcode is a plain lookup: its own caption, no AI stages", async ({ page, api }) => {
    const release = hold(api, "GET /scan/barcode/5201234567890");
    api.barcodes["5201234567890"] = product();
    await open(page);
    await tab(page, "barcode").click();
    await setBarcode(page, "5201234567890");
    await expect(loading(page)).toBeVisible();
    await expect(page.locator("#scan-loading-text")).toHaveText("Looking up product…");
    await expect(page.locator(".scan-loading-skeleton")).toBeHidden();
    await expect(loading(page)).not.toHaveAttribute("data-analyzing-stage", /./);
    expect(await liveTracks(page)).toBe(0);
    release();
    await expect(result(page)).toBeVisible();
  });

  test("an error clears when the next try starts", async ({ page, api }) => {
    api.failWith.set("POST /scan/describe", { status: 500 });
    await open(page);
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-error")).toBeVisible();
    // And when another tab is tried.
    await tab(page, "photo").click();
    await expect(page.locator("#scan-error")).toBeHidden();
    await tab(page, "describe").click();
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-error")).toBeVisible();
    api.failWith.clear();
    await page.locator("#scan-analyze-btn").click();
    await expect(result(page)).toBeVisible();
    await expect(page.locator("#scan-error")).toHaveAttribute("hidden", "");
  });

  test("an answer that lands after the sheet was reopened does not take over the new scan", async ({ page, api }) => {
    const release = hold(api, "POST /scan/describe");
    await open(page);
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(loading(page)).toBeVisible();
    await back(page);
    await expect(sheet(page)).toBeHidden();
    await openScan(page);
    await expect(upload(page)).toBeVisible();
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/scan/describe"));
    release();
    await answered;
    await page.waitForTimeout(400);
    await expect(upload(page)).toBeVisible();
    await expect(result(page)).toBeHidden();
    // It was paid for, though: the same question is answered from the device.
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-cache-badge")).toBeVisible();
    expect(api.calls.filter((c) => c === "POST /scan/describe")).toHaveLength(1);
  });

  test("nor does a failure", async ({ page, api }) => {
    const release = hold(api, "POST /scan/describe");
    api.failWith.set("POST /scan/describe", { status: 500 });
    await open(page);
    await tab(page, "describe").click();
    await page.locator("#scan-describe-text").fill("eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(loading(page)).toBeVisible();
    await back(page);
    await expect(sheet(page)).toBeHidden();
    await openScan(page);
    release();
    await page.waitForTimeout(600);
    await expect(upload(page)).toBeVisible();
    await expect(page.locator("#scan-error")).toBeHidden();
  });
});

test.describe("the cameras", () => {
  for (const how of ["Cancel", "Back", "the backdrop", "another tab"]) {
    test(`the photo camera stops on ${how}`, async ({ page, api: _api }) => {
      await open(page);
      await page.locator("#open-photo-camera-btn").click();
      await expect(page.locator("#photo-camera-viewport")).toBeVisible();
      expect(await liveTracks(page)).toBe(1);
      if (how === "Cancel") await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
      else if (how === "Back") await back(page);
      else if (how === "the backdrop") await sheet(page).click({ position: { x: 5, y: 5 } });
      else await tab(page, "describe").click();
      await expect.poll(() => liveTracks(page)).toBe(0);
    });
  }

  for (const how of ["Cancel", "Back", "another tab", "its close button"]) {
    test(`the barcode camera stops on ${how}`, async ({ page, api: _api }) => {
      await open(page);
      await tab(page, "barcode").click();
      await expect.poll(() => liveTracks(page)).toBe(1);
      if (how === "Cancel") await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
      else if (how === "Back") await back(page);
      else if (how === "another tab") await tab(page, "photo").click();
      else await page.locator("#scan-barcode-close-btn").click();
      await expect.poll(() => liveTracks(page)).toBe(0);
    });
  }

  test("a camera the phone stopped in the background comes back with the page", async ({ page, api: _api }) => {
    await open(page);
    const resume = () =>
      page.evaluate(() => {
        for (const s of window.__streams) for (const t of s.getTracks()) t.stop();
        document.dispatchEvent(new Event("visibilitychange"));
      });
    await page.locator("#open-photo-camera-btn").click();
    await expect(page.locator("#photo-camera-viewport")).toBeVisible();
    await resume();
    await expect.poll(() => page.evaluate(() => window.__streams.length)).toBe(2);
    await tab(page, "barcode").click();
    await expect.poll(() => page.evaluate(() => window.__streams.length)).toBe(3);
    await resume();
    await expect.poll(() => liveTracks(page)).toBe(1);
    await page.locator("#scan-barcode-close-btn").click();
    await page.locator("#scan-attach-btn").click();
    await expect.poll(() => page.evaluate(() => window.__streams.length)).toBe(5);
    await resume();
    await expect.poll(() => page.evaluate(() => window.__streams.length)).toBe(6);
    // Still the attach camera, on its own video.
    await expect.poll(() => page.locator("#attach-barcode-video").evaluate((v: HTMLVideoElement) => !!v.srcObject)).toBe(true);
    await expect(page.locator("#scan-attach-camera-stage")).toBeVisible();
  });

  for (const which of ["photo", "barcode"] as const) {
    test(`a ${which} camera allowed only after the sheet was closed never starts`, async ({ page, api: _api }) => {
      await open(page);
      await page.evaluate(() => {
        window.__cameraGate = new Promise((resolve) => {
          window.__openCameraGate = resolve;
        });
      });
      if (which === "photo") await page.locator("#open-photo-camera-btn").click();
      else await tab(page, "barcode").click();
      await back(page);
      await expect(sheet(page)).toBeHidden();
      await page.evaluate(() => window.__openCameraGate());
      await expect.poll(() => page.evaluate(() => window.__streams.length)).toBe(1);
      await expect.poll(() => liveTracks(page)).toBe(0);
    });
  }

  test("a code read just as the sheet closes is not looked up", async ({ page, api }) => {
    await open(page);
    await tab(page, "barcode").click();
    await expect.poll(() => liveTracks(page)).toBe(1);
    await page.evaluate(() => {
      // Closes the moment the code is confirmed, inside the "got it" flash.
      new MutationObserver((_m, o) => {
        if (!document.querySelector("#scan-barcode-mode .barcode-frame-success")) return;
        o.disconnect();
        history.back();
      }).observe(document.querySelector("#scan-barcode-mode") as Element, { subtree: true, attributes: true });
      window.__barcode = "5201234567890";
    });
    await expect(sheet(page)).toBeHidden();
    await page.waitForTimeout(600);
    expect(api.calls.filter((c) => c.startsWith("GET /scan/barcode"))).toHaveLength(0);
  });
});

test.describe("attached products", () => {
  async function attach(page: Page, code: string) {
    await setBarcode(page, null); // not the last one still in front of the camera
    await page.locator("#scan-attach-btn").click();
    await setBarcode(page, code);
    await expect(page.locator("#scan-attach-confirm-stage")).toBeVisible();
    await page.locator("#scan-attach-confirm-add-btn").click();
    await expect(upload(page)).toBeVisible();
  }

  test("three at most; each × takes its own away; a photo needs its photo all the same", async ({ page, api }) => {
    for (const [code, name] of [["1", "Bread"], ["2", "Ham"], ["3", "Cheese"]] as const) api.barcodes[code] = product(name);
    await open(page);
    for (const code of ["1", "2", "3"]) await attach(page, code);
    await expect(page.locator("#scan-attach-btn")).toBeDisabled();
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
    await page.locator(".attached-item-remove").nth(1).click();
    await expect(page.locator(".attached-item-chip")).toHaveText([/Bread/, /Cheese/]);
    await expect(page.locator("#scan-attach-btn")).toBeEnabled();
    await tab(page, "describe").click();
    await expect(page.locator("#scan-analyze-btn")).toBeEnabled();
    for (let i = 0; i < 2; i++) await page.locator(".attached-item-remove").first().click();
    await expect(page.locator("#scan-analyze-btn")).toBeDisabled();
  });

  test("the confirm card shows the product's brand and photo when it has them", async ({ page, api }) => {
    api.barcodes["1"] = product("Bread", { image_url: "/icons/icon-192.png" } as never);
    api.barcodes["2"] = product("Ham", { brand: null } as never);
    await open(page);
    await page.locator("#scan-attach-btn").click();
    await setBarcode(page, "1");
    await expect(page.locator("#scan-attach-confirm-brand")).toHaveText("Olympus");
    await expect(page.locator("#scan-attach-confirm-image")).toHaveAttribute("src", "/icons/icon-192.png");
    await page.locator("#scan-attach-confirm-weight").fill("250");
    await page.locator("#scan-attach-confirm-cancel-btn").click();
    await setBarcode(page, "2");
    await page.locator("#scan-attach-btn").click();
    await expect(page.locator("#scan-attach-confirm-name")).toHaveText("Ham");
    await expect(page.locator("#scan-attach-confirm-header")).toBeHidden();
    await expect(page.locator("#scan-attach-confirm-weight")).toHaveValue("100");
    // An empty weight is refused, with the reason.
    await page.locator("#scan-attach-confirm-weight").fill("");
    await page.locator("#scan-attach-confirm-add-btn").click();
    await expect(toast(page)).toContainText("Enter a weight");
    await expect(page.locator("#scan-attach-confirm-stage")).toBeVisible();
  });

  test("an unknown code leaves the attach camera looking for another", async ({ page, api }) => {
    api.barcodes["2"] = product("Ham");
    await open(page);
    await page.locator("#scan-attach-btn").click();
    await setBarcode(page, "1");
    await expect(page.locator("#scan-attach-camera-error")).toBeVisible();
    await setBarcode(page, "2");
    await expect(page.locator("#scan-attach-confirm-name")).toHaveText("Ham");
    await page.locator("#scan-attach-confirm-cancel-btn").click();
    await setBarcode(page, null);
    await page.locator("#scan-attach-btn").click();
    await expect(page.locator("#scan-attach-camera-error")).toBeHidden();
  });
});

test.describe("an ended day", () => {
  test("can still have a barcode added to a meal already logged", async ({ page, api }) => {
    api.day.ended = true;
    api.barcodes["1"] = product("Bread");
    api.logs = [
      {
        id: "l1", user_id: "u", food_name: "Soup", weight_g: 300, calories: 200, protein: 10, carbs: 20, fats: 8, fiber: 2, sugar: 0, sodium: 0,
        source: "manual", log_date: new Date().toISOString().slice(0, 10), logged_at: new Date().toISOString(), ingredients: null, workout_tag: "regular",
      } as never,
    ];
    await installDevices(page);
    await openApp(page);
    await page.locator("#log-list .journal-card-content").first().click();
    await page.locator('#manual-smart-tools [data-scan-mode="barcode"]').click();
    await expect(sheet(page)).toBeVisible();
    await setBarcode(page, "1");
    await expect(page.locator("#scan-result-name")).toHaveValue("Bread");
    await expect(page.locator("#scan-confirm-btn")).toHaveText("Add to entry");
  });
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("the sheet speaks Romanian, and follows a language change", async ({ page, api: _api }) => {
    await open(page);
    await expect(page.locator("#dropzone-label")).toHaveText("Apasă pentru a alege o poză");
    await expect(tab(page, "describe")).not.toHaveText("Describe");
    const ro = await page.locator("#scan-analyze-btn").textContent();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').click();
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons button").first().click(); // English
    await page.goBack();
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await openScan(page);
    await expect(page.locator("#dropzone-label")).toHaveText("Tap to choose a photo");
    await expect(page.locator("#scan-analyze-btn")).toHaveText("Analyze photo");
    expect(ro).not.toBe("Analyze photo");
  });
});
