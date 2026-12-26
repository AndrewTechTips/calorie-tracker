// A picture of Ollie as he is dressed, in his grove at this hour, to send to
// somebody. Like the picture of the week (recap/shareImage.ts), it says
// nothing of whose he is: no numbers, no name but his.
//
// 1080 x 1350. He is taken from the 3D as it stands, the grove from its own
// elements (Grove.tsx, css/screens.css), so that it is always what is on screen.
import type { ModelViewerElement } from "./ollie3d";

const W = 1080;
const H = 1350;
/** Where he stands in it, and how big: pixels to a metre. */
const FLOOR = 1105;
const SCALE = 520;
/** What is taken around him, in metres: his wings out, a balloon, a tall hat. */
const SIDE = W / 2 / SCALE;
const OVER = 1.95;
const UNDER = 0.2;

type Taker = ModelViewerElement & { toBlob(options: { mimeType: string }): Promise<Blob> };
type Ctx = CanvasRenderingContext2D;

async function drawing(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** The firs with the hour's colours in them: a picture has no stylesheet. */
async function trees(svg: SVGSVGElement): Promise<HTMLImageElement> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [...svg.querySelectorAll("*")];
  const PAINT = ["fill", "stroke", "stroke-width", "stroke-linejoin", "opacity", "display", "stop-color", "stop-opacity"];
  [...copy.querySelectorAll("*")].forEach((to, i) => {
    const style = getComputedStyle(from[i] as Element);
    for (const name of PAINT) (to as SVGElement).style.setProperty(name, style.getPropertyValue(name));
  });
  const { width, height } = svg.viewBox.baseVal;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  return drawing(`data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
}

function circle(ctx: Ctx, x: number, y: number, r: number, stops: readonly (readonly [number, string])[]): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

async function grove(ctx: Ctx, place: HTMLElement): Promise<void> {
  const style = getComputedStyle(place);
  const color = (name: string) => style.getPropertyValue(name).trim();
  // "#120c26, #241d49 32%, ...": a stop each, the last at the end.
  const sky = ctx.createLinearGradient(0, 0, 0, H * 1.05);
  color("--sky")
    .split(",")
    .map((stop) => stop.trim().split(/\s+/))
    .forEach(([hue, at], i, all) => {
      sky.addColorStop(at ? Number.parseFloat(at) / 100 : i === all.length - 1 ? 1 : 0, hue as string);
    });
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const { sky: hour, snow } = place.dataset;
  const uneven = (i: number, by: number) => Math.abs(Math.sin(i * 12.9898 + by * 78.233) * 43758.5453) % 1;
  if (hour !== "day") {
    ctx.fillStyle = hour === "night" ? "rgba(246, 241, 255, 0.8)" : "rgba(246, 241, 255, 0.3)";
    for (let i = 0; i < 60; i++) {
      ctx.beginPath();
      ctx.arc(uneven(i, 1) * W, uneven(i, 2) * 760, 1.4 + 2 * uneven(i, 3), 0, 7);
      ctx.fill();
    }
  }
  const orb = { x: hour === "dawn" ? 170 : 900, y: hour === "dawn" || hour === "dusk" ? 520 : 210 };
  const r = Number.parseFloat(color("--orb-size")) * 1.15;
  circle(ctx, orb.x, orb.y, r * 3.1, [
    [0.3, color("--glow")],
    [1, "rgba(255, 255, 255, 0)"],
  ]);
  ctx.beginPath();
  ctx.arc(orb.x, orb.y, r, 0, 7);
  ctx.fillStyle = hour === "night" ? "#f4e9c8" : hour === "dusk" ? "#ffd384" : "#fff3c4";
  ctx.fill();

  const svg = place.querySelector<SVGSVGElement>(".grove-trees");
  if (svg) {
    const image = await trees(svg);
    const wide = W * 1.12;
    const tall = (wide * image.height) / image.width;
    ctx.drawImage(image, (W - wide) / 2, FLOOR - 40 - tall, wide, tall);
  }
  // The ground, lit where he stands.
  const land = ctx.createLinearGradient(0, FLOOR - 100, 0, H);
  land.addColorStop(0, color("--turf"));
  land.addColorStop(1, color("--ground"));
  ctx.beginPath();
  ctx.ellipse(W / 2, FLOOR + 900, W * 2, 1000, 0, 0, 7);
  ctx.fillStyle = land;
  ctx.fill();
  ctx.save();
  ctx.translate(W / 2, FLOOR);
  ctx.scale(1, 0.26);
  circle(ctx, 0, 0, 480, [
    [0, color("--pool")],
    [1, "rgba(255, 255, 255, 0)"],
  ]);
  ctx.restore();
  if (snow) {
    for (let i = 0; i < 90; i++) circle(ctx, uneven(i, 5) * W, uneven(i, 6) * FLOOR, 3 + 8 * uneven(i, 7), [[0.3, "rgba(255, 255, 255, 0.85)"], [1, "rgba(255, 255, 255, 0)"]]);
  }
}

export async function photograph(viewer: ModelViewerElement, place: HTMLElement): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d") as Ctx;
  // Him first: he does not hold his pose.
  const taken = await (viewer as Taker).toBlob({ mimeType: "image/png" });
  const address = URL.createObjectURL(taken);
  try {
    const [him] = await Promise.all([drawing(address), grove(ctx, place), document.fonts.load('700 10px "Space Grotesk"', "Ollie Iron Log")]);
    const target = viewer.getCameraTarget();
    // The picture's pixels to a metre, and where he stands in it.
    const metre = him.height / (2 * viewer.getCameraOrbit().radius * Math.tan((viewer.getFieldOfView() * Math.PI) / 360));
    const x = him.width / 2 - target.x * metre;
    const feet = him.height / 2 + target.y * metre;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(him, x - SIDE * metre, feet - OVER * metre, 2 * SIDE * metre, (OVER + UNDER) * metre, 0, FLOOR - OVER * SCALE, W, (OVER + UNDER) * SCALE);
  } finally {
    URL.revokeObjectURL(address);
  }
  const shade = ctx.createLinearGradient(0, H - 260, 0, H);
  shade.addColorStop(0, "rgba(6, 8, 14, 0)");
  shade.addColorStop(1, "rgba(6, 8, 14, 0.55)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, H - 260, W, 260);
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  ctx.font = '700 84px "Space Grotesk", sans-serif';
  ctx.fillText("Ollie", W / 2, H - 92);
  ctx.font = '600 32px "Space Grotesk", sans-serif';
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.fillText("Iron Log", W / 2, H - 42);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
  if (!blob) throw new Error("no picture");
  return new File([blob], "ollie.jpg", { type: "image/jpeg" });
}

/** The camera's flash, over him. */
export function flash(stage: HTMLElement): void {
  const light = document.createElement("div");
  light.className = "ollie-flash";
  light.addEventListener("animationend", () => light.remove());
  stage.append(light);
}
