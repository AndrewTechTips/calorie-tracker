import { api } from "./api.js";
import { logOut } from "./auth.js";
import {
  closeSheet,
  openSheet,
  setGreeting,
  showToast,
  vibrate,
} from "./ui.js";
import { onLanguageChange, t } from "./i18n.js";
import { fileToAvatarDataUrl, isImageFile } from "./avatar.js";
import {
  BANNER_PRESETS,
  bannerThumbSrc,
  fileToBannerDataUrl,
  isCustomBanner,
  presetValue,
  resolveBanner,
  writeLocalBanner,
} from "./profileBanner.js";
// Circular on paper (app.js is the one that dynamically import()s this file
// in the first place), but safe in practice: nothing below reads any of
// these at module-evaluation time, only from inside functions that can't
// run until well after a user has clicked the gear icon — by which point
// app.js's own top-level code has long since finished running. `state` is a
// live binding (ES module semantics, not a snapshot) — see app.js's own
// `export let state` for why that matters across the one place it's ever
// wholesale-reassigned (sign-out).
import {
  computeSimpleStreak,
  currentTargetsPayload,
  loadAccountSheets,
  render,
  state,
  syncProfileUi,
} from "./app.js";

const el = (id) => document.getElementById(id);

// Settings' React sections (Preferences, App, AI Limits). Fetched as soon as
// this module loads, during the gear's tap flourish, and mounted on the first
// open, so the sections and the Preferences header glance are there from the
// sheet's first frame on a warm cache.
const sections = import("../src/settings/mount.tsx");
sections.catch(() => {
  /* offline before the chunk was ever cached: those sections stay empty */
});

// Every .settings-accordion section (Preferences/App/Your data/Daily
// targets/Danger zone) collapses back to its default state on every open,
// not just once at page load — see index.html's own comment on the
// accordion markup for why this needs to be real JS rather than relying on
// whatever classes happened to be baked into the initial HTML: the sheet's
// DOM node is only ever hidden/unhidden (never recreated), so without this,
// whatever a user last expanded/collapsed would still be sitting that way
// the next time they open Settings, which is exactly the "opens on some
// half-random section" feel this fixes. Called from openSettingsSheet()
// before openSheet() unhides it, so there's nothing visible to animate —
// the sheet is already fully collapsed by the time it's first painted.
function resetSettingsAccordionDefaults() {
  document.querySelectorAll("#settings-sheet .settings-accordion").forEach((group) => {
    group.classList.remove("expanded");
    const header = group.querySelector(".settings-accordion-header");
    const panel = document.getElementById(header?.getAttribute("aria-controls"));
    header?.setAttribute("aria-expanded", "false");
    if (panel) panel.inert = true;
  });
}

// Set false in openSettingsSheet() on every open; flipped true the first
// time the "AI Limits" section is expanded that open, so a re-collapse/
// re-expand of the same section doesn't re-fetch — see that flag's own
// comment further down for why this is deferred at all.
let aiUsageLoadedForThisOpen = false;


// "Wrapped"-style profile card stats — see .profile-stats-row in style.css.
// daysHere/streak are pure client-side computations (created_at is already
// on state.targets; computeSimpleStreak() is the exact same function the
// dashboard/AI Coach status banner already use, not a second streak
// definition that could disagree with them); daysLogged is server-computed
// (TargetsResponse.days_logged) since daily_logs itself only retains 7 days
// — see that field's own comment in backend/models.py for why. Starts
// [hidden] in the markup and is only ever revealed here, once real numbers
// are actually in hand — same "never show a stale/wrong flash" discipline
// syncProfileUi's own member-since badge already follows.
function updateProfileStats() {
  const row = el("profile-stats-row");
  if (!row || !state.targets) return;
  const created = state.targets.created_at ? new Date(state.targets.created_at) : null;
  const daysHere =
    created && !Number.isNaN(created.getTime()) ? Math.max(1, Math.floor((Date.now() - created.getTime()) / 86400000) + 1) : null;
  el("profile-stat-days-here").textContent = daysHere != null ? daysHere.toLocaleString() : "—";
  el("profile-stat-streak").textContent = computeSimpleStreak().toLocaleString();
  el("profile-stat-days-logged").textContent = (state.targets.days_logged ?? 0).toLocaleString();
  row.hidden = false;
}

