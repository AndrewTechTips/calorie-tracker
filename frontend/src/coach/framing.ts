// Where the camera stands so that Ollie, his feet and a line over his head fit
// in what the hearts above and the questions below leave free, on any screen.
// The camera used to take one shot for all of them: on a small phone the chat
// hid his feet and his bubble was under the hearts.
//
// His measures are ollie.glb's, in metres, feet at 0 (design/ollie/).

/** The top of his head, between his ears, where a line hangs. */
export const HEAD_TOP = 1.46;
/** Both wings out, as he cheers. */
const WINGSPAN = 1.85;
/** Room for three lines of text over his head, in pixels. */
const BUBBLE_ROOM = 84;
/** However long the line, this much of him stays in sight. */
const LEAST_OF_HIM = 70;
/** Never smaller than this (pixels to a metre): with less room than that, his
 *  feet go behind the questions rather than he out of reach. */
const SMALLEST = 128;
const LARGEST = 300;

export interface Room {
  width: number;
  height: number;
  /** The first and last pixel that nothing covers, from the stage's top. */
  top: number;
  bottom: number;
  /** How tall the line he is saying is; 0 when he says nothing. */
  line?: number;
}

/** `fov`: the camera's vertical angle, in degrees. Both in metres. */
export function frameOllie({ width, height, top, bottom, line = 0 }: Room, fov: number): { distance: number; targetY: number } {
  const free = bottom - top;
  const scale = Math.min(LARGEST, Math.max(SMALLEST, Math.min(width / WINGSPAN, (free - BUBBLE_ROOM) / HEAD_TOP)));
  // On a tall screen he stands a little over the questions, not on them.
  const spare = Math.max(0, free - BUBBLE_ROOM - HEAD_TOP * scale);
  // A long answer on a small screen: he steps down, or its first lines would be
  // behind the hearts.
  const over = Math.max(BUBBLE_ROOM, Math.min(line + 14, free - LEAST_OF_HIM));
  const feet = Math.max(bottom - spare * 0.3, top + over + HEAD_TOP * scale);
  return {
    distance: height / scale / (2 * Math.tan((fov * Math.PI) / 360)),
    targetY: (feet - height / 2) / scale,
  };
}

/** What is free on the stage now, or null while the sheet is closed. */
export function roomOn(stage: HTMLElement): Room | null {
  const box = stage.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const hud = document.getElementById("ollie-pet-hud")?.getBoundingClientRect();
  const dock = document.getElementById("ai-coach-suggestions")?.getBoundingClientRect();
  const middle = box.left + box.width / 2;
  // On a wide screen the hearts are beside him, not over him.
  const over = hud?.height && hud.right > middle ? hud.bottom - box.top : 0;
  return {
    width: box.width,
    height: box.height,
    top: over + 8,
    bottom: (dock?.height ? dock.top - box.top : box.height) - 8,
    line: document.getElementById("ollie-speech-bubble")?.offsetHeight,
  };
}
