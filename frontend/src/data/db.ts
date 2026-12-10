// The app's one IndexedDB database (was js/db.js): the queue of writes made
// offline, the photos and reports kept on this device, and a few caches.
//
// Nothing here is ever required for the app to work: the server has the real
// data. So every function answers "nothing" (null, [], 0) when storage is
// missing, full or blocked, and none of them throws.

const DB_NAME = "ironlog-db";
const DB_VERSION = 8;

const SNAPSHOT = "dashboardSnapshot"; // retired, see clearDashboardSnapshot
const QUEUE = "writeQueue";
const FOOD_NAMES = "foodNames";
const RECENT_SCANS = "recentScans";
const DISCOVER = "discoverCache";
const HERO_PHOTOS = "heroPhotos";
const PDF_ARCHIVE = "pdfArchive";
const AI_ANSWERS = "aiResponseCache";
const SAVED_MEAL_STATS = "savedMealStats";
const SAVED_MEAL_PHOTOS = "savedMealPhotos";
const WORKOUT_SESSIONS = "workoutSessions"; // retired, see clearWorkoutSessionsCache

const RECENT_SCANS_LIMIT = 30;
const AI_ANSWERS_LIMIT = 30;
const AI_ANSWERS_TTL_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Opening it, and the two ways of using it
// ---------------------------------------------------------------------------
let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase): void {
  const add = (name: string, options?: IDBObjectStoreParameters, index?: string) => {
    if (db.objectStoreNames.contains(name)) return;
    const store = db.createObjectStore(name, options);
    if (index) store.createIndex(index, index);
  };
  add(SNAPSHOT);
  add(QUEUE, { keyPath: "id", autoIncrement: true });
  add(FOOD_NAMES, { keyPath: "key" }); // the name in lower case
  add(RECENT_SCANS, { keyPath: "id", autoIncrement: true }, "createdAt");
  add(DISCOVER); // "recipes:en", "workoutPlans:ro"
  add(HERO_PHOTOS, { keyPath: "logId" }, "loggedAt");
  add(PDF_ARCHIVE, { keyPath: "id" }, "createdAt");
  add(AI_ANSWERS, { keyPath: "key" }, "cachedAt");
  add(SAVED_MEAL_STATS, { keyPath: "mealId" });
  // A COPY of the scan's thumbnail: the scan's own row is pruned.
  add(SAVED_MEAL_PHOTOS, { keyPath: "mealId" });
  add(WORKOUT_SESSIONS);
}

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (!("indexedDB" in globalThis)) {
      reject(new Error("IndexedDB unsupported"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => {
      const db = req.result;
      const forget = () => {
        if (dbPromise === opening) dbPromise = null;
      };
      // A newer version in another tab waits until this one lets go.
      db.onversionchange = () => {
        db.close();
        forget();
      };
      // The browser closed it (iOS does, under memory pressure).
      db.onclose = forget;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn("[IndexedDB] Upgrade blocked by another open tab. Close it to continue.");
  });
  dbPromise = opening;
  opening.catch(() => {
    if (dbPromise === opening) dbPromise = null; // the next call tries again
  });
  return opening;
}

/** A transaction on one store. A connection the browser closed behind our
 *  back only says so here, by throwing: open it again, once. */
async function transaction(name: string, mode: IDBTransactionMode): Promise<IDBTransaction> {
  const db = await open();
  try {
    return db.transaction(name, mode);
  } catch {
    dbPromise = null;
    return (await open()).transaction(name, mode);
  }
}

/** Runs `work` in one transaction and resolves to its answer once the
 *  transaction is complete, so what was written is really on the disk. */
async function inStore<T>(name: string, mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  const tx = await transaction(name, mode);
  return new Promise<T>((resolve, reject) => {
    const answer = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(answer());
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}

const read = <T>(name: string, ask: (store: IDBObjectStore) => IDBRequest): Promise<T> =>
  inStore(name, "readonly", (store) => {
    const req = ask(store);
    return () => req.result as T;
  });

const write = (name: string, work: (store: IDBObjectStore) => unknown): Promise<void> =>
  inStore(name, "readwrite", (store) => {
    work(store);
    return () => undefined;
  });

/** `work`'s answer, or `otherwise` if this device will not store things. */
async function attempt<T>(what: string, otherwise: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    console.warn(`[IndexedDB] Could not ${what}`, err);
    return otherwise;
  }
}

function eachRow(req: IDBRequest<IDBCursorWithValue | null>, visit: (cursor: IDBCursorWithValue) => void): void {
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    visit(cursor);
    cursor.continue();
  };
}

/** Deletes all but the `limit` newest rows. */
const prune = (name: string, index: string, limit: number): Promise<void> =>
  write(name, (store) => {
    let seen = 0;
    eachRow(store.index(index).openCursor(null, "prev"), (cursor) => {
      seen += 1;
      if (seen > limit) store.delete(cursor.primaryKey);
    });
  });

const clearStore = (name: string): Promise<void> => attempt(`clear ${name}`, undefined, () => write(name, (store) => store.clear()));

// ---------------------------------------------------------------------------
// What earlier versions left behind, one copy for the whole device. Each
// account has its own now (src/data/persist.ts, src/train/sessionsStore.ts).
// ---------------------------------------------------------------------------
export const clearDashboardSnapshot = (): Promise<void> => clearStore(SNAPSHOT);
export const clearWorkoutSessionsCache = (): Promise<void> => clearStore(WORKOUT_SESSIONS);

// ---------------------------------------------------------------------------
// The offline queue: writes that never reached the server, sent in order by
// src/data/writeQueue.ts. It is one store for the whole device and a replay
// goes out with whoever is signed in, so each write says whose it is and only
// that account's are ever listed. Writes from before the stamp existed have
// no owner: they go to whichever account signs in first.
// ---------------------------------------------------------------------------
export interface QueuedWrite {
  id: number;
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: whatever was going to be posted
  payload: any;
  tempId: string;
  sessionId?: string | null;
  sessionTempId?: string | null;
  ownerId?: string;
  createdAt: number;
}
export type NewQueuedWrite = Pick<QueuedWrite, "type" | "payload"> & Partial<Omit<QueuedWrite, "id" | "ownerId">> & { ownerId?: string | null };

let queueOwner: string | null = null;

/** Set at sign-in (the user id) and cleared at sign-out (null). While no one
 *  is signed in, the queue lists as empty and nothing is replayed. */
export function setQueueOwner(userId: string | null | undefined): void {
  queueOwner = userId || null;
}

/** Whose a write made now is. One that only turns out to need the queue after
 *  its request failed must say so from before: by then someone else may have
 *  signed in. */
export const currentQueueOwner = (): string | null => queueOwner;

const isMine = (item: { ownerId?: string }): boolean => queueOwner !== null && (item.ownerId === undefined || item.ownerId === queueOwner);

/** Null if it could not be kept (no account to keep it for, no storage). */
export async function enqueueWrite(item: NewQueuedWrite): Promise<number | null> {
  const ownerId = item.ownerId ?? queueOwner;
  if (!ownerId) return null;
  return attempt("queue an offline write", null, () =>
    inStore(QUEUE, "readwrite", (store) => {
      const req = store.add({ ...item, ownerId, createdAt: Date.now() });
      return () => req.result as number;
    }),
  );
}

export const listQueuedWrites = (): Promise<QueuedWrite[]> =>
  attempt("read the offline queue", [], async () => (await read<QueuedWrite[]>(QUEUE, (s) => s.getAll())).filter(isMine));

export const removeQueuedWrite = (id: number): Promise<void> =>
  attempt(`clear queued write #${id}`, undefined, () => write(QUEUE, (s) => s.delete(id)));

/** Changes one that is still waiting: the sets of a workout begun offline get
 *  the workout's real id this way, so it survives a queue half sent. */
export const updateQueuedWrite = (id: number, patch: Partial<QueuedWrite>): Promise<void> =>
  attempt(`change queued write #${id}`, undefined, () =>
    write(QUEUE, (store) => {
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result) store.put({ ...req.result, ...patch });
      };
    }),
  );

