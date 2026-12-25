// public/manifest.json: what the app's icon offers, and the photos it takes.
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { destinationFromUrl } from "../../src/router/routes";

const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"));

test("each shortcut leads somewhere, has a picture, and speaks both languages", () => {
  const at = manifest.shortcuts.map((s: { url: string }) => destinationFromUrl(new URL(s.url, "https://example.test/app/")));
  expect(at).toEqual([
    { kind: "sheet", sheet: "scan" },
    { kind: "sheet", sheet: "water" },
  ]);
  for (const shortcut of manifest.shortcuts) {
    for (const icon of shortcut.icons) expect(existsSync(`public/${icon.src}`)).toBe(true);
    expect(shortcut.name_localized.ro && shortcut.short_name_localized.ro).toBeTruthy();
  }
});

test("a shared photo is sent where the service worker waits, under the name it reads", () => {
  const worker = readFileSync("public/sw.js", "utf8");
  expect(manifest.share_target).toMatchObject({ action: "./share", method: "POST", params: { files: [{ name: "photo" }] } });
  expect(worker).toContain('new URL("share", worker.registration.scope)');
  expect(worker).toContain('.get("photo")');
  // The two ends of the same shelf.
  const app = readFileSync("src/log/sharedPhoto.ts", "utf8");
  for (const name of ['"ironlog-shared-v1"', '"shared-photo"']) {
    expect(worker).toContain(name);
    expect(app).toContain(name);
  }
});
