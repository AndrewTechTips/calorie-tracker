// The cardio sheet's machines and the formatting of a stored cardio row
// (UPGRADE_PLAN.md Phase 3.2c). Pure; moved from js/workouts/cardio.js and
// cardioList.js. The equations themselves stay in js/workouts/cardioMath.js,
// the hand-synced mirror of backend/services/cardio_service.py that
// tests/unit/parity.test.ts pins.
//
// MACHINE FIRST, because the machine decides which inputs exist: a treadmill
// is speed and incline, a bike is watts, a rower is a split. Adding one is a
// row here plus an entry in cardioMath.js's MACHINES.
import type { CoreKey } from "../i18n";

export type MachineId = "treadmill" | "stairmaster" | "bike" | "rower" | "elliptical" | "outdoor";

export interface MachineField {
  key: string;
  labelKey: CoreKey;
  suffix: string;
  step: number;
  min: number;
  max: number;
  default: number;
}

export interface Machine {
  id: MachineId;
  icon: string;
  labelKey: CoreKey;
  fields: MachineField[];
}

export const MACHINES: Machine[] = [
  {
    id: "treadmill",
    icon: "🏃",
    labelKey: "cardio.machineTreadmill",
    fields: [
      { key: "speed_kmh", labelKey: "cardio.fieldSpeed", suffix: "km/h", step: 0.5, min: 0, max: 30, default: 6 },
      { key: "incline_percent", labelKey: "cardio.fieldIncline", suffix: "%", step: 0.5, min: 0, max: 40, default: 0 },
    ],
  },
  {
    id: "stairmaster",
    icon: "🪜",
    labelKey: "cardio.machineStairmaster",
    fields: [{ key: "steps_per_min", labelKey: "cardio.fieldStepRate", suffix: "/min", step: 5, min: 0, max: 200, default: 60 }],
  },
  {
    id: "bike",
    icon: "🚴",
    labelKey: "cardio.machineBike",
    fields: [{ key: "watts", labelKey: "cardio.fieldWatts", suffix: "W", step: 5, min: 0, max: 600, default: 120 }],
  },
  {
    id: "rower",
    icon: "🚣",
    labelKey: "cardio.machineRower",
    // Seconds per 500 m, which is what a Concept2 shows. cardioMath converts.
    fields: [{ key: "split_seconds", labelKey: "cardio.fieldSplit", suffix: "s/500m", step: 1, min: 60, max: 300, default: 135 }],
  },
  {
    id: "elliptical",
    icon: "🏃",
    labelKey: "cardio.machineElliptical",
    fields: [{ key: "resistance", labelKey: "cardio.fieldResistance", suffix: "", step: 1, min: 1, max: 20, default: 10 }],
  },
  {
    id: "outdoor",
    icon: "🚶",
    labelKey: "cardio.machineOutdoor",
    fields: [{ key: "distance_km", labelKey: "cardio.fieldDistance", suffix: "km", step: 0.5, min: 0, max: 200, default: 5 }],
  },
];

export const DURATION_FIELD: MachineField = { key: "__duration", labelKey: "cardio.fieldDuration", suffix: "min", step: 1, min: 1, max: 600, default: 20 };
/** More segments than this is not an interval session, it is a typo loop. */
export const MAX_SEGMENTS = 20;

export function machineById(id: string | null | undefined): Machine {
  return MACHINES.find((m) => m.id === id) ?? (MACHINES[0] as Machine);
}

/** One segment as the form holds it: every input as the string the user
 *  typed, so a half-typed "6." is not rewritten to "6" under their cursor. */
export interface FormSegment {
  machine: string;
  params: Record<string, string>;
  duration: string;
}

export function blankSegment(machineId: string = "treadmill"): FormSegment {
  const machine = machineById(machineId);
  return {
    machine: machine.id,
    params: Object.fromEntries(machine.fields.map((f) => [f.key, String(f.default)])),
    duration: String(DURATION_FIELD.default),
  };
}

export interface StoredCardio {
  id: string;
  machine?: string | null;
  params?: Record<string, unknown> | null;
  duration_minutes?: number | null;
  calories_burned?: number | null;
  is_estimate?: boolean | null;
}

/** An edit starts from what was stored, including a key the machine's field
 *  list no longer has. */
export function segmentFromStored(entry: StoredCardio): FormSegment {
  return {
    machine: entry.machine || "treadmill",
    params: Object.fromEntries(Object.entries(entry.params || {}).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)])),
    duration: String(Number(entry.duration_minutes) || 0),
  };
}

const toNumberOrBlank = (v: string): number | "" => (v.trim() === "" || Number.isNaN(Number(v)) ? "" : Number(v));

/** What the API receives for one segment: numbers, and "" for a field left
 *  blank (the backend prices a blank as absent), exactly as before. */
export function segmentPayload(s: FormSegment) {
  return {
    machine: s.machine,
    params: Object.fromEntries(Object.entries(s.params).map(([k, v]) => [k, toNumberOrBlank(v)])),
    duration_minutes: Number(s.duration),
  };
}

export const hasDuration = (s: FormSegment) => Number(s.duration) > 0;

// --- A stored row, read back ------------------------------------------------

const MACHINE_LABEL_KEYS: Record<string, CoreKey> = Object.fromEntries(MACHINES.map((m) => [m.id, m.labelKey]));

/** The label key for a machine id, or null for free text the backend priced
 *  from its flat MET table (shown as typed). */
export function machineLabelKey(machine: string | null | undefined): CoreKey | null {
  return MACHINE_LABEL_KEYS[(machine || "").toLowerCase()] ?? null;
}

const PARAM_SUFFIX: Record<string, string> = {
  speed_kmh: "km/h",
  incline_percent: "%",
  steps_per_min: "/min",
  watts: "W",
  split_seconds: "s/500m",
  distance_km: "km",
};
// A reading with no unit needs its NAME instead: a bare "10" next to
// "6km/h · 8%" is the one entry a user cannot decode.
const PARAM_LABEL_KEYS: Record<string, CoreKey> = { resistance: "cardio.fieldResistance" };

/** The console readings as the user typed them: "6km/h · 8%". An unknown key
 *  is shown rather than dropped — a figure priced from something the UI
 *  cannot name is exactly what a user needs to see to correct it. */
export function paramsSummary(params: Record<string, unknown> | null | undefined, t: (key: CoreKey) => string): string {
  return Object.entries(params || {})
    .filter(([, v]) => v !== "" && v !== null && v !== undefined)
    .map(([k, v]) => {
      const labelKey = PARAM_LABEL_KEYS[k];
      return labelKey ? `${t(labelKey)} ${v}` : `${v}${PARAM_SUFFIX[k] ?? ""}`;
    })
    .join(" · ");
}