export async function openSettingsSheet() {
  // Never a silent no-op: if targets hasn't loaded yet (still loading, or the
  // initial load failed), retry the fetch right here instead of the button
  // just doing nothing — that dead-click is what read as "frozen".
  if (!state.targets) {
    showToast(t("toast.loadingData"), "default");
    try {
      state.targets = await api.getTargets();
      render();
    } catch (err) {
      showToast(err.message || t("toast.couldNotLoadTargets"), "error");
      return;
    }
  }
  setBannerPickerOpen(false);
  el("account-display-name").value = state.targets.display_name || "";
  syncProfileUi(state.targets);
  updateProfileStats();
  resetSettingsAccordionDefaults();
  // NOT fetched here — GET /ai-usage + building its 6 rows is real work
  // (network round trip, DOM node creation with its own stagger animation,
  // see src/settings/AiLimits.tsx) that only ever pays off if the user actually opens the
  // "AI Limits" accordion, which resetSettingsAccordionDefaults() above just
  // collapsed. Most Settings visits never touch that section, so eagerly
  // running it on every single open was pure wasted work landing in the
  // same critical window as the sheet's own entrance animation. Deferred to
  // the accordion header handler below instead — first expand per open,
  // via aiUsageLoadedForThisOpen.
  aiUsageLoadedForThisOpen = false;
  sections
    .then((mod) => {
      mod.mountSettingsSections();
      mod.noteSettingsOpened();
    })
    .catch(() => {});
  openSheet("settings-sheet");
  // Resets scroll position every open — otherwise this is the one piece of
  // "state" openSheet() itself never touches (it clears leftover inline
  // transform/transition/animation from a drag-to-dismiss, but never
  // scrollTop): the sheet's DOM node is only ever hidden/unhidden, never
  // recreated, so scrolling down into Daily targets, closing, and reopening
  // left you exactly where you scrolled to last time instead of back at the
  // top — not how a native settings screen behaves. Deliberately set AFTER
  // openSheet(), not before: scrollTop writes on a still-[hidden]
  // (display:none) element are silently discarded rather than retained —
  // verified directly — so setting it while still hidden looks correct in
  // the code but has no actual effect once the sheet becomes visible again.
  // Still no visible jump: this runs synchronously right after openSheet's
  // own unhide, in the same task, before the browser paints anything.
  const settingsSheetPanel = el("settings-sheet").querySelector(".sheet");
  if (settingsSheetPanel) settingsSheetPanel.scrollTop = 0;
}

// ---------------------------------------------------------------------------
// Profile photo — upload applies immediately (its own PUT /targets call),
// not gated behind the "Daily targets" form's Save button below: a photo
// change is its own action, same instant-apply convention as the
// Language/Theme toggles elsewhere in this sheet. currentTargetsPayload()
// itself lives in app.js, not here — see its own comment there for why
// (analytics.js's macro-lock feature needs it too, independent of Settings).
// ---------------------------------------------------------------------------
async function saveAvatar(avatarUrl, successMessageKey) {
  const errorEl = el("profile-avatar-error");
  errorEl.hidden = true;
  const wrap = el("profile-avatar-img").closest(".profile-avatar-wrap");
  wrap.classList.add("uploading");
  el("profile-avatar-spinner").hidden = false;
  try {
    const updated = await api.updateTargets({ ...currentTargetsPayload(), avatar_url: avatarUrl });
    state.targets = updated;
    syncProfileUi(state.targets);
    showToast(t(successMessageKey), "success");
  } catch (err) {
    errorEl.textContent = err.message || t("settings.avatarError");
    errorEl.hidden = false;
  } finally {
    wrap.classList.remove("uploading");
    el("profile-avatar-spinner").hidden = true;
  }
}

