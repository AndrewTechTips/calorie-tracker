// Settings → the profile card: cover, photo,
// name, member-since, the three stats, the cover picker and the editable
// name. Same markup, ids and classes as index.html had, so style.css styles
// it unchanged.
//
// Every change here applies at once with its own PUT /targets (no Save
// button), and goes into the shared boot cache, which src/main.ts applies to its
// state and renders (the header avatar and the greeting follow from there).
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { api } from "../api/api";
import { logOut } from "../auth/session";
import { fileToAvatarDataUrl, isImageFile, resolveAvatarUrl } from "../lib/avatar";
import { getLocale } from "../i18n/runtime";
import {
  BANNER_PRESETS,
  bannerSrc,
  bannerThumbSrc,
  fileToBannerDataUrl,
  isCustomBanner,
  presetValue,
  resolveBanner,
  writeLocalBanner,
} from "./profileBanner";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { showHeader } from "../shell/whoIsIn";
import type { components } from "../api/schema";
import { bootKeys, queryClient } from "../data/queryClient";
import { useT } from "../i18n";
import { useBootData } from "../react/island";
import { closeSettings, useSettingsOpens } from "./settingsSession";
import { currentStreak } from "../app/render";
import { targetsPayload } from "./targetsPayload";

type Targets = components["schemas"]["TargetsResponse"];
type BannerLabelKey = `settings.banner${"Ember" | "Aurora" | "Citrus" | "Glacier" | "Iron" | "Grove"}`;

// Long enough to swallow a burst of taps while trying covers, short enough
// that a single deliberate tap is saved before the user moves on.
export const BANNER_SAVE_DEBOUNCE_MS = 450;

const readTargets = () => queryClient.getQueryData<Targets>(bootKeys.targets);
const writeTargets = (targets: Targets) => queryClient.setQueryData(bootKeys.targets, targets);

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

function daysSince(createdAt: string | null | undefined): number | null {
  const created = createdAt ? new Date(createdAt) : null;
  if (!created || Number.isNaN(created.getTime())) return null;
  return Math.max(1, Math.floor((Date.now() - created.getTime()) / 86400000) + 1);
}

/** Cover choices are optimistic and latest-wins: a tap swaps the cover at
 *  once, only the last of a burst is sent, and a stale answer is ignored.
 *  (One PUT per tap, racing, once flipped the cover back to a choice the
 *  user had already moved past.) */
function useBannerSaver(onError: (text: string | null) => void) {
  const t = useT();
  const seq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  // The last cover the server accepted: what a failed save goes back to.
  const confirmed = useRef<string | null | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const persist = async (value: string, mine: number) => {
    const before = readTargets();
    if (!before) return;
    try {
      const updated = (await api.updateTargets({ ...targetsPayload(before), profile_banner: value })) as Targets;
      if (mine !== seq.current) return; // a newer choice is already on its way
      confirmed.current = undefined;
      // `value`, not updated.profile_banner: a backend without the column
      // answers without the field, and the choice still stands on this device.
      writeTargets({ ...updated, profile_banner: value });
      showToast(t("settings.bannerUpdated"), "success");
    } catch (error) {
      if (mine !== seq.current) return;
      const revertTo = confirmed.current ?? null;
      confirmed.current = undefined;
      const current = readTargets();
      if (current) {
        writeLocalBanner(current.id, revertTo);
        writeTargets({ ...current, profile_banner: revertTo });
      }
      onError(message(error, t("settings.bannerError")));
    }
  };

  return (value: string) => {
    const current = readTargets();
    if (!current) return;
    onError(null);
    const shown = resolveBanner(current) as string;
    if (value === shown) return;
    if (confirmed.current === undefined) confirmed.current = shown;
    writeLocalBanner(current.id, value);
    writeTargets({ ...current, profile_banner: value });
    const mine = ++seq.current;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(value, mine), BANNER_SAVE_DEBOUNCE_MS);
  };
}

