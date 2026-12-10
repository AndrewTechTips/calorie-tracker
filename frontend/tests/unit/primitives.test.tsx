// @vitest-environment jsdom
// Behaviour of the React design-system primitives (UPGRADE_PLAN.md 2.2).
// Their LOOK is checked against the real legacy elements in e2e/parity.spec.ts.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  Button,
  Card,
  Chip,
  SegmentedControl,
} from "../../src/components/primitives";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
function ChipHarness() {
  const [on, setOn] = useState(false);
  return (
    <Chip selected={on} onSelectedChange={setOn}>
      Vegan
    </Chip>
  );
}

function SegmentHarness({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState<"day" | "week" | "month">("week");
  return (
    <SegmentedControl
      label="Range"
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
      options={[
        { value: "day", label: "Day" },
        { value: "week", label: "Week" },
        { value: "month", label: "Month" },
      ]}
    />
  );
}

const render = (node: React.ReactNode) => act(() => root.render(node));
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector) as T;

describe("Button", () => {
  test("maps variants onto the legacy classes and never submits a form by accident", () => {
    render(
      <>
        <Button>Save</Button>
        <Button variant="water" small block>
          +250
        </Button>
      </>,
    );
    const [save, water] = container.querySelectorAll("button");
    expect(save?.className).toBe("btn btn-primary");
    expect(save?.type).toBe("button");
    expect(water?.className).toBe("btn btn-water btn-block btn-sm");
  });
});

describe("Chip", () => {
  test("toggles and announces its state", () => {
    render(<ChipHarness />);
    const chip = $("button");
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    act(() => chip.click());
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.classList.contains("active")).toBe(true);
  });
});

describe("Card", () => {
  test("uses the strong glass surface only when asked", () => {
    render(
      <>
        <Card>a</Card>
        <Card strong as="div">
          b
        </Card>
      </>,
    );
    expect($("section").className).toBe("glass");
    expect($("div").className).toBe("glass-strong");
  });
});

describe("SegmentedControl", () => {
  const tabs = () => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const selected = () => tabs().find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
  const key = (target: HTMLElement, k: string) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
    });

  test("one tab is selected and is the only one in the tab order", () => {
    render(<SegmentHarness />);
    expect(selected()).toBe("Week");
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    expect($('[role="tablist"]').getAttribute("aria-label")).toBe("Range");
  });

  test("click and arrow keys move the selection, wrapping at the ends", () => {
    const onChange = vi.fn();
    render(<SegmentHarness onChange={onChange} />);
    act(() => tabs()[0]?.click());
    expect(selected()).toBe("Day");
    key(tabs()[0] as HTMLElement, "ArrowLeft");
    expect(selected()).toBe("Month");
    expect(document.activeElement?.textContent).toBe("Month");
    key(tabs()[2] as HTMLElement, "ArrowRight");
    expect(selected()).toBe("Day");
    key(tabs()[0] as HTMLElement, "End");
    expect(selected()).toBe("Month");
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["day", "month", "day", "month"]);
  });
});