// ---------------------------------------------------------------------------
// Profile cover — the picker under the cover chip. Optimistic and
// latest-wins: a tap swaps the cover immediately, and only the LAST choice in
// a burst of taps is sent to the server.
//
// The first version rebuilt every tile on each tap and sent one PUT per tap.
// Measured from a real screen recording: rebuilding reset the row's scroll
// position (so the row jumped back to the start after every tap — the "swiping
// is so hard" report), re-decoded every tile image, and because the PUTs raced
// each other, a slower earlier response could land after a later one and flip
// the cover back to a choice the user had already moved past. Tiles are now
// built once and only their selection state changes; saves are debounced and
// sequence-numbered so a stale response is ignored.
//
// The choice is also written to this device (profileBanner.js's local copy) so
// it survives on a backend that still lacks the profile_banner column.
// ---------------------------------------------------------------------------
const UPLOAD_ICON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 15.5V5M7.5 9.5L12 5l4.5 4.5M5 15v2.5A1.5 1.5 0 006.5 19h11a1.5 1.5 0 001.5-1.5V15" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// Long enough to swallow a burst of taps while trying covers, short enough
// that a single deliberate tap is saved before the user moves on.
const BANNER_SAVE_DEBOUNCE_MS = 450;
let bannerTilesBuilt = false;
let bannerSaveSeq = 0;
let bannerSaveTimer = null;
// The last cover the server accepted — what a failed save reverts to. Null
// until the first choice of a burst, when it snapshots the then-current cover.
let bannerConfirmed = null;

function setBannerPickerOpen(open) {
  el("profile-banner-picker").hidden = !open;
  el("profile-banner-edit-btn").setAttribute("aria-expanded", String(open));
  if (!open) return;
  if (!bannerTilesBuilt) buildBannerTiles();
  updateBannerPicker();
}

function buildBannerTiles() {
  const options = el("profile-banner-options");
  options.replaceChildren();
  for (const preset of BANNER_PRESETS) {
    const value = presetValue(preset.id);
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "profile-banner-tile";
    tile.setAttribute("role", "radio");
    tile.dataset.banner = value;
    tile.dataset.labelKey = preset.labelKey;
    const img = document.createElement("img");
    img.src = bannerThumbSrc(value);
    img.alt = "";
    img.decoding = "async";
    tile.append(img);
    options.append(tile);
  }
  // "Your photo" — the icon + label until a photo exists, then the photo.
  // Both halves always exist; .has-photo decides which one shows.
  const upload = document.createElement("button");
  upload.type = "button";
  upload.className = "profile-banner-tile profile-banner-tile-upload";
  upload.setAttribute("role", "radio");
  upload.dataset.upload = "true";
  upload.dataset.labelKey = "settings.bannerUploadAriaLabel";
  upload.innerHTML = `${UPLOAD_ICON}<span></span><img alt="" decoding="async" />`;
  options.append(upload);
  bannerTilesBuilt = true;
  relabelBannerTiles();
}

function relabelBannerTiles() {
  for (const tile of el("profile-banner-options").children) {
    tile.setAttribute("aria-label", t(tile.dataset.labelKey));
  }
  const label = el("profile-banner-options").querySelector("[data-upload] span");
  if (label) label.textContent = t("settings.bannerUpload");
}

// Selection only — never rebuilds, so the row keeps its scroll position.
function updateBannerPicker() {
  if (!bannerTilesBuilt) return;
  const current = resolveBanner(state.targets);
  const custom = isCustomBanner(current);
  for (const tile of el("profile-banner-options").children) {
    const checked = String(tile.dataset.upload ? custom : tile.dataset.banner === current);
    if (tile.getAttribute("aria-checked") !== checked) tile.setAttribute("aria-checked", checked);
  }
  const upload = el("profile-banner-options").querySelector("[data-upload]");
  upload.classList.toggle("has-photo", custom);
  const img = upload.querySelector("img");
  if (custom && img.getAttribute("src") !== current) img.setAttribute("src", current);
}

function chooseBanner(value) {
  if (!state.targets) return;
  el("profile-banner-error").hidden = true;
  const current = resolveBanner(state.targets);
  if (value === current) return;
  if (bannerConfirmed === null) bannerConfirmed = current;
  // Into state.targets itself, not a throwaway copy: app.js's render() calls
  // syncProfileUi(state.targets) on every mutation, and a copy would let any
  // render before the save lands paint the previous cover back for a moment.
  state.targets = { ...state.targets, profile_banner: value };
  writeLocalBanner(state.targets.id, value);
  syncProfileUi(state.targets);
  updateBannerPicker();
  const seq = ++bannerSaveSeq;
  clearTimeout(bannerSaveTimer);
  bannerSaveTimer = setTimeout(() => persistBanner(value, seq), BANNER_SAVE_DEBOUNCE_MS);
}