function BannerPicker({ targets, onChoose, error, setError }: {
  targets: Targets;
  onChoose: (value: string) => void;
  error: string | null;
  setError: (text: string | null) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const current = resolveBanner(targets) as string;
  const custom = isCustomBanner(current);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    if (!isImageFile(file)) {
      setError(t("settings.avatarInvalidType"));
      return;
    }
    setBusy(true);
    let dataUrl: string;
    try {
      dataUrl = await fileToBannerDataUrl(file);
    } catch {
      setError(t("settings.bannerDecodeError"));
      return;
    } finally {
      setBusy(false);
    }
    onChoose(dataUrl);
  };

  return (
    <div className="profile-banner-picker" id="profile-banner-picker">
      <span className="profile-banner-picker-label" id="profile-banner-picker-label">
        {t("settings.bannerPickerLabel")}
      </span>
      {/* Exactly one cover is ever current, hence a radiogroup. */}
      <div className="profile-banner-options" id="profile-banner-options" role="radiogroup" aria-labelledby="profile-banner-picker-label">
        {BANNER_PRESETS.map((preset) => {
          const value = presetValue(preset.id) as string;
          return (
            // biome-ignore lint/a11y/useSemanticElements: an image tile, styled as index.html had it
            <button
              key={preset.id}
              type="button"
              className="profile-banner-tile"
              role="radio"
              aria-checked={value === current}
              aria-label={t(preset.labelKey as BannerLabelKey)}
              data-banner={value}
              onClick={() => {
                vibrate(8);
                onChoose(value);
              }}
            >
              <img src={bannerThumbSrc(value)} alt="" decoding="async" />
            </button>
          );
        })}
        {/* "Your photo": the icon and label until there is one, then the photo. */}
        {/* biome-ignore lint/a11y/useSemanticElements: same tile as the presets */}
        <button
          type="button"
          className={`profile-banner-tile profile-banner-tile-upload${custom ? " has-photo" : ""}${busy ? " is-busy" : ""}`}
          role="radio"
          aria-checked={custom}
          aria-label={t("settings.bannerUploadAriaLabel")}
          data-upload="true"
          onClick={() => {
            vibrate(8);
            input.current?.click();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 15.5V5M7.5 9.5L12 5l4.5 4.5M5 15v2.5A1.5 1.5 0 006.5 19h11a1.5 1.5 0 001.5-1.5V15"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{t("settings.bannerUpload")}</span>
          <img alt="" decoding="async" src={custom ? current : undefined} />
        </button>
      </div>
      <input
        ref={input}
        type="file"
        id="profile-banner-input"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // so picking the same file again still fires
          void pickFile(file);
        }}
      />
      <p className="form-error" id="profile-banner-error" hidden={!error}>
        {error ?? ""}
      </p>
    </div>
  );
}

