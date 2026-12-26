// Ollie's small sounds: made here, note by note, so there is nothing to
// download. Off until asked for (his help panel), and then only what answers
// a touch or a tap: what he does by himself stays silent, and so does the app
// outside his sheet. The times are those of his movements (design/ollie/).
import { useSyncExternalStore } from "react";
import type { Clip } from "./ollie3d";

export type Sound = Clip | "present" | "shutter";

/** A choice about this phone, not about a person: it stays at sign-out. */
const KEY = "ironlog_ollie_sounds";
const LOUD = 0.5;
/** Later than this, a sound would answer nothing any more. */
const TOO_LATE_MS = 300;

let on = read();
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- the voice
interface Desk {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** When the movement began. */
  t0: number;
}

/** Up in `attack`, down by the end. */
function swell(ctx: BaseAudioContext, at: number, long: number, loud: number, attack: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(loud, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
  return gain;
}

function tone({ ctx, out, t0 }: Desk, at: number, long: number, [from, to = from, end = to]: number[], loud: number, { type = "sine" as OscillatorType, attack = 0.03, flutter = 0 } = {}): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  const start = t0 + at;
  osc.frequency.setValueAtTime(from as number, start);
  osc.frequency.exponentialRampToValueAtTime(to as number, start + long * 0.35);
  osc.frequency.exponentialRampToValueAtTime(end as number, start + long);
  const gain = swell(ctx, start, long, loud, attack);
  osc.connect(gain);
  if (!flutter) gain.connect(out);
  else {
    // After the swell, not in it: it must end in silence, or it clicks.
    const wings = ctx.createGain();
    const beat = ctx.createOscillator();
    const depth = ctx.createGain();
    wings.gain.value = 0.65;
    beat.frequency.value = flutter;
    depth.gain.value = 0.35;
    beat.connect(depth).connect(wings.gain);
    gain.connect(wings).connect(out);
    beat.start(start);
    beat.stop(start + long);
  }
  osc.start(start);
  osc.stop(start + long + 0.02);
}

/** Breath, a clap, a bite: noise through a narrow door. */
function puff({ ctx, out, t0 }: Desk, at: number, long: number, hz: number, loud: number, { q = 1, to = hz, attack = 0.004 } = {}): void {
  const noise = ctx.createBufferSource();
  const samples = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * long), ctx.sampleRate);
  const data = samples.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.buffer = samples;
  const door = ctx.createBiquadFilter();
  door.type = "bandpass";
  door.Q.value = q;
  const start = t0 + at;
  door.frequency.setValueAtTime(hz, start);
  door.frequency.exponentialRampToValueAtTime(to, start + long);
  noise.connect(door).connect(swell(ctx, start, long, loud, attack)).connect(out);
  noise.start(start);
}

/** "Hoo": round, a little breath in it, falling at its end. */
function hoo(desk: Desk, at: number, hz: number, long = 0.26, loud = 0.5): void {
  tone(desk, at, long, [hz * 0.88, hz, hz * 0.84], loud, { attack: 0.045 });
  tone(desk, at, long * 0.8, [hz * 1.76, hz * 2, hz * 1.7], loud * 0.16, { attack: 0.05 });
  puff(desk, at, long, hz * 2, loud * 0.12, { attack: 0.05 });
}
const purr = (desk: Desk, at: number, long: number) => {
  tone(desk, at, long, [262, 294, 247], 0.3, { attack: 0.18, flutter: 21 });
  tone(desk, at, long, [524, 588, 494], 0.04, { attack: 0.2, flutter: 21 });
};
const sparkle = (desk: Desk, at: number, notes: number[], loud = 0.2) => {
  notes.forEach((hz, i) => {
    tone(desk, at + i * 0.075, 0.5, [hz], loud, { attack: 0.006 });
    tone(desk, at + i * 0.075, 0.25, [hz * 2], loud * 0.3, { attack: 0.004 });
  });
};
const clap = (desk: Desk, at: number) => {
  puff(desk, at, 0.09, 1500, 1.6, { q: 0.8 });
  puff(desk, at + 0.006, 0.14, 750, 1, { q: 0.9 });
};
const five = (desk: Desk) => {
  clap(desk, 0.38);
  hoo(desk, 0.54, 440, 0.16);
  hoo(desk, 0.74, 587, 0.26);
};

