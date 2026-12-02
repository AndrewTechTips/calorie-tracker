// Settings → App → Notifications (UPGRADE_PLAN.md Phase 3.1b), ported from
// index.html's markup and js/notifications.js's render functions. Same
// markup, ids and classes, so style.css styles it unchanged (the toggle
// switches are real checkboxes in .checkbox-row, and .reminder-detail-group
// still collapses off #reminder-mode-row[hidden]).
//
// It holds no state of its own beyond the brief "Saved" flash: everything
// comes from notifications.js's store, which also serves the sign-in device
// check, the dashboard toast and the onboarding's reminder step.
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getNotificationsSnapshot,
  reactivateThisDevice,
  sendTestNotification,
  setNotificationPreference,
  setPushEnabled,
  subscribeNotifications,
} from "../../js/notifications.js";
import { useT } from "../i18n";

export interface NotificationPreferences {
  push_enabled: boolean;
  daily_reminder_enabled: boolean;
  reminder_mode: "fixed" | "interval";
  daily_reminder_time: string;
  reminder_interval_hours: number;
  smart_nudges_enabled: boolean;
  weekly_recap_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
}

export type DeviceState = "ok" | "needs-action" | "blocked" | "unsupported";

export interface NotificationsSnapshot {
  preferences: NotificationPreferences;
  loaded: boolean;
  supported: boolean;
  pushBusy: boolean;
  deviceState: DeviceState;
  deviceCount: number | null;
  savedCount: number;
}

const read = getNotificationsSnapshot as () => NotificationsSnapshot;
const subscribe = subscribeNotifications as (listener: () => void) => () => void;

export function useNotifications(): NotificationsSnapshot {
  return useSyncExternalStore(subscribe, read, read);
}

type DeviceNoticeKey = "reminders.deviceNoticeBlocked" | "reminders.deviceNoticeOther" | "reminders.deviceNoticeNone";

/** Which notice this device needs, if any (null = none). */
export function deviceNoticeKey(state: NotificationsSnapshot): DeviceNoticeKey | null {
  if (!state.preferences.push_enabled) return null;
  if (state.deviceState === "blocked") return "reminders.deviceNoticeBlocked";
  if (state.deviceState !== "needs-action") return null;
  return state.deviceCount ? "reminders.deviceNoticeOther" : "reminders.deviceNoticeNone";
}

export const INTERVAL_HOURS = [1, 2, 3, 4, 6, 8, 12] as const;
const SAVED_VISIBLE_MS = 2000;

const BELL = "M12 3.5a5 5 0 00-5 5v3.2c0 .9-.3 1.8-.9 2.5L5 15.8h14l-1.1-1.6a4.1 4.1 0 01-.9-2.5V8.5a5 5 0 00-5-5z";

function BellIcon({ className, width = "1.6" }: { className?: string; width?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d={BELL} stroke="currentColor" strokeWidth={width} strokeLinejoin="round" />
      <path d="M10 19a2.2 2.2 0 004 0" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
    </svg>
  );
}

