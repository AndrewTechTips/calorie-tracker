// The app's mark, drawn in place: no request, and sharp at any size.
import { useId } from "react";
import { LOGO_GROUND, LOGO_SHAPES } from "./logoShapes";

export function Logo({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={LOGO_GROUND[0]} />
          <stop offset="1" stopColor={LOGO_GROUND[1]} />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect width="512" height="512" rx="114" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <rect width="512" height="512" fill={`url(#${id}g)`} />
        {LOGO_SHAPES.map((shape, i) =>
          // biome-ignore-start lint/suspicious/noArrayIndexKey: a fixed drawing
          "path" in shape ? (
            <path key={i} d={shape.path} fill={shape.fill} />
          ) : (
            <ellipse key={i} cx={shape.x} cy={shape.y} rx={shape.rx} ry={shape.ry} fill={shape.fill} />
          ),
          // biome-ignore-end lint/suspicious/noArrayIndexKey: a fixed drawing
        )}
      </g>
    </svg>
  );
}