export const countQueuedWrites = async (): Promise<number> => (await listQueuedWrites()).length;

// ---------------------------------------------------------------------------
// Food names seen here, so the suggestions work on an offline start. They are
// what someone eats: gone at sign-out.
// ---------------------------------------------------------------------------
export async function cacheFoodNames(names: readonly string[]): Promise<void> {
  const trimmed = names.map((name) => (name || "").trim()).filter(Boolean);
  if (!trimmed.length) return;
  await attempt("keep the food names", undefined, () =>
    write(FOOD_NAMES, (store) => {
      for (const name of trimmed) store.put({ key: name.toLowerCase(), name, lastUsed: Date.now() });
    }),
  );
}

export const getCachedFoodNames = (): Promise<string[]> =>
  attempt("read the food names", [], async () => (await read<{ name: string }[]>(FOOD_NAMES, (s) => s.getAll())).map((row) => row.name));

export const clearFoodNames = (): Promise<void> => clearStore(FOOD_NAMES);

// ---------------------------------------------------------------------------
// Recent scans: a thumbnail and a few facts for each (src/log/scanThumbs.ts).
// ---------------------------------------------------------------------------
export interface NewRecentScan {
  thumbnail: Blob;
  foodName: string;
  calories: number;
  logId: string | null;
}
export interface RecentScan extends NewRecentScan {
  id: number;
  createdAt: number;
}