async function persistBanner(value, seq) {
  try {
    const updated = await api.updateTargets({ ...currentTargetsPayload(), profile_banner: value });
    if (seq !== bannerSaveSeq) return; // a newer choice is already on its way
    bannerConfirmed = null;
    // `value` rather than updated.profile_banner: a backend without the
    // column returns no field at all, and the choice still stands locally.
    state.targets = { ...updated, profile_banner: value };
    syncProfileUi(state.targets);
    updateBannerPicker();
    showToast(t("settings.bannerUpdated"), "success");
  } catch (err) {
    if (seq !== bannerSaveSeq) return;
    const revertTo = bannerConfirmed;
    bannerConfirmed = null;
    state.targets = { ...state.targets, profile_banner: revertTo };
    writeLocalBanner(state.targets.id, revertTo);
    syncProfileUi(state.targets);
    updateBannerPicker();
    const errorEl = el("profile-banner-error");
    errorEl.textContent = err.message || t("settings.bannerError");
    errorEl.hidden = false;
  }
}

// Everything below wires up the listeners that only ever matter once
// Settings is actually reachable — called exactly once, the first time this
// module is loaded (app.js's loadSettingsModule dynamic-import()s this file
// the first time the gear icon is tapped, then calls this), same "init
// function wired by the loader, not at module top-level" convention every
// other feature module in this app already uses (initNotifications,
// initWorkoutDiary, initPhotoStore, ...).
export function initSettings() {
  // ---------------------------------------------------------------------------
  // Settings accordion — Preferences/App/Your data/Daily targets/Danger zone
  // each collapse behind their own header tap. Pure CSS drives the animation
  // (see .settings-accordion-panel's grid-template-rows 0fr/1fr transition in
  // style.css) — this listener only ever flips a class and two a11y-related
  // attributes; there is deliberately no JS height measurement, no inline
  // style, and nothing to keep in sync with the CSS transition's own timing.
  // A rapid re-tap just re-triggers the class toggle, and the browser's own
  // transition engine reverses whatever was mid-flight correctly on its own —
  // that's the actual robustness win of staying pure-CSS here, on top of it
  // being one less thing to get wrong on the performance side.
  // One delegated listener on the sheet itself rather than one per header: the
  // set of accordion sections is fixed in the markup, never rebuilt at
  // runtime, so there's nothing that would leave a freshly-added header
  // unwired the way there would be for dynamically-rendered content.
  // `panel.inert` (not just the CSS collapse) is what keeps a collapsed
  // section's controls out of the tab order and un-clickable while visually
  // clipped to zero height — without it, keyboard/assistive-tech focus could
  // still land on a theme button or a danger-zone action that isn't visibly
  // open, which both reads as broken and, for the danger-zone case
  // specifically, would be a real way to reach "Delete account" without ever
  // seeing the section that contextualizes it.
  // ---------------------------------------------------------------------------
  el("settings-sheet").addEventListener("click", (e) => {
    const header = e.target.closest(".settings-accordion-header");
    if (!header) return;
    const group = header.closest(".settings-accordion");
    const panel = document.getElementById(header.getAttribute("aria-controls"));
    const expanding = !group.classList.contains("expanded");
    group.classList.toggle("expanded", expanding);
    header.setAttribute("aria-expanded", String(expanding));
    if (panel) panel.inert = !expanding;
    vibrate(8);
    if (expanding && group.id === "accordion-ai-limits" && !aiUsageLoadedForThisOpen) {
      aiUsageLoadedForThisOpen = true;
      sections.then((mod) => mod.refreshAiUsage()).catch(() => {});
    }
  });

  el("profile-avatar-edit-btn").addEventListener("click", () => el("profile-avatar-input").click());

  el("profile-avatar-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // always reset, so re-picking the exact same file still fires 'change' next time
    if (!file) return;
    if (!isImageFile(file)) {
      const errorEl = el("profile-avatar-error");
      errorEl.textContent = t("settings.avatarInvalidType");
      errorEl.hidden = false;
      return;
    }
    const dataUrl = await fileToAvatarDataUrl(file);
    await saveAvatar(dataUrl, "settings.avatarUpdated");
  });

  // "" not null: the backend's PUT /targets drops None fields entirely
  // (model_dump(exclude_none=True)) so a real clear needs a falsy-but-present
  // value — same convention the display name field already relies on.
  el("profile-avatar-remove-btn").addEventListener("click", () => saveAvatar("", "settings.avatarRemoved"));

  el("profile-banner-edit-btn").addEventListener("click", () => {
    setBannerPickerOpen(el("profile-banner-picker").hidden);
    vibrate(8);
  });

  el("profile-banner-options").addEventListener("click", (e) => {
    const tile = e.target.closest(".profile-banner-tile");
    if (!tile) return;
    vibrate(8);
    if (tile.dataset.upload) {
      el("profile-banner-input").click();
      return;
    }
    chooseBanner(tile.dataset.banner);
  });

  el("profile-banner-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // same reset as the avatar input — re-picking one file must still fire
    if (!file) return;
    const errorEl = el("profile-banner-error");
    if (!isImageFile(file)) {
      errorEl.textContent = t("settings.avatarInvalidType");
      errorEl.hidden = false;
      return;
    }
    const uploadTile = el("profile-banner-options").querySelector("[data-upload]");
    uploadTile?.classList.add("is-busy");
    let dataUrl;
    try {
      dataUrl = await fileToBannerDataUrl(file);
    } catch {
      errorEl.textContent = t("settings.bannerDecodeError");
      errorEl.hidden = false;
      return;
    } finally {
      uploadTile?.classList.remove("is-busy");
    }
    chooseBanner(dataUrl);
  });

  // Tile names are localized.
  onLanguageChange(() => {
    if (bannerTilesBuilt) relabelBannerTiles();
  });

  // ---------------------------------------------------------------------------
  // Account Settings — display name (moved out of the Daily targets form:
  // saving your name has nothing to do with saving calorie/macro numbers) now
  // instant-applies on blur, the same convention as the avatar/Language/Theme
  // controls above, instead of requiring a trip to the targets form's own Save
  // button. Only fires a request when the value actually changed, and reverts
  // the field to the last-known-good value on failure so the input never shows
  // something that didn't actually save.
  // ---------------------------------------------------------------------------
  el("account-display-name").addEventListener("blur", async () => {
    const input = el("account-display-name");
    const name = input.value.trim();
    if (!state.targets || name === (state.targets.display_name || "")) return;
    input.disabled = true;
    try {
      const updated = await api.updateTargets({ ...currentTargetsPayload(), display_name: name });
      state.targets = updated;
      syncProfileUi(state.targets);
      setGreeting(state.targets.display_name);
      showToast(t("settings.nameSaved"), "success");
    } catch (err) {
      input.value = state.targets.display_name || "";
      showToast(err.message || t("toast.couldNotUpdateTargets"), "error");
    } finally {
      input.disabled = false;
    }
  });
  // Enter shouldn't insert a newline in a single-line field or do nothing
  // silently — blurring is what actually triggers the save above, so this just
  // makes the keyboard's own "done"/"go" affordance act on it immediately
  // instead of requiring a separate tap elsewhere to dismiss focus first.
  el("account-display-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      el("account-display-name").blur();
    }
  });

  // Danger zone — Reset Progress / Delete Account. Both open their own
  // confirmation sheet rather than acting on the first tap (see
  // reset-progress-sheet/delete-account-sheet in index.html for why each one's
  // gate is shaped the way it is); the buttons here only ever open that sheet,
  // never call the API directly.
  // ---------------------------------------------------------------------------
  // Layers on top of settings-sheet rather than closing it first — same
  // stacked-sheet convention as open-calculator-btn above (openSheet moves the
  // newly-opened sheet to the end of <body> so it paints above whatever's
  // already open) — so cancelling lands right back in Settings instead of
  // needing a second tap to reopen it.
  // The confirmations themselves are React sheets (src/settings/AccountSheets.tsx).
  const openAccountSheet = (name) =>
    loadAccountSheets()
      .then((mod) => mod[name]())
      .catch(() => showToast(t("common.openFailed"), "error"));
  el("reset-progress-btn").addEventListener("click", () => openAccountSheet("openResetProgress"));
  el("delete-account-btn").addEventListener("click", () => openAccountSheet("openDeleteAccount"));

  el("logout-btn").addEventListener("click", async () => {
    closeSheet("settings-sheet");
    await logOut();
  });
}
