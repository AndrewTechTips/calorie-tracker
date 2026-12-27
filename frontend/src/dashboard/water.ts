// Today's water: what the card shows, and adding or taking away a glass.
// No React, so src/main.ts can load it at boot;
// the view is WaterCard.tsx.
//
// src/data/appState.ts holds the day's water with the rest. render.ts hands
// it over on every paint (showWater), and changes made here go back to it
// through the host it registers.
import { api, isConnectivityError } from "../api/api";
import { currentQueueOwner, enqueueWrite, listQueuedWrites, removeQueuedWrite } from "../data/db";
import { animateItemRemoval } from "../components/motion";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import type { components } from "../api/schema";
import { PetHud } from "../coach/petModel";
import { waterWith, waterWithout } from "../data/undo";
import { t } from "../i18n";
import { playOneShot } from "./oneShot";
import { getLocale } from "../i18n/runtime";

export type WaterEntry = Pick<components["schemas"]["WaterLogResponse"], "id" | "amount_ml" | "logged_at"> & {
  /** Logged offline, not sent yet. */
  _pending?: boolean;
};
export interface Water {
  total_ml: number;
  target_ml: number;
  entries: WaterEntry[];
}

export const WATER_GLASS_ML = 250;
export const QUICK_AMOUNTS = [100, 250, 500, 750];
export const MAX_WATER_ENTRY_ML = 5000; // backend/models.py's WaterLogCreate
export const MAX_DAILY_WATER_ML = 10000; // backend/routers/water.py
/** .water-capsule's height in style.css. */
export const CAPSULE_HEIGHT = 112;

interface Host {
  get(): Water;
  set(next: Water): void;
  dayEnded(): boolean;
  /** The count of writes waiting for the network changed. */
  queueChanged(): void;
}
let host: Host;
export function initWater(h: Host): void {
  host = h;
}

