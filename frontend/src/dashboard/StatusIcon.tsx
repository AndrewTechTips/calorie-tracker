// One icon per kind of thing the status line says: a goal hit is a trophy,
// a day with room left a flame, an even day a leaf, going over a warning.
import type { ReactNode } from "react";
import type { StatusIcon as Name } from "./calorieStatus";

const line = { stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" } as const;
const ICONS: Record<Name, ReactNode> = {
  info: (
    <>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 8v5M12 15.9v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v4a4 4 0 01-8 0V4z" {...line} />
      <path d="M8 5H5a3 3 0 003 3M16 5h3a3 3 0 01-3 3M10 14v3M14 14v3M8 20h8" {...line} strokeWidth={1.5} strokeLinecap="round" />
    </>
  ),
  flame: <path d="M12 3s-5 5.5-5 9.5a5 5 0 0010 0c0-1.5-.7-2.8-1.5-3.8.2 1-.2 2-1 2.3C15 9 14 6.5 12 3z" {...line} strokeWidth={1.5} />,
  leaf: (
    <>
      <path d="M5 19c8 0 14-6 14-14-8 0-14 6-14 14z" {...line} />
      <path d="M5 19c3-3 6-6 9-11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  plate: (
    <>
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5L22 20H2L12 3.5z" {...line} />
      <path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
};

export function StatusIcon({ name }: { name: Name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
