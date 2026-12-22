// The design system's small parts: buttons, chips, tabs, fields.
//
// They use css/style.css's own classes, so the light, dark and AMOLED themes
// apply as authored, and match the few parts index.html still draws itself.
// e2e/parity.spec.ts compares computed styles, in every theme.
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
 *  state with aria-pressed, which a class alone does not. */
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

/** The `.pill-tabs` control: tab roles,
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