export function ProfileCard() {
  const t = useT();
  const opens = useSettingsOpens();
  const targets = useBootData<Targets>("targets");
  const avatarInput = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState(targets?.display_name ?? "");
  const [savingName, setSavingName] = useState(false);
  const chooseBanner = useBannerSaver(setBannerError);

  // Each visit starts with the picker closed and the saved name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens is the trigger
  useEffect(() => {
    setPickerOpen(false);
    setName(readTargets()?.display_name ?? "");
  }, [opens]);

  if (!targets) return null;

  const saveAvatar = async (avatarUrl: string, successKey: "settings.avatarUpdated" | "settings.avatarRemoved") => {
    const before = readTargets();
    if (!before) return;
    setAvatarError(null);
    setUploading(true);
    try {
      writeTargets((await api.updateTargets({ ...targetsPayload(before), avatar_url: avatarUrl })) as Targets);
      showToast(t(successKey), "success");
    } catch (error) {
      setAvatarError(message(error, t("settings.avatarError")));
    } finally {
      setUploading(false);
    }
  };

  const saveName = async () => {
    const before = readTargets();
    const trimmed = name.trim();
    if (!before || trimmed === (before.display_name || "")) return;
    setSavingName(true);
    try {
      const updated = (await api.updateTargets({ ...targetsPayload(before), display_name: trimmed })) as Targets;
      writeTargets(updated);
      setName(updated.display_name ?? "");
      showHeader(updated);
      showToast(t("settings.nameSaved"), "success");
    } catch (error) {
      setName(before.display_name || "");
      showToast(message(error, t("toast.couldNotUpdateTargets")), "error");
    } finally {
      setSavingName(false);
    }
  };

  const avatarSrc = resolveAvatarUrl({ avatar_url: targets.avatar_url, email: targets.email, display_name: targets.display_name });
  const joined = targets.created_at ? new Date(targets.created_at) : null;
  const joinedValid = joined !== null && !Number.isNaN(joined.getTime());
  const daysHere = daysSince(targets.created_at);

  return (
    <div className="settings-group profile-card">
      {/* Decorative; the choice itself is exposed through the picker's tiles. */}
      <div className="profile-banner" aria-hidden="true">
        <img className="profile-banner-img" id="profile-banner-img" alt="" decoding="async" src={bannerSrc(resolveBanner(targets))} />
      </div>
      <div className="profile-banner-actions">
        <button
          type="button"
          className="profile-banner-chip"
          id="profile-banner-edit-btn"
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? "profile-banner-picker" : undefined}
          aria-label={t("settings.bannerChangeAriaLabel")}
          onClick={() => {
            setPickerOpen((open) => !open);
            vibrate(8);
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="14" rx="3" stroke="currentColor" strokeWidth="1.7" />
            <path
              d="M4 16.5l4.4-4.4a1.5 1.5 0 012.1 0L16 17.6M14 15.5l1.9-1.9a1.5 1.5 0 012.1 0l2.3 2.3"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="15.5" cy="9.5" r="1.6" fill="currentColor" />
          </svg>
        </button>
        <button
          type="button"
          className="profile-banner-chip profile-logout-icon-btn"
          id="logout-btn"
          aria-label={t("settings.logout")}
          onClick={async () => {
            closeSettings();
            await logOut();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 4H6a2 2 0 00-2 2v12a2 2 0 002 2h3M16 16l4-4-4-4M20 12H9"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <div className="profile-avatar-row">
        <div className={uploading ? "profile-avatar-wrap uploading" : "profile-avatar-wrap"}>
          <img id="profile-avatar-img" className="profile-avatar-img" alt="" src={avatarSrc} />
          <div className="profile-avatar-spinner" id="profile-avatar-spinner" hidden={!uploading}>
            <span className="spinner spinner-sm" />
          </div>
          <button
            type="button"
            className="profile-avatar-edit-btn"
            id="profile-avatar-edit-btn"
            aria-label={t("settings.avatarChangeAriaLabel")}
            onClick={() => avatarInput.current?.click()}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 8V6a2 2 0 012-2h2M20 8V6a2 2 0 00-2-2h-2M4 16v2a2 2 0 002 2h2M20 16v2a2 2 0 01-2 2h-2"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
          <input
            ref={avatarInput}
            type="file"
            id="profile-avatar-input"
            accept="image/*"
            hidden
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = ""; // so picking the same file again still fires
              if (!file) return;
              if (!isImageFile(file)) {
                setAvatarError(t("settings.avatarInvalidType"));
                return;
              }
              await saveAvatar(await fileToAvatarDataUrl(file), "settings.avatarUpdated");
            }}
          />
        </div>
        <div className="profile-info">
          <strong className="profile-name" id="profile-name-display">
            {targets.display_name || t("settings.noNameSet")}
          </strong>
          <span className="profile-email" id="profile-email-display">
            {targets.email || ""}
          </span>
          {/* created_at is stitched on from Supabase Auth and may be absent or
              malformed: hidden then, never "Invalid Date". */}
          <span className="profile-member-since" id="profile-member-since" hidden={!joinedValid}>
            {joinedValid ? t("settings.memberSince", { date: joined.toLocaleDateString(getLocale(), { year: "numeric", month: "long" }) }) : ""}
          </span>
        </div>
      </div>
      {pickerOpen ? <BannerPicker targets={targets} onChoose={chooseBanner} error={bannerError} setError={setBannerError} /> : null}
      <div className="profile-stats-row" id="profile-stats-row">
        <div className="profile-stat">
          <strong className="profile-stat-value" id="profile-stat-days-here">
            {daysHere != null ? daysHere.toLocaleString(getLocale()) : "—"}
          </strong>
          <span className="profile-stat-label">{t("settings.statDaysHere")}</span>
        </div>
        <div className="profile-stat">
          <strong className="profile-stat-value" id="profile-stat-streak">
            {currentStreak().toLocaleString(getLocale())}
          </strong>
          <span className="profile-stat-label">{t("settings.statStreak")}</span>
        </div>
        <div className="profile-stat">
          {/* Server-counted: daily_logs itself keeps only 7 days. */}
          <strong className="profile-stat-value" id="profile-stat-days-logged">
            {(targets.days_logged ?? 0).toLocaleString(getLocale())}
          </strong>
          <span className="profile-stat-label">{t("settings.statDaysLogged")}</span>
        </div>
      </div>
      <button
        type="button"
        className="btn btn-ghost-sm profile-avatar-remove-btn"
        id="profile-avatar-remove-btn"
        hidden={!targets.avatar_url}
        // "" not null: PUT /targets drops None fields, so a clear needs a present, empty value.
        onClick={() => void saveAvatar("", "settings.avatarRemoved")}
      >
        {t("settings.avatarRemove")}
      </button>
      <p className="form-error" id="profile-avatar-error" hidden={!avatarError}>
        {avatarError ?? ""}
      </p>
      <label className="field profile-name-field">
        <span>{t("settings.displayName")}</span>
        <input
          type="text"
          id="account-display-name"
          maxLength={40}
          placeholder={t("settings.displayNamePlaceholder")}
          autoComplete="off"
          value={name}
          disabled={savingName}
          onChange={(event) => setName(event.target.value)}
          // Saves on leaving the field; Enter leaves it.
          onBlur={() => void saveName()}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </label>
    </div>
  );
}