const SCORE: Partial<Record<Sound, (desk: Desk) => void>> = {
  wave: (d) => {
    hoo(d, 0.5, 392, 0.2);
    hoo(d, 0.78, 494, 0.36);
  },
  react: (d) => tone(d, 0.14, 0.24, [330, 440, 660], 0.4),
  celebrate: (d) => {
    hoo(d, 0.28, 392, 0.18);
    hoo(d, 0.52, 494, 0.18);
    hoo(d, 0.98, 587, 0.4);
    sparkle(d, 0.98, [1175, 1480, 1760], 0.08);
  },
  flex: (d) => {
    hoo(d, 0.78, 247, 0.3, 0.6);
    hoo(d, 2.42, 294, 0.34, 0.6);
  },
  eat: (d) => {
    for (const at of [0.95, 1.5]) {
      puff(d, at, 0.07, 1900, 1.1, { q: 1.4 });
      puff(d, at + 0.05, 0.08, 1200, 0.8, { q: 1.4 });
    }
    for (const at of [1.76, 2.01, 2.26]) puff(d, at, 0.09, 520, 0.6, { q: 2 });
    hoo(d, 2.6, 392, 0.24);
  },
  drink: (d) => {
    for (const at of [0.98, 1.31, 1.64]) tone(d, at, 0.13, [210, 180, 430], 0.45, { attack: 0.02 });
    puff(d, 2.2, 0.42, 900, 0.3, { to: 500, attack: 0.08 });
  },
  cuddle: (d) => {
    purr(d, 0.1, 1.1);
    purr(d, 1.4, 1);
  },
  tickle: (d) => {
    for (let i = 0; i < 7; i++) hoo(d, 0.24 + i * 0.182, 560 + 70 * Math.sin(i * 1.7) - i * 12, 0.13, 0.4);
  },
  fiveL: five,
  fiveR: five,
  hug: (d) => {
    hoo(d, 0.62, 330, 0.5, 0.34);
    purr(d, 1.2, 1.2);
  },
  lift: (d) => {
    hoo(d, 0.4, 220, 0.2, 0.4);
    hoo(d, 1.2, 233, 0.2, 0.4);
    tone(d, 2.05, 0.6, [196, 233, 262], 0.3, { attack: 0.1, flutter: 13 });
    hoo(d, 2.82, 440, 0.3);
  },
  tug: (d) => {
    for (const at of [0.12, 0.9]) tone(d, at, 0.22, [620, 780, 1050], 0.12, { type: "triangle", attack: 0.05 });
    hoo(d, 1.6, 494, 0.3);
  },
  spin: (d) => {
    tone(d, 0.6, 1.15, [294, 587, 1175], 0.16, { attack: 0.2 });
    puff(d, 0.6, 1.1, 500, 0.4, { to: 1800, attack: 0.4 });
    hoo(d, 2.12, 494, 0.16);
    hoo(d, 2.32, 392, 0.3);
  },
  present: (d) => {
    puff(d, 0, 0.12, 2600, 0.6, { to: 1400 });
    sparkle(d, 0.08, [784, 988, 1175, 1568]);
  },
  shutter: (d) => {
    puff(d, 0, 0.03, 3200, 1.4, { q: 1.2 });
    puff(d, 0.07, 0.04, 2300, 1.2, { q: 1.2 });
  },
};

export function perform(sound: Sound, ctx: BaseAudioContext, out: AudioNode, t0 = ctx.currentTime + 0.01): void {
  SCORE[sound]?.({ ctx, out, t0 });
}

// --------------------------------------------------------------- the speaker
let speaker: AudioContext | null = null;
/** One sound at a time, like one movement at a time. */
let sounding: GainNode | null = null;
let sleep: ReturnType<typeof setTimeout> | undefined;
/** Longer than any of them; then the phone's audio may rest. */
const SLEEP_MS = 5000;

function hush(): void {
  if (!sounding || !speaker) return;
  const old = sounding;
  sounding = null;
  old.gain.setTargetAtTime(0, speaker.currentTime, 0.02);
  setTimeout(() => old.disconnect(), 200);
}

export async function play(sound: Sound): Promise<void> {
  if (!on) return;
  hush();
  if (!SCORE[sound] || document.getElementById("ai-coach-sheet")?.hidden !== false) return;
  try {
    if (!speaker) {
      // Beside their music, not over it, and quiet when the phone is on silent.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient";
      speaker = new AudioContext();
    }
    const ctx = speaker;
    clearTimeout(sleep);
    sleep = setTimeout(() => void ctx.suspend(), SLEEP_MS);
    const asked = performance.now();
    if (ctx.state !== "running") await ctx.resume();
    if (performance.now() - asked > TOO_LATE_MS) return;
    hush(); // another may have begun while this one waited
    const gain = ctx.createGain();
    gain.gain.value = LOUD;
    gain.connect(ctx.destination);
    sounding = gain;
    perform(sound, ctx, gain);
  } catch {
    /* no sound here: he moves without it */
  }
}

export function setSounds(next: boolean): void {
  if (!next) hush();
  on = next;
  try {
    localStorage.setItem(KEY, next ? "on" : "off");
  } catch {
    /* for this visit, then */
  }
  for (const tell of listeners) tell();
  // At once, so they hear what they said yes to.
  if (next) void play("wave");
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const useSounds = (): boolean => useSyncExternalStore(subscribe, () => on);
