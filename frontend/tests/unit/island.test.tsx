// @vitest-environment jsdom
// A React island reads the data the legacy app loaded, follows its edits,
// and its own writes reach the legacy side (UPGRADE_PLAN.md 2.1).
import { useQueryClient } from "@tanstack/react-query";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchBootSlice, onExternalUpdate, publishLegacyState, resetBridge } from "../../src/data/legacyBridge";
import { bootKeys, queryClient } from "../../src/data/queryClient";
import { mountIsland, useBootData } from "../../src/react/island";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Water {
  total_ml: number;
}

function WaterIsland() {
  const water = useBootData<Water>("water");
  const client = useQueryClient();
  return (
    <button type="button" onClick={() => client.setQueryData(bootKeys.water, { total_ml: (water?.total_ml ?? 0) + 250 })}>
      {water ? `${water.total_ml} ml` : "loading"}
    </button>
  );
}

let container: HTMLElement;
let unmount: (() => void) | undefined;
beforeEach(() => {
  queryClient.clear();
  resetBridge();
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(() => {
  act(() => unmount?.());
  container.remove();
});

const flushEvents = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));

test("shows the legacy-loaded slice without fetching, and follows legacy edits", async () => {
  const fetcher = vi.fn(async () => ({ total_ml: 500 }));
  await fetchBootSlice("water", fetcher);
  act(() => {
    unmount = mountIsland(container, WaterIsland, {});
  });
  expect(container.textContent).toBe("500 ml");

  publishLegacyState({ water: { total_ml: 750 } });
  await flushEvents();
  expect(container.textContent).toBe("750 ml");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a write from the island reaches the legacy side", async () => {
  await fetchBootSlice("water", async () => ({ total_ml: 500 }));
  const legacy = vi.fn();
  const stop = onExternalUpdate(legacy);
  act(() => {
    unmount = mountIsland(container, WaterIsland, {});
  });
  act(() => container.querySelector("button")?.click());
  await flushEvents();
  expect(container.textContent).toBe("750 ml");
  expect(legacy).toHaveBeenCalledWith("water", { total_ml: 750 });
  stop();
});

test("renders a placeholder while the legacy load has not finished", () => {
  act(() => {
    unmount = mountIsland(container, WaterIsland, {});
  });
  expect(container.textContent).toBe("loading");
});
