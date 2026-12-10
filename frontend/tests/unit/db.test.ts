// @vitest-environment jsdom
// What is kept on this device, for how long, and whose it is.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setAccount } from "../../src/data/accountStorage";
import * as db from "../../src/data/db";
import { getHeroPhoto, purgeStalePhotos, putHeroPhoto, removeAllHeroPhotos } from "../../src/log/photoStore";
import { attachPhotoFromLog, clearAllSavedMealPhotos, reconcile, refreshSavedMealPhotos, savedMealPhotoUrl } from "../../src/pantry/savedMealPhotos";
import { clearAllSavedMealStats, loadSavedMealStats, logCountFor, recordSavedMealUse, unrecordSavedMealUse } from "../../src/pantry/savedMealStats";
import * as archive from "../../src/settings/pdfArchive";

const photo = (text = "x") => new Blob([text]);
const DAY = 24 * 60 * 60 * 1000;
let n = 0;
URL.createObjectURL = () => `blob:${++n}`;
URL.revokeObjectURL = vi.fn();

beforeEach(async () => {
  setAccount("alice");
  await Promise.all([db.clearRecentScans(), db.clearFoodNames(), db.clearAiResponses(), db.clearSavedMealStats(), db.clearSavedMealPhotos(), removeAllHeroPhotos()]);
  for (const { id } of await db.listPdfArchiveMeta()) await db.deletePdfArchiveRecord(id);
});
afterEach(() => {
  vi.restoreAllMocks();
});

test("a connection the browser closed is opened again", async () => {
  db.setQueueOwner("alice");
  // iOS does this under memory pressure; every later write used to fail.
  const real = IDBDatabase.prototype.transaction;
  let closed = true;
  vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, ...args) {
    if (closed) {
      closed = false;
      throw new DOMException("The database connection is closing.", "InvalidStateError");
    }
    return real.apply(this, args);
  });
  const opened = vi.spyOn(indexedDB, "open");
  const id = await db.enqueueWrite({ type: "addWater", payload: { amount: 250 } });
  expect(opened).toHaveBeenCalledOnce();
  expect(id).not.toBeNull();
  await db.removeQueuedWrite(id as number);
});

test("storage that will not work is nothing, not an error", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(() => {
    throw new Error("blocked");
  });
  db.setQueueOwner("alice");
  expect(await db.enqueueWrite({ type: "x", payload: {} })).toBeNull();
  expect(await db.listRecentScans()).toEqual([]);
  expect(await db.getHeroPhotoRecord("a")).toBeNull();
  expect(await putHeroPhoto("a", photo(), undefined)).toBe(false);
  await db.cacheFoodNames(["Ou"]);
});

test("a queued write can be changed while it waits; one already sent cannot come back", async () => {
  db.setQueueOwner("alice");
  const id = (await db.enqueueWrite({ type: "addWorkoutSet", payload: {}, sessionTempId: "temp" })) as number;
  await db.updateQueuedWrite(id, { sessionId: "real", sessionTempId: null });
  expect(await db.listQueuedWrites()).toMatchObject([{ id, sessionId: "real", sessionTempId: null, ownerId: "alice" }]);
  await db.removeQueuedWrite(id);
  await db.updateQueuedWrite(id, { sessionId: "again" });
  expect(await db.countQueuedWrites()).toBe(0);
});

test("the thirty newest scans are kept, the newest first", async () => {
  vi.spyOn(Date, "now").mockImplementation(() => ++n);
  for (let i = 0; i < 33; i++) await db.addRecentScan({ thumbnail: photo(), foodName: `f${i}`, calories: 1, logId: `log${i}` });
  const scans = await db.listRecentScans(100);
  expect(scans).toHaveLength(30);
  expect([scans[0]?.logId, scans[29]?.logId]).toEqual(["log32", "log3"]);
  expect(await db.listRecentScans(2)).toHaveLength(2);
  await db.deleteRecentScanByLogId("log32");
  expect((await db.listRecentScans())[0]?.logId).toBe("log31");
  expect(await db.getRecentScanBlobByLogId("log30")).not.toBeNull();
  expect(await db.getRecentScanBlobByLogId("log0")).toBeNull();
});

test("an AI answer is good for a day", async () => {
  const now = vi.spyOn(Date, "now");
  now.mockReturnValue(1000);
  await db.putCachedAiResponse("k", { calories: 5 });
  now.mockReturnValue(1000 + DAY);
  expect(await db.getCachedAiResponse("k")).toEqual({ calories: 5 });
  now.mockReturnValue(1001 + DAY);
  expect(await db.getCachedAiResponse("k")).toBeNull();
});

test("food names: one of each, whatever the case", async () => {
  await db.cacheFoodNames(["Ou", " ou ", "", "Pâine"]);
  expect((await db.getCachedFoodNames()).sort()).toEqual(["Pâine", "ou"]);
});

test("Discover's lists are per language, and an empty one is not kept", async () => {
  await db.cacheDiscoverList("recipes", "ro", [{ id: 1 }]);
  await db.cacheDiscoverList("recipes", "ro", []);
  expect(await db.getCachedDiscoverList("recipes", "ro")).toEqual([{ id: 1 }]);
  expect(await db.getCachedDiscoverList("recipes", "en")).toBeNull();
});

// The photo behind a thumbnail ------------------------------------------------

test("a photo with no file system to go in is kept in its row", async () => {
  expect(await putHeroPhoto("log1", photo(), "2026-12-10T08:00:00Z")).toBe(true);
  expect(await getHeroPhoto("log1")).not.toBeNull();
  expect(await getHeroPhoto("log2")).toBeNull();
});