// ------------------------------------------------------------ what is shown
let shown: Water = { total_ml: 0, target_ml: 0, entries: [] };
const listeners = new Set<() => void>();
export const getWater = () => shown;
export function subscribeWater(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function showWater(water: Water): void {
  if (water === shown) return;
  shown = water;
  for (const fn of listeners) fn();
}

/** The sheet with the day's glasses and the other amounts. */
let sheetOpen = false;
export const isWaterSheetOpen = () => sheetOpen;
export function setWaterSheet(open: boolean): void {
  sheetOpen = open;
  for (const fn of listeners) fn();
}

export interface Glass {
  fill: number;
  surfaceY: number;
  fall: number;
  waveReach: number;
}
/** The glass for a total: how full (%), where its surface is, how far a drop
 *  falls to it and how high the waves reach (px). The waves calm down as the
 *  rim gets close, or a glass at 90% looks full. */
export function glassFor(total: number, target: number): Glass {
  const fill = Math.min((total / (target || 1)) * 100, 100);
  const surfaceY = CAPSULE_HEIGHT * (1 - fill / 100);
  return { fill, surfaceY, fall: Math.max(surfaceY - 4, 4), waveReach: Math.min(12, surfaceY * 0.5) };
}

// --------------------------------------------------------- what it looks like
const el = (id: string) => document.getElementById(id);
/** Null until the card has been drawn; then every part of it is there. */
function play(id: string, className: string, instead?: string): void {
  const node = el(id);
  if (!node) return;
  if (instead) node.classList.remove(instead);
  playOneShot(node, className);
}

function splash(): void {
  play("water-capsule", "bump");
  play("water-splash", "pulse");
  play("water-splash-crown", "burst");
  play("water-droplet", "drop");
  const { total_ml, target_ml } = host.get();
  const over = total_ml > target_ml;
  const wave = over ? "disturbed-strong" : "disturbed";
  const otherWave = over ? "disturbed" : "disturbed-strong";
  play("water-wave-back", wave, otherWave);
  play("water-wave-front", wave, otherWave);
  // "instead": a shake still finishing from a refused glass just before.
  el("water-visual")?.classList.remove("overflow");
  if (over) play("water-visual", "pour");
}

// ------------------------------------------------------------------- changes
const isTemp = (e: Pick<WaterEntry, "id">) => e.id.startsWith("temp-");
const edit = (id: string, change: (e: WaterEntry) => WaterEntry) => {
  const water = host.get();
  host.set({ ...water, entries: water.entries.map((e) => (e.id === id ? change(e) : e)) });
};
const limitReached = () => t("toast.waterLimitReached", { max: MAX_DAILY_WATER_ML / 1000 });

// A glass can be deleted before the server has answered with its real id, or
// while it still waits in the offline queue.
const sentAs = new Map<string, string>();
const deleted = new Set<string>();
/** Glasses with a request out. */
const sending = new Set<string>();

async function deleteOnServer(id: string): Promise<void> {
  const sent = isTemp({ id }) ? sentAs.get(id) : id;
  if (sent) {
    await api.deleteWaterEntry(sent);
    return;
  }
  const queued = (await listQueuedWrites()).find((w: { tempId?: string }) => w.tempId === id);
  if (!queued) throw new Error(t("toast.couldNotDeleteEntryRestored"));
  await removeQueuedWrite(queued.id);
  host.queueChanged();
}

/** A glass sent (now, or from the offline queue) is on the server: its row
 *  takes its real id. If the day was reloaded meanwhile without it, it is
 *  added; if with it, there is one too many. */
export function waterSynced(tempId: string, saved: WaterEntry): void {
  sentAs.set(tempId, saved.id);
  if (deleted.has(tempId)) return;
  const water = host.get();
  if (water.entries.some((e) => e.id === saved.id)) host.set(waterWithout(water, tempId));
  else if (water.entries.some((e) => e.id === tempId)) edit(tempId, () => saved);
  else host.set(waterWith(water, saved));
}

/** The server's day, with what was added or taken off here since it was
 *  asked for, when the day was `before`. */
export function withLaterGlasses(loaded: Water, before: Water): Water {
  const had = new Set(before.entries.map((e) => e.id));
  // A temporary id from an earlier visit is not kept: that glass was sent
  // then, or is in the queue, which adds it.
  const later = host.get().entries.filter((e) => sending.has(e.id) || !had.has(e.id));
  let water = later.reduceRight((day, e) => waterWith(day, e), loaded);
  for (const id of deleted) water = waterWithout(water, sentAs.get(id) ?? id);
  return water;
}

/** A glass the server will not take. */
export function waterRefused(tempId: string): void {
  host.set(waterWithout(host.get(), tempId));
}

export async function addWater(amount: number): Promise<void> {
  const water = host.get();
  const ownerId = currentQueueOwner();
  vibrate(12);
  if (water.total_ml + amount > MAX_DAILY_WATER_ML) {
    play("water-visual", "overflow", "pour");
    showToast(limitReached(), "error");
    return;
  }
  const id = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  host.set({
    ...water,
    total_ml: water.total_ml + amount,
    entries: [{ id, amount_ml: amount, logged_at: new Date().toISOString() }, ...water.entries],
  });
  sending.add(id);
  splash();
  PetHud.pulseHydrate(amount);
  showToast(t("toast.waterLogged", { amount: amount.toLocaleString(getLocale()) }), "success");
  try {
    const saved = (await api.addWater(amount)) as WaterEntry;
    if (ownerId === currentQueueOwner()) waterSynced(id, saved);
  } catch (err) {
    if (isConnectivityError(err)) {
      const kept = enqueueWrite({ type: "addWater", payload: { amount }, tempId: id, ownerId });
      if (ownerId !== currentQueueOwner()) return; // signed out meanwhile
      edit(id, (e) => ({ ...e, _pending: true }));
      showToast(t("toast.queuedOffline"), "default");
      await kept;
      host.queueChanged();
      return;
    }
    if (ownerId !== currentQueueOwner()) return;
    waterRefused(id);
    // Quiet: Ollie must not go on remembering a glass that never landed, but
    // the user is reading an error.
    PetHud.pulseUndo({ kind: "hydrate", amountMl: amount }, { quiet: true });
    const { status, message } = err as { status?: number; message?: string };
    // A 409 is an ended day or the daily limit; the server's words for either
    // are English only.
    if (status === 409) showToast(host.dayEnded() ? t("day.loggingLockedToast") : limitReached(), "error");
    else showToast(message || t("toast.couldNotLogWaterReverted"), "error");
  } finally {
    sending.delete(id);
  }
}

export async function deleteWater(id: string): Promise<void> {
  const before = host.get().entries;
  const entry = before.find((e) => e.id === id);
  if (!entry) return;
  await animateItemRemoval("water-entries-list", id);
  vibrate(10);
  deleteWithUndo({
    removeNow: () => {
      deleted.add(id);
      host.set(waterWithout(host.get(), id));
      PetHud.pulseUndo({ kind: "hydrate", amountMl: entry.amount_ml });
    },
    restore: () => {
      deleted.delete(id);
      const sent = sentAs.get(id);
      host.set(waterWith(host.get(), sent ? { ...entry, id: sent, _pending: false } : entry, before));
    },
    callDelete: () => deleteOnServer(id),
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
}

/** Asks the server for today's glasses. An answer that predates a change
 *  made here meanwhile, or that cannot know about one still being sent, is
 *  dropped: it would take that glass off the screen. */
export async function refreshWater(): Promise<void> {
  const before = host.get();
  try {
    const fresh = (await api.getTodayWater()) as Water;
    if (host.get() === before && !before.entries.some(isTemp)) host.set(fresh);
  } catch {
    // What is shown stays.
  }
}