export const addRecentScan = (entry: NewRecentScan): Promise<void> =>
  attempt("save a scan's thumbnail", undefined, async () => {
    await write(RECENT_SCANS, (store) => store.add({ ...entry, createdAt: Date.now() }));
    await prune(RECENT_SCANS, "createdAt", RECENT_SCANS_LIMIT);
  });

/** Newest first. */
export const listRecentScans = (limit: number = RECENT_SCANS_LIMIT): Promise<RecentScan[]> =>
  attempt("read the recent scans", [], async () => {
    const rows = await read<RecentScan[]>(RECENT_SCANS, (store) => store.index("createdAt").getAll());
    return rows.reverse().slice(0, limit);
  });

export async function deleteRecentScanByLogId(logId: string): Promise<void> {
  if (!logId) return;
  await attempt("remove a deleted log's thumbnail", undefined, () =>
    write(RECENT_SCANS, (store) => {
      eachRow(store.openCursor(), (cursor) => {
        if (cursor.value.logId === logId) store.delete(cursor.primaryKey);
      });
    }),
  );
}

export async function getRecentScanBlobByLogId(logId: string): Promise<Blob | null> {
  if (!logId) return null;
  return (await listRecentScans()).find((scan) => scan.logId === logId && scan.thumbnail)?.thumbnail ?? null;
}

/** Logs age out on the server without a word, so their thumbnails have to age
 *  out here. */
export const purgeRecentScansOlderThan = (cutoffMs: number): Promise<void> =>
  attempt("purge old thumbnails", undefined, () =>
    write(RECENT_SCANS, (store) => {
      eachRow(store.index("createdAt").openCursor(IDBKeyRange.upperBound(cutoffMs, true)), (cursor) => store.delete(cursor.primaryKey));
    }),
  );

export const clearRecentScans = (): Promise<void> => clearStore(RECENT_SCANS);

// ---------------------------------------------------------------------------
// Discover's recipes and plans, per language, to show at once on a return.
// ---------------------------------------------------------------------------
export async function cacheDiscoverList(type: string, language: string, items: readonly unknown[]): Promise<void> {
  if (!items?.length) return;
  await attempt(`keep Discover's ${type}`, undefined, () =>
    write(DISCOVER, (store) => store.put({ items, savedAt: Date.now() }, `${type}:${language}`)),
  );
}

export const getCachedDiscoverList = <T>(type: string, language: string): Promise<T[] | null> =>
  attempt(`read Discover's ${type}`, null, async () => (await read<{ items?: T[] } | undefined>(DISCOVER, (s) => s.get(`${type}:${language}`)))?.items ?? null);