test("nothing is kept on a device that is nearly full", async () => {
  vi.stubGlobal("navigator", { ...navigator, storage: { estimate: async () => ({ usage: 95, quota: 100 }) } });
  expect(await putHeroPhoto("log1", photo(), undefined)).toBe(false);
  vi.unstubAllGlobals();
});

test("a photo goes when its log does, a week after the meal", async () => {
  await putHeroPhoto("old", photo(), new Date(Date.now() - 8 * DAY));
  await putHeroPhoto("new", photo(), new Date(Date.now() - 6 * DAY));
  await purgeStalePhotos();
  expect(await getHeroPhoto("old")).toBeNull();
  expect(await getHeroPhoto("new")).not.toBeNull();
});

// Reports ---------------------------------------------------------------------

const report = (filename: string) => archive.archivePdfReport({ blob: photo("%PDF"), filename, days: 7, lang: "ro" });

test("another account never sees, opens or counts a report", async () => {
  const mine = await report("alice.pdf");
  expect((await archive.listArchivedReports()).map((r) => r.filename)).toEqual(["alice.pdf"]);
  setAccount("bob");
  expect(await archive.listArchivedReports()).toEqual([]);
  expect(await archive.getArchiveUsageSummary()).toMatchObject({ count: 0, totalBytes: 0 });
  expect(await archive.getArchivedReportFile(mine?.id as string)).toBeNull();
  await archive.deleteAllArchivedReports();
  setAccount("alice");
  expect(await archive.getArchivedReportFile(mine?.id as string)).not.toBeNull();
});

test("a report from before accounts were told apart still shows", async () => {
  await db.putPdfArchiveRecord({ id: "pdf-1", filename: "old.pdf", createdAt: 1, sizeBytes: 1, days: 7, lang: "en", engine: "idb", blob: photo() });
  expect(await archive.listArchivedReports()).toHaveLength(1);
  expect(await archive.getArchivedReportFile("pdf-1")).not.toBeNull();
});

test("the list comes without the files, and the oldest goes after twenty", async () => {
  vi.spyOn(Date, "now").mockImplementation(() => ++n);
  for (let i = 0; i < 22; i++) await report(`r${i}.pdf`);
  const list = await archive.listArchivedReports();
  expect(list).toHaveLength(20);
  expect([list[0]?.filename, list[19]?.filename]).toEqual(["r21.pdf", "r2.pdf"]);
  expect(list[0]).not.toHaveProperty("blob");
  await archive.deleteArchivedReport(list[0]?.id as string);
  expect(await archive.listArchivedReports()).toHaveLength(19);
});

test("signed out, a report that finishes late is not kept", async () => {
  setAccount(null);
  expect(await report("late.pdf")).toBeNull();
});

// The Pantry --------------------------------------------------------------------

test("a meal logged while the tally was still being read is counted", async () => {
  await clearAllSavedMealStats();
  await db.bumpSavedMealStat("b", { partIndex: 0, partCount: 3, monthKey: "2026-12", monthsKept: 3 });
  const loading = loadSavedMealStats();
  const logging = recordSavedMealUse("a");
  await Promise.all([loading, logging]);
  expect([logCountFor("a"), logCountFor("b")]).toEqual([1, 1]);
});

test("a tally read as its account signs out is not the next one's", async () => {
  await clearAllSavedMealStats();
  await db.bumpSavedMealStat("a", { partIndex: 0, partCount: 3, monthKey: "2026-12", monthsKept: 3 });
  const loading = loadSavedMealStats();
  await Promise.all([loading, clearAllSavedMealStats()]);
  expect(logCountFor("a")).toBe(0);
});

test("the tally: counted, undone, and only three months of it", async () => {
  await clearAllSavedMealStats();
  for (const month of [8, 9, 10, 11]) await recordSavedMealUse("a", new Date(2026, month, 5, 8));
  expect(await db.getSavedMealStats()).toMatchObject([{ mealId: "a", count: 4, parts: [4, 0, 0], months: { "2026-10": 1, "2026-11": 1, "2026-12": 1 } }]);
  await unrecordSavedMealUse("a", new Date(2026, 11, 5, 8));
  expect(await db.getSavedMealStats()).toMatchObject([{ count: 3, parts: [3, 0, 0] }]);
  for (let i = 0; i < 3; i++) await unrecordSavedMealUse("a", new Date(2026, 10, 5, 8));
  expect(await db.getSavedMealStats()).toEqual([]);
});

test("a saved meal's photo: copied from its scan, gone with the meal or the account", async () => {
  await db.addRecentScan({ thumbnail: photo(), foodName: "f", calories: 1, logId: "log1" });
  expect(await attachPhotoFromLog("meal1", "log1")).toBe(true);
  expect(await attachPhotoFromLog("meal2", "no photo")).toBe(false);
  expect(savedMealPhotoUrl("meal1")).toBeTruthy();
  expect(await reconcile([])).toBe(0); // not known, rather than none
  expect(await reconcile(["meal2"])).toBe(1);
  expect(savedMealPhotoUrl("meal1")).toBeUndefined();
  await attachPhotoFromLog("meal1", "log1");
  await clearAllSavedMealPhotos();
  await refreshSavedMealPhotos();
  expect(savedMealPhotoUrl("meal1")).toBeUndefined();
});

test("photos read as another is being added are all there", async () => {
  await db.putSavedMealPhoto("m1", photo());
  await db.addRecentScan({ thumbnail: photo(), foodName: "f", calories: 1, logId: "log1" });
  await Promise.all([refreshSavedMealPhotos(), attachPhotoFromLog("m2", "log1")]);
  expect([savedMealPhotoUrl("m1"), savedMealPhotoUrl("m2")].every(Boolean)).toBe(true);
});
