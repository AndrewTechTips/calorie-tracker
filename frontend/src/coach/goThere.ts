// Where the button under one of Ollie's answers goes. It only opens a screen:
// it never logs, changes or deletes anything.
import { closeSheet } from "../components/sheets";
import { setWaterSheet } from "../dashboard/water";
import { shellHost } from "../shell/shellHost";
import { switchView } from "../shell/views";
import { loadProgress } from "../app/lazy";
import { couldNotOpen } from "../components/couldNotOpen";
import { thisVisit } from "../data/accountStorage";
import { openBentoDetail } from "../progress/bentoHooks";
import { withTrain } from "../train/lazy";
import { PetController } from "./ollie3d";
import { setWardrobeOpen } from "./wardrobe";

export type Place =
  | "scan"
  | "journal"
  | "pantry"
  | "progress"
  | "weight"
  | "water"
  | "targets"
  | "fasting"
  | "train"
  | "routines"
  | "cardio"
  | "wardrobe"
  | "settings"
  | "settings-preferences"
  | "settings-app"
  | "settings-ai-limits"
  | "settings-data"
  | "settings-danger";

async function toWeight(): Promise<void> {
  const here = thisVisit();
  await switchView("progress");
  await loadProgress();
  if (here()) openBentoDetail("weight");
}

async function toJournal(): Promise<void> {
  await switchView("dashboard");
  document.getElementById("journal-root")?.scrollIntoView({ block: "start" });
}

const GO: Record<Exclude<Place, "wardrobe">, () => unknown> = {
  scan: () => shellHost.add("scan"),
  journal: toJournal,
  pantry: () => switchView("saved"),
  progress: () => switchView("progress"),
  weight: toWeight,
  water: () => setWaterSheet(true),
  targets: () => shellHost.openSettings("targets"),
  fasting: () => shellHost.openFasting(),
  train: () => switchView("train"),
  routines: async () => {
    await switchView("train");
    withTrain((m) => m.openRoutines(), couldNotOpen);
  },
  cardio: async () => {
    await switchView("train");
    withTrain((m) => m.openCardio(), couldNotOpen);
  },
  settings: () => shellHost.openSettings(),
  "settings-preferences": () => shellHost.openSettings("preferences"),
  "settings-app": () => shellHost.openSettings("app"),
  "settings-ai-limits": () => shellHost.openSettings("ai-limits"),
  "settings-data": () => shellHost.openSettings("data"),
  "settings-danger": () => shellHost.openSettings("danger"),
};

export function goThere(place: Place): void {
  if (place === "wardrobe") {
    PetController.dismissBubble(); // there he talks of clothes
    setWardrobeOpen(true);
    return;
  }
  // First, and in the same tap: the next sheet must not open under this one.
  closeSheet("ai-coach-sheet");
  void Promise.resolve(GO[place]()).catch(couldNotOpen);
}
