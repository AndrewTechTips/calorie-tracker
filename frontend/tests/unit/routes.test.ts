// The route table (UPGRADE_PLAN.md 2.3): URL <-> screen, both directions.
import { describe, expect, test } from "vitest";
import {
  destinationFromParam,
  destinationFromUrl,
  hashForView,
  isRouteHash,
  syncedUrl,
  urlWithoutViewParam,
  VIEWS,
  viewFromHash,
} from "../../src/router/routes";

const at = (pathname: string, search = "", hash = "") => ({ pathname, search, hash });

describe("hash <-> view", () => {
  test("every view round-trips, and home has no hash", () => {
    for (const view of VIEWS) expect(viewFromHash(hashForView(view) || "#/")).toBe(view);
    expect(hashForView("dashboard")).toBe("");
    expect(hashForView("saved")).toBe("#/pantry");
  });

  test("unknown or foreign hashes are not views", () => {
    expect(viewFromHash("#/nope")).toBeNull();
    expect(viewFromHash("#access_token=abc&type=recovery")).toBeNull();
    expect(viewFromHash("#/TRAIN")).toBe("train");
    expect(viewFromHash("#/progress/extra")).toBe("progress");
  });
});

describe("?view= deep links", () => {
  test("the recap sheet, view ids and URL slugs are all accepted", () => {
    expect(destinationFromParam("weekly_recap")).toEqual({ kind: "sheet", sheet: "weekly_recap" });
    expect(destinationFromParam("train")).toEqual({ kind: "view", view: "train" });
    expect(destinationFromParam("pantry")).toEqual({ kind: "view", view: "saved" });
    expect(destinationFromParam("saved")).toEqual({ kind: "view", view: "saved" });
    expect(destinationFromParam("bogus")).toBeNull();
    expect(destinationFromParam(null)).toBeNull();
  });

  test("?view= wins over the hash", () => {
    expect(destinationFromUrl({ search: "?view=weekly_recap", hash: "#/train" })).toEqual({
      kind: "sheet",
      sheet: "weekly_recap",
    });
    expect(destinationFromUrl({ search: "", hash: "#/train" })).toEqual({ kind: "view", view: "train" });
    expect(destinationFromUrl({ search: "?view=bogus", hash: "" })).toBeNull();
  });

  test("stripping ?view= keeps every other part of the URL", () => {
    expect(urlWithoutViewParam(at("/app/", "?view=weekly_recap&x=1", "#/train"))).toBe("/app/?x=1#/train");
    expect(urlWithoutViewParam(at("/", "?view=train"))).toBe("/");
    expect(urlWithoutViewParam(at("/", "?x=1"))).toBeNull();
  });
});

describe("address bar sync", () => {
  test("writes the view's hash, or nothing when already right", () => {
    expect(syncedUrl(at("/", ""), "progress")).toBe("/#/progress");
    expect(syncedUrl(at("/", "?x=1", "#/progress"), "dashboard")).toBe("/?x=1");
    expect(syncedUrl(at("/", "", "#/progress"), "progress")).toBeNull();
    expect(syncedUrl(at("/", ""), "dashboard")).toBeNull();
    expect(syncedUrl(at("/", "", "#"), "dashboard")).toBeNull();
  });

  test("never touches a hash it does not own (Supabase auth redirects)", () => {
    expect(isRouteHash("#access_token=abc")).toBe(false);
    expect(syncedUrl(at("/", "", "#access_token=abc&refresh_token=def"), "dashboard")).toBeNull();
    expect(syncedUrl(at("/", "", "#error=access_denied"), "train")).toBeNull();
  });
});