function Toggle({
  id,
  icon,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  icon: ReactNode;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="checkbox-row">
      <span className="checkbox-row-label">
        {icon}
        <span>{label}</span>
      </span>
      <input
        type="checkbox"
        id={id}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** "Saved", shown for a moment after each confirmed save (never on mount). */
function SavedIndicator({ savedCount }: { savedCount: number }) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const seen = useRef(savedCount);
  useEffect(() => {
    if (savedCount === seen.current) return;
    seen.current = savedCount;
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), SAVED_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [savedCount]);
  return (
    <span className={visible ? "save-indicator visible" : "save-indicator"} id="reminders-save-indicator" aria-live="polite">
      {visible ? t("reminders.savedIndicator") : ""}
    </span>
  );
}

export function NotificationSettings() {
  const t = useT();
  const state = useNotifications();
  const { preferences: p, supported, pushBusy } = state;
  // While the switch is working (permission prompt, subscribe), it holds
  // the position the user moved it to.
  const [pending, setPending] = useState<boolean | null>(null);
  const pushOn = pending ?? p.push_enabled;
  const notice = deviceNoticeKey(state);
  const isInterval = p.reminder_mode === "interval";

  const set = (patch: Partial<NotificationPreferences>) => setNotificationPreference(patch);

  return (
    <div className="settings-subsection subsection-card badge-fats">
      <div className="settings-subsection-header">
        <span className="subsection-icon-badge">
          <BellIcon width="1.7" />
        </span>
        <h3>{t("reminders.sectionTitle")}</h3>
        <SavedIndicator savedCount={state.savedCount} />
      </div>
      <Toggle
        id="push-master-toggle"
        icon={<BellIcon className="checkbox-row-icon" />}
        label={t("reminders.masterLabel")}
        checked={pushOn}
        disabled={!supported || pushBusy}
        onChange={(on) => {
          setPending(on);
          setPushEnabled(on).finally(() => setPending(null));
        }}
      />
      {supported ? null : (
        <p className="settings-hint" id="push-unavailable-hint">
          {t("reminders.unavailableHint")}
        </p>
      )}
      {notice ? (
        <div className="push-device-notice" id="push-device-notice" role="status">
          <p id="push-device-notice-text">{t(notice)}</p>
          {state.deviceState === "needs-action" ? (
            <button type="button" className="btn btn-feature btn-sm" id="push-reactivate-btn" onClick={() => reactivateThisDevice()}>
              {t("reminders.reactivateBtn")}
            </button>
          ) : null}
        </div>
      ) : null}
      <div id="notification-options" hidden={!p.push_enabled}>
        <p className="settings-hint">{t("reminders.defaultsHint")}</p>
        <Toggle
          id="reminder-toggle"
          icon={
            <svg className="checkbox-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.3" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 7.5V12l3.2 1.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          }
          label={t("reminders.enableLabel")}
          checked={p.daily_reminder_enabled}
          onChange={(on) => set({ daily_reminder_enabled: on })}
        />
        <div className="reminder-detail-group">
          <div className="reminder-time-row" id="reminder-mode-row" hidden={!p.daily_reminder_enabled}>
            <label className="field">
              <span>{t("reminders.reminderModeLabel")}</span>
              <select
                id="reminder-mode-select"
                value={p.reminder_mode}
                onChange={(event) => set({ reminder_mode: event.target.value as NotificationPreferences["reminder_mode"] })}
              >
                <option value="fixed">{t("reminders.reminderModeFixed")}</option>
                <option value="interval">{t("reminders.reminderModeInterval")}</option>
              </select>
            </label>
          </div>
          <div className="reminder-time-row" id="reminder-time-row" hidden={!p.daily_reminder_enabled || isInterval}>
            <label className="field" htmlFor="reminder-time">
              <span>{t("reminders.timeLabel")}</span>
              <TimeInput id="reminder-time" value={p.daily_reminder_time} onCommit={(value) => set({ daily_reminder_time: value })} />
            </label>
          </div>
          <div className="reminder-time-row" id="reminder-interval-row" hidden={!p.daily_reminder_enabled || !isInterval}>
            <label className="field">
              <span>{t("reminders.intervalLabel")}</span>
              <select
                id="reminder-interval-select"
                value={String(p.reminder_interval_hours)}
                onChange={(event) => set({ reminder_interval_hours: Number(event.target.value) })}
              >
                {INTERVAL_HOURS.map((hours) => (
                  <option key={hours} value={hours}>
                    {t(`reminders.interval${hours}h`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <Toggle
          id="smart-nudge-toggle"
          icon={
            <svg className="checkbox-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 3.2l1.9 5.4L19.4 10l-5.5 1.9L12 17.3l-1.9-5.4L4.6 10l5.5-1.9L12 3.2z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          }
          label={t("reminders.smartNudgeLabel")}
          checked={p.smart_nudges_enabled}
          onChange={(on) => set({ smart_nudges_enabled: on })}
        />
        <Toggle
          id="weekly-recap-toggle"
          icon={
            <svg className="checkbox-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="4" y="5" width="16" height="15" rx="2.2" stroke="currentColor" strokeWidth="1.6" />
              <path d="M4 9.5h16M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          }
          label={t("reminders.weeklyRecapLabel")}
          checked={p.weekly_recap_enabled}
          onChange={(on) => set({ weekly_recap_enabled: on })}
        />
        <div className="quiet-hours-group">
          <div className="reminder-time-row field-row">
            <label className="field" htmlFor="quiet-hours-start">
              <span>{t("reminders.quietHoursStartLabel")}</span>
              <TimeInput id="quiet-hours-start" value={p.quiet_hours_start} onCommit={(value) => set({ quiet_hours_start: value })} />
            </label>
            <label className="field" htmlFor="quiet-hours-end">
              <span>{t("reminders.quietHoursEndLabel")}</span>
              <TimeInput id="quiet-hours-end" value={p.quiet_hours_end} onCommit={(value) => set({ quiet_hours_end: value })} />
            </label>
          </div>
          <p className="settings-hint">{t("reminders.quietHoursHint")}</p>
        </div>
        <button type="button" className="btn btn-feature btn-sm test-notification-btn" id="test-notification-btn" onClick={() => sendTestNotification()}>
          <BellIcon />
          <span>{t("reminders.testButton")}</span>
        </button>
      </div>
      <p className="settings-hint">{t("reminders.backgroundNote")}</p>
    </div>
  );
}

/** A time field that saves on the native "change" (a finished pick), like
 *  the legacy one did, rather than on every keystroke of a typed time.
 *  React's onChange is the native "input" event, hence the local draft. */
function TimeInput({ id, value, onCommit }: { id: string; value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const commit = () => {
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value)) latest.current(input.value);
    };
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, []);
  return <input ref={ref} type="time" id={id} value={draft} onChange={(event) => setDraft(event.target.value)} />;
}
