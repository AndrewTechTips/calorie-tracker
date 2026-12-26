// The grove Ollie lives in, behind him in his sheet: drawn once, in the
// colours of the hour (sky.ts), with snow in winter. Colours and what floats in
// the air are css/screens.css's, by data-sky and data-snow.
import { type CSSProperties, memo, type RefObject, useEffect, useState } from "react";
import { type Heavens, heavensAt } from "./sky";

const at = (k: number) => Math.round(k);

/** A fir standing on y = 0, `tiers` skirts, each wider than the one above, and
 *  the snow that would lie on them. */
function fir(x: number, height: number, width: number, tiers: number): { shape: string; snow: string } {
  const left: string[] = [];
  const right: string[] = [];
  let snow = "";
  for (let i = 0; i < tiers; i++) {
    const from = height * (i / (tiers + 0.45) - 1);
    const to = height * ((i + 1.45) / (tiers + 0.45) - 1);
    const wide = (width / 2) * ((i + 1) / tiers) ** 0.8;
    const waist = i ? wide * 0.42 : 0;
    // The hem hangs lower in the middle.
    left.push(`${at(x - waist)},${at(from)}`, `${at(x - wide)},${at(to)}`, `${at(x - wide * 0.5)},${at(to + height * 0.025)}`);
    right.unshift(`${at(x + wide * 0.5)},${at(to + height * 0.025)}`, `${at(x + wide)},${at(to)}`, `${at(x + waist)},${at(from)}`);
    const on = (k: number, across: number) => `${at(x + across * (waist + (wide - waist) * k))},${at(from + (to - from) * k)}`;
    snow += `M${on(0, -1)}L${on(0.6, -1)}L${on(0.34, -0.55)}L${on(0.5, -0.2)}L${on(0.27, 0.1)}L${on(0.4, 0.42)}L${on(0.2, 0.7)}L${on(0.34, 1)}L${on(0, 1)}Z`;
  }
  return { shape: `M${left.join("L")}L${right.join("L")}Z`, snow };
}

/** The same grove every time: no chance in it, only uneven numbers. */
const uneven = (i: number, by: number) => Math.sin(i * 12.9898 + by * 78.233) * 0.5 + Math.sin(i * 4.1 + by) * 0.5;

function row(count: number, by: number, tree: (along: number, uneven: number) => { height: number; width: number; tiers: number }) {
  let shape = "";
  let snow = "";
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) / count;
    const { height, width, tiers } = tree(along, uneven(i, by));
    const one = fir(along * 960 - 30 + uneven(i, by + 3) * 20, height, width, tiers);
    shape += one.shape;
    snow += one.snow;
  }
  return { shape, snow };
}

const FAR = row(17, 1, (_, u) => ({ height: 330 + 46 * u, width: 104 + 14 * u, tiers: 4 }));
const MIDDLE = row(9, 2, (_, u) => ({ height: 330 + 84 * u, width: 176 + 26 * u, tiers: 4 }));
// They frame him: tall at the edges, low where he stands.
const NEAR = row(8, 5, (along, u) => {
  const edge = Math.min(1, Math.abs(along - 0.5) * 2.3) ** 1.6;
  return { height: 120 + 500 * edge + 34 * u, width: 120 + 170 * edge, tiers: edge > 0.4 ? 5 : 3 };
});
const STARS = Array.from({ length: 46 }, (_, i) => ({ x: 450 + 470 * uneven(i, 9), y: 430 + 420 * uneven(i, 11), r: 1.5 + 0.9 * uneven(i, 13), o: 0.62 + 0.3 * uneven(i, 17) }));
const CLOUD = "M22,58C8,58 2,49 5,40C8,31 18,28 27,30C30,14 46,6 61,12C69,2 92,2 100,17C113,12 129,20 129,33C143,31 152,40 149,49C147,55 142,58 134,58Z";

const Cloud = () => (
  <svg className="grove-cloud" viewBox="0 0 154 62" aria-hidden="true">
    <path d={CLOUD} />
  </svg>
);

/** The ground he stands on, and the firs behind it. It moves with his feet
 *  (--floor, ollie3d.ts), so that he never floats. */
const Land = memo(function Land() {
  return (
    <div className="grove-land">
      <svg className="grove-trees" viewBox="0 -640 900 700" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="grove-mist" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="grove-mist-top" />
            <stop offset="1" className="grove-mist" />
          </linearGradient>
        </defs>
        <g className="grove-far" transform="translate(0 -58)">
          <path d={FAR.shape} />
          <path className="grove-snow" d={FAR.snow} />
        </g>
        <rect y="-330" width="900" height="390" fill="url(#grove-mist)" />
        <g className="grove-middle" transform="translate(0 -24)">
          <path d={MIDDLE.shape} />
          <path className="grove-snow" d={MIDDLE.snow} />
        </g>
        <rect y="-230" width="900" height="290" fill="url(#grove-mist)" />
        <g className="grove-near" transform="translate(0 22)">
          <path d={NEAR.shape} />
          <path className="grove-snow" d={NEAR.snow} />
        </g>
      </svg>
      <div className="grove-ground" />
    </div>
  );
});

/** The hour, looked at again whenever his sheet is opened or the app is come
 *  back to: not a clock that ticks. */
function useHeavens(): Heavens {
  const [heavens, set] = useState(() => heavensAt(new Date()));
  useEffect(() => {
    const look = () => {
      const now = heavensAt(new Date());
      set((was) => ((Object.keys(now) as (keyof Heavens)[]).some((key) => now[key] !== was[key]) ? now : was));
    };
    const sheet = document.getElementById("ai-coach-sheet");
    const opened = new MutationObserver(() => !sheet?.hidden && look());
    if (sheet) opened.observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
    document.addEventListener("visibilitychange", look);
    return () => {
      opened.disconnect();
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return heavens;
}

export function Grove({ ref }: { ref: RefObject<HTMLDivElement | null> }) {
  const { sky, snow, x, y } = useHeavens();
  return (
    <div className="ollie-ambient-bg" id="ollie-ambient-bg" ref={ref} aria-hidden="true" data-sky={sky} data-snow={snow || undefined}>
      {sky !== "day" && (
        <svg className="grove-stars" viewBox="0 0 900 900" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
          {STARS.map(({ x, y, r, o }) => (
            <circle key={`${x}`} cx={x.toFixed(0)} cy={y.toFixed(0)} r={r.toFixed(1)} opacity={o.toFixed(2)} />
          ))}
        </svg>
      )}
      {sky === "night" && <span className="grove-comet" />}
      <span className="grove-orb" style={{ left: `${x.toFixed(1)}%`, "--orb-y": `${y.toFixed(1)}%` } as CSSProperties} />
      {sky !== "night" && (
        <>
          <Cloud />
          <Cloud />
        </>
      )}
      <Land />
      <div className="ollie-ambient-particles">
        {Array.from({ length: snow ? 22 : 12 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: all alike, placed by :nth-child
          <span key={i} />
        ))}
      </div>
      <div className="ollie-ambient-vignette" />
    </div>
  );
}
