// Design-system primitives for React islands (UPGRADE_PLAN.md Phase 2.2).
//
// Each one renders the SAME markup and class names as its legacy counterpart
// in index.html, so it is styled by the same rules in css/style.css and
// inherits the authored light, dark and AMOLED themes for free. That is a
// deliberate migration-time choice: the token system is an asset, and a
// primitive that looked slightly different from the screen around it would
// be worse than one that reuses its CSS. When the legacy markup is gone
// (Phase 3.9) these rules move next to the components as CSS Modules.
// e2e/parity.spec.ts compares each primitive's computed styles with the
// real element in the built index.html, in every theme.
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { useRef } from "react";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- Button

export type ButtonVariant = "primary" | "ghost" | "water" | "danger";
const BUTTON_CLASS: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  ghost: "btn btn-ghost-sm",
  water: "btn btn-water",
  danger: "btn btn-danger-outline",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  block?: boolean;
  small?: boolean;
}

export function Button({ variant = "primary", block, small, className, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(BUTTON_CLASS[variant], block && "btn-block", small && "btn-sm", className)}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Chip

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  selected: boolean;
  onSelectedChange?: (next: boolean) => void;
}

/** A toggleable filter chip (the Discover filter chip's look). Announces its
 *  state with aria-pressed, which the legacy chips never did. */
export function Chip({ selected, onSelectedChange, className, onClick, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx("discover-chip", selected && "active", className)}
      onClick={(event) => {
        onClick?.(event);
        onSelectedChange?.(!selected);
      }}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------- Card

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** The stronger glass surface used by the dashboard's hero cards. */
  strong?: boolean;
  as?: "section" | "div" | "article";
}

export function Card({ strong, as: Tag = "section", className, ...rest }: CardProps) {
  return <Tag className={cx(strong ? "glass-strong" : "glass", className)} {...rest} />;
}

// ---------------------------------------------------------------- Ring

/** Matches r="88" in the legacy ring; ui.js uses the same constant. */
export const RING_RADIUS = 88;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Fraction of the ring to fill: clamped to [0, 1], 0 for a missing target. */
export function ringProgress(value: number, target: number): number {
  if (!(target > 0) || !(value > 0)) return 0;
  return Math.min(value / target, 1);
}

export interface RingProps {
  value: number;
  target: number;
  /** Shown in the middle of the ring (value, label, sub-line). */
  children?: ReactNode;
  label: string;
}

export function Ring({ value, target, children, label }: RingProps) {
  const over = target > 0 && value > target;
  const offset = RING_CIRCUMFERENCE * (1 - ringProgress(value, target));
  return (
    <div
      className={cx("ring-wrap", over && "over-target")}
      role="img"
      aria-label={label}
    >
      <svg className="ring ring-cal" viewBox="0 0 200 200" aria-hidden="true">
        <circle className="ring-track" cx="100" cy="100" r={RING_RADIUS} />
        <circle
          className="ring-fill"
          cx="100"
          cy="100"
          r={RING_RADIUS}
          style={{
            strokeDasharray: RING_CIRCUMFERENCE,
            strokeDashoffset: offset,
            stroke: over ? "var(--c-danger)" : "var(--c-calories)",
          }}
        />
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- MacroBar

export type MacroKey = "protein" | "carbs" | "fats" | "fiber";
/** Going over these is good news, not a warning (ui.js BONUS_OVERAGE_MACROS). */
const BONUS_MACROS = new Set<MacroKey>(["fiber"]);

export interface MacroBarProps {
  macro: MacroKey;
  label: string;
  current: number;
  target: number;
  unit?: string;
  /** Read out when over target, e.g. "12 g over". Translated by the caller. */
  overLabel?: string;
}

// Always rendered, shown with visibility only: the slot reserves its width
// so every row's figure lines up at the same right edge (see the
// .macro-warning rule in style.css).
function MacroWarning({ over, bonus, label }: { over: boolean; bonus: boolean; label?: string }) {
  return (
    <span
      className={cx("macro-warning", over && "is-visible", bonus && "macro-warning-bonus")}
      role="img"
      aria-label={over ? label : undefined}
      aria-hidden={over ? undefined : true}
    >
      {bonus ? (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5L22 20H2L12 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

export function macroFill(current: number, target: number): number {
  return Math.min(Math.max(current, 0) / (target || 1), 1);
}

export function MacroBar({ macro, label, current, target, unit = "g", overLabel }: MacroBarProps) {
  const over = target > 0 && current > target;
  const bonus = over && BONUS_MACROS.has(macro);
  return (
    <div className={cx("macro-row", over && !bonus && "over-target", bonus && "bonus-target")} data-macro={macro}>
      <div className="macro-row-top">
        <span className={`macro-dot dot-${macro}`} />
        <span className="macro-name">{label}</span>
        <span className="macro-figure mono">
          <span>{Math.round(current)}</span>
          <span className="dim">
            /<span>{Math.round(target)}</span>
            {unit}
          </span>
        </span>
        <MacroWarning over={over} bonus={bonus} label={overLabel} />
      </div>
      <div
        className="bar-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(target)}
        aria-valuenow={Math.round(current)}
      >
        <div className={`bar-fill fill-${macro}`} style={{ transform: `scaleX(${macroFill(current, target)})` }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- SegmentedControl

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
}

export interface SegmentedControlProps<V extends string> {
  options: SegmentOption<V>[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  className?: string;
}

/** The legacy `.pill-tabs` control, with what it lacked: tab roles,
 *  aria-selected, and arrow / Home / End keys that move the selection. */
export function SegmentedControl<V extends string>({ options, value, onChange, label, className }: SegmentedControlProps<V>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (index: number) => {
    const option = options[(index + options.length) % options.length];
    if (!option) return;
    onChange(option.value);
    buttons.current[options.indexOf(option)]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: options.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  };
  return (
    <div className={cx("pill-tabs", className)} role="tablist" aria-label={label}>
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={cx("pill-tab", active && "active")}
            data-type={option.value}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