// ---------------------------------------------------------------------------
// The full photo behind a Journal thumbnail (src/log/photoStore.ts). The
// image itself is in an OPFS file where there is one, else in the row.
// ---------------------------------------------------------------------------
export interface HeroPhoto {
  logId: string;
  /** When the food was eaten, not photographed: a log for a past day ages
   *  from that day. */
  loggedAt: number;
  engine: "opfs" | "idb";
  blob?: Blob;
}

/** False if it was not kept. */
export const putHeroPhotoRecord = (record: HeroPhoto): Promise<boolean> =>
  attempt(`save the photo of log ${record.logId}`, false, async () => {
    await write(HERO_PHOTOS, (store) => store.put(record));
    return true;
  });

export const getHeroPhotoRecord = (logId: string): Promise<HeroPhoto | null> =>
  attempt(`read the photo of log ${logId}`, null, async () => (await read<HeroPhoto | undefined>(HERO_PHOTOS, (s) => s.get(logId))) ?? null);

export const deleteHeroPhotoRecord = (logId: string): Promise<void> =>
  attempt(`remove the photo of log ${logId}`, undefined, () => write(HERO_PHOTOS, (s) => s.delete(logId)));

export const listHeroPhotoRecordsOlderThan = (cutoffMs: number): Promise<HeroPhoto[]> =>
  attempt("list old photos", [], () => read<HeroPhoto[]>(HERO_PHOTOS, (s) => s.index("loggedAt").getAll(IDBKeyRange.upperBound(cutoffMs, true))));

// ---------------------------------------------------------------------------
// Exported PDF reports (src/settings/pdfArchive.ts), kept like the photos.
// ---------------------------------------------------------------------------
export interface PdfReport {
  id: string;
  filename: string;
  createdAt: number;
  sizeBytes: number;
  days: number;
  lang: string;
  engine: "opfs" | "idb";
  /** Whose it is; none on the ones from before this was kept. */
  ownerId?: string;
}

/** False if it was not kept. */
export const putPdfArchiveRecord = (record: PdfReport & { blob?: Blob }): Promise<boolean> =>
  attempt(`save report ${record.id}`, false, async () => {
    await write(PDF_ARCHIVE, (store) => store.put(record));
    return true;
  });

export const getPdfArchiveRecord = (id: string): Promise<(PdfReport & { blob?: Blob }) | null> =>
  attempt(`read report ${id}`, null, async () => (await read<(PdfReport & { blob?: Blob }) | undefined>(PDF_ARCHIVE, (s) => s.get(id))) ?? null);

/** Newest first, without the files: one row at a time, so their bytes are
 *  never all in memory. */
export const listPdfArchiveMeta = (): Promise<PdfReport[]> =>
  attempt("list the reports", [], () =>
    inStore(PDF_ARCHIVE, "readonly", (store) => {
      const out: PdfReport[] = [];
      eachRow(store.index("createdAt").openCursor(null, "prev"), (cursor) => {
        const { blob: _blob, ...report } = cursor.value;
        out.push(report);
      });
      return () => out;
    }),
  );

export const deletePdfArchiveRecord = (id: string): Promise<void> =>
  attempt(`remove report ${id}`, undefined, () => write(PDF_ARCHIVE, (s) => s.delete(id)));

// ---------------------------------------------------------------------------
// AI answers, for a day (src/log/scanCacheKeys.ts): asking the same thing
// again costs nothing. An answer can draw on the account's own foods: gone at
// sign-out.
// ---------------------------------------------------------------------------
export const getCachedAiResponse = <T>(key: string): Promise<T | null> =>
  attempt("read a kept AI answer", null, async () => {
    const entry = await read<{ result: T; cachedAt: number } | undefined>(AI_ANSWERS, (s) => s.get(key));
    if (!entry) return null;
    if (Date.now() - entry.cachedAt <= AI_ANSWERS_TTL_MS) return entry.result;
    void attempt("drop an old AI answer", undefined, () => write(AI_ANSWERS, (s) => s.delete(key)));
    return null;
  });

