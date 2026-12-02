// The pill-shaped segmented control (.pref-toggle-buttons) with its sliding
// thumb, as the legacy moveToggleThumb() drew it: the thumb takes the active
// button's measured width and offset, and its glow colour from the option's
// `thumbVar`. A ResizeObserver re-measures whenever the buttons change size,
// which covers what the legacy code chased by hand: the sheet becoming
// visible (0 → real width), a rotation, and a language switch that changes
// the labels' widths.
import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface SegmentedOption<V extends string> {
  value: V;
  label: ReactNode;
  /** Accessible name when the label is visually hidden (icon-only groups). */
  ariaLabel?: string;
  /** Tooltip, where the label is a short form of a longer name. */
  title?: string;
  /** CSS custom property holding the thumb's RGB triplet, e.g. "--c-carbs-rgb". */
  thumbVar?: string;
  /** Extra attributes kept for styling and tests (data-lang, data-theme-choice). */
  data?: Record<string, string>;
}

export function SegmentedToggle<V extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: V;
  options: readonly SegmentedOption<V>[];
  onChange: (value: V) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: value moves .active, so the thumb is placed again
  useLayoutEffect(() => {
    const box = container.current;
    const pill = thumb.current;
    if (!box || !pill) return;
    const place = () => {
      const active = box.querySelector<HTMLElement>(".pref-toggle-btn.active");
      if (!active || active.offsetWidth === 0) return; // hidden: measured again once shown
      pill.style.width = `${active.offsetWidth}px`;
      pill.style.transform = `translateX(${active.offsetLeft}px)`;
      const thumbVar = active.dataset.thumbVar;
      if (thumbVar) pill.style.setProperty("--thumb-rgb", `var(${thumbVar})`);
      else pill.style.removeProperty("--thumb-rgb");
    };
    place();
    const observer = new ResizeObserver(place);
    for (const button of box.querySelectorAll(".pref-toggle-btn")) observer.observe(button);
    return () => observer.disconnect();
  }, [value]);

  return (
    <div className="pref-toggle-buttons" id={id} ref={container}>
      <span className="pref-toggle-thumb" aria-hidden="true" ref={thumb} />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "pref-toggle-btn active" : "pref-toggle-btn"}
          aria-pressed={option.value === value}
          aria-label={option.ariaLabel}
          title={option.title}
          data-thumb-var={option.thumbVar}
          {...Object.fromEntries(Object.entries(option.data ?? {}).map(([key, v]) => [`data-${key}`, v]))}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
