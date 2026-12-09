// The day picker as the legacy sheets create it (was js/logDayPicker.js's
// createLogDayPicker, same signature and methods). No React import: the
// model answers at once, the view mounts lazily into `root`.
import { createLogDayModel, type LogDayModel } from "./logDay";

export { isWithinLogWindow, LOG_WINDOW_DAYS } from "./logDay";

export interface LogDayPickerHandle {
  setDate(date: string | null, options?: { todayDate?: string | null; locked?: boolean }): void;
  getDate(): string | null;
  setVisible(visible: boolean): void;
  readonly model: LogDayModel;
}

const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);

/** `root` is an empty container in index.html. `onChange(dateOrNull)` fires
 *  only on a user's pick, never on setDate(): callers set the value
 *  themselves and already know what they set. */
export function createLogDayPicker(root: HTMLElement, { onChange }: { onChange?: (date: string | null) => void } = {}): LogDayPickerHandle {
  const model = createLogDayModel();
  root.classList.add("log-day-picker");
  // The container itself is not React's: its visibility and open state are
  // kept here, in step with the model.
  const sync = () => {
    const { open, visible } = model.getState();
    root.hidden = !visible;
    root.classList.toggle("open", open);
  };
  model.subscribe(sync);

  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    import("./mountLog")
      .then((m) => m.mountLogDay(root, { model, optionsId: `${root.id}-options`, onChange }))
      .catch((err) => {
        mounted = false;
        console.error("The day picker failed to load", err);
      });
  };
  whenIdle(mount);

  return {
    model,
    setDate(date, options) {
      model.setDate(date, options);
      mount();
    },
    getDate: () => model.getState().value,
    setVisible: (visible) => model.setVisible(visible),
  };
}