export const putCachedAiResponse = (key: string, result: unknown): Promise<void> =>
  attempt("keep an AI answer", undefined, async () => {
    await write(AI_ANSWERS, (store) => store.put({ key, result, cachedAt: Date.now() }));
    await prune(AI_ANSWERS, "cachedAt", AI_ANSWERS_LIMIT);
  });

export const clearAiResponses = (): Promise<void> => clearStore(AI_ANSWERS);

// ---------------------------------------------------------------------------
// The Pantry: how often each saved meal is logged, and its photo
// (src/pantry/savedMealStats.ts, savedMealPhotos.ts).
// ---------------------------------------------------------------------------
export interface SavedMealStat {
  mealId: string;
  count: number;
  lastLoggedAt: number;
  /** Times logged in the morning, at midday and in the evening. */
  parts: number[];
  /** Times logged in each month, "2026-09". */
  months: Record<string, number>;
}

export const getSavedMealStats = (): Promise<SavedMealStat[]> =>
  attempt("read the saved meals' tally", [], () => read<SavedMealStat[]>(SAVED_MEAL_STATS, (s) => s.getAll()));

/** Adds one, in a single transaction so two quick logs cannot lose one. */
export async function bumpSavedMealStat(
  mealId: string,
  { partIndex, partCount, monthKey, monthsKept }: { partIndex: number; partCount: number; monthKey: string; monthsKept: number },
): Promise<void> {
  if (!mealId) return;
  await attempt("count a saved meal's use", undefined, () =>
    write(SAVED_MEAL_STATS, (store) => {
      const req = store.get(mealId);
      req.onsuccess = () => {
        const old = req.result as Partial<SavedMealStat> | undefined;
        const parts = Array.from({ length: partCount }, (_, i) => (Number(old?.parts?.[i]) || 0) + (i === partIndex ? 1 : 0));
        const months = { ...old?.months };
        months[monthKey] = (Number(months[monthKey]) || 0) + 1;
        // "2026-09" sorts after "2026-08".
        const kept = Object.entries(months).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, monthsKept);
        const row: SavedMealStat = { mealId, count: (Number(old?.count) || 0) + 1, lastLoggedAt: Date.now(), parts, months: Object.fromEntries(kept) };
        store.put(row);
      };
    }),
  );
}

export const putSavedMealStat = (row: SavedMealStat): Promise<void> =>
  attempt("write a saved meal's tally", undefined, () => write(SAVED_MEAL_STATS, (s) => s.put(row)));

export async function deleteSavedMealStat(mealId: string): Promise<void> {
  if (!mealId) return;
  await attempt("drop a saved meal's tally", undefined, () => write(SAVED_MEAL_STATS, (s) => s.delete(mealId)));
}

export const clearSavedMealStats = (): Promise<void> => clearStore(SAVED_MEAL_STATS);

export interface SavedMealPhoto {
  mealId: string;
  thumbnail: Blob;
  createdAt: number;
}

export const putSavedMealPhoto = (mealId: string, thumbnail: Blob): Promise<boolean> =>
  attempt("store a saved meal's photo", false, async () => {
    await write(SAVED_MEAL_PHOTOS, (store) => store.put({ mealId, thumbnail, createdAt: Date.now() }));
    return true;
  });

export const getSavedMealPhotos = (): Promise<SavedMealPhoto[]> =>
  attempt("read the saved meals' photos", [], () => read<SavedMealPhoto[]>(SAVED_MEAL_PHOTOS, (s) => s.getAll()));

export async function deleteSavedMealPhoto(mealId: string): Promise<void> {
  if (!mealId) return;
  await attempt("delete a saved meal's photo", undefined, () => write(SAVED_MEAL_PHOTOS, (s) => s.delete(mealId)));
}

export const clearSavedMealPhotos = (): Promise<void> => clearStore(SAVED_MEAL_PHOTOS);
