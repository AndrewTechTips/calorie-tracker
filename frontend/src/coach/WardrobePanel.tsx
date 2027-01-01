// Ollie's wardrobe, in place of the questions so that he stays in sight while
// he is dressed. A tap puts a thing on him or takes it off; what
// has not been earned yet can be held up to him, with what brings it under the
// row. What he wears is wardrobe.ts's; the drawings are index.html's.
import { useLayoutEffect, useRef, useState } from "react";
import { showToast } from "../components/toast";
import { thisVisit } from "../data/accountStorage";
import { useChunkT } from "../i18n";
import { translate } from "../i18n/runtime";
import { fireConfetti } from "../lib/confetti";
import { vibrate } from "../lib/haptics";
import { shareOrSave } from "../lib/shareFile";
import { useWardrobe } from "./Clothes";
import { play } from "./sounds";
import { type ModelViewerElement, PetController } from "./ollie3d";
import { getWardrobe, lookOf, putOn, TABS, type Tab, THINGS, type Thing, type ThingId, tabOf, thing } from "./wardrobe";

/** Where each drawing is on him: a tile shows only that. */
const CROP: Record<ThingId, string> = {
  flower: "13 18 42 42",
  chef: "26 -27 68 58",
  headphones: "13 8 94 64",
  crown: "31 -10 58 38",
  santa: "32 -21 70 52",
  beanie: "22 -27 76 74",
  sunglasses: "25 31 70 48",
  glasses: "24 33 72 44",
  bowtie: "33 74 54 34",
  scarf: "24 70 72 58",
  medal: "30 72 60 58",
  cape: "2 74 116 74",
  belt: "22 102 76 48",
  duck: "0 82 124 60",
  dumbbell: "-6 115 54 36",
  carrot: "-8 84 54 70",
  teddy: "-6 99 46 52",
  balloon: "-17 33 52 60",
};
const badgeText = (key: string) => translate(`milestones.${key}`);

export function ThingArt({ id }: { id: ThingId }) {
  return (
    <svg className="wardrobe-art" viewBox={CROP[id]} aria-hidden="true" focusable="false">
      {/* The far side of the ring, which he stands in front of. */}
      {id === "duck" && <ellipse cx="60" cy="114" rx="38" ry="11" fill="none" stroke="#e5a310" strokeWidth="11" />}
      <use href={`#wear-${id}`} width="120" height="152" />
      {id === "cape" && <use href="#wear-cape-collar" width="120" height="152" />}
    </svg>
  );
}

const PAPER = ["#ff6b4a", "#2bb99a", "#7d6bf0", "#f0559a"];

/** The box it comes in. Its lid is by itself: it flies off. */
function Box({ id }: { id: ThingId }) {
  const paper = PAPER[THINGS.findIndex((one) => one.id === id) % PAPER.length];
  return (
    <svg className="wardrobe-box" viewBox="0 0 56 50" aria-hidden="true" focusable="false">
      <rect x="9" y="22" width="38" height="26" rx="4" fill={paper} />
      <rect x="9" y="22" width="38" height="5" fill="#000" opacity="0.16" />
      <rect x="24" y="22" width="8" height="26" fill="#ffd34d" />
      <g className="wardrobe-lid">
        <path d="M28 13C22 1 11 3 13 9S24 13 28 13M28 13C34 1 45 3 43 9S32 13 28 13" fill="none" stroke="#ffd34d" strokeWidth="4" strokeLinecap="round" />
        <rect x="5" y="13" width="46" height="11" rx="3.5" fill={paper} />
        <rect x="5" y="13" width="46" height="5" rx="2.5" fill="#fff" opacity="0.22" />
        <rect x="23.5" y="13" width="9" height="11" fill="#ffd34d" />
      </g>
    </svg>
  );
}

const Lock = () => (
  <svg className="wardrobe-lock" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <rect x="5" y="10.5" width="14" height="10" rx="3" fill="currentColor" />
  </svg>
);

/** He waves at the camera: his wing is up by then, and he smiles. */
const POSE_MS = 1050;

function Camera() {
  const t = useChunkT("progress");
  const [busy, setBusy] = useState(false);
  if (!t) return null;
  const take = async () => {
    const viewer = document.getElementById("ollie-3d-model") as ModelViewerElement | null;
    const place = document.getElementById("ollie-ambient-bg");
    const stage = viewer?.parentElement;
    if (!viewer?.loaded || !place || !stage || busy) return;
    setBusy(true);
    vibrate(8);
    const here = thisVisit();
    PetController.answer(t("wardrobe.pose"), "wave");
    try {
      const [{ photograph, flash }] = await Promise.all([import("./photo"), new Promise((ok) => setTimeout(ok, POSE_MS))]);
      if (!here() || !getWardrobe().open) return;
      const picture = photograph(viewer, place);
      flash(stage);
      void play("shutter");
      vibrate([10, 40, 10]);
      if ((await shareOrSave(await picture, "Ollie")) === "saved") showToast(translate("recap.shareSaved"), "success");
    } catch {
      showToast(translate("recap.shareFailed"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="icon-btn ollie-hud-btn wardrobe-camera" id="ollie-camera" aria-label={t("wardrobe.photo")} aria-disabled={busy} onClick={take}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 8.5h3.2L8.8 6h6.4l1.6 2.5H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="12" cy="13.5" r="3.4" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </button>
  );
}

export function WardrobePanel({ onClose }: { onClose: () => void }) {
  const t = useChunkT("progress");
  const wardrobe = useWardrobe();
  const { open, owned, wrapped, counts } = wardrobe;
  const [picked, setPicked] = useState<ThingId | null>(null);
  const [tab, setTab] = useState<Tab>("head");
  const [opened, setOpened] = useState<ThingId | null>(null); // its box, just now
  const row = useRef<HTMLDivElement>(null);
  const look = lookOf(wardrobe);
  const shown = THINGS.filter((one) => tabOf(one) === tab);
  const newIn = (where: Tab) => wrapped.some((id) => tabOf(thing(id)) === where);

  // It opens where there is a present.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens
  useLayoutEffect(() => {
    setTab(TABS.find(newIn) ?? "head");
  }, [open]);

  // From its start each time, or at the present.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens
  useLayoutEffect(() => {
    setPicked(null);
    setOpened(null);
    const list = row.current;
    if (!open || !list) return;
    const first = list.querySelector<HTMLElement>(".is-wrapped");
    list.scrollLeft = first ? first.offsetLeft - list.clientWidth / 2 + first.offsetWidth / 2 : 0;
  }, [open, tab, !t]);

  const turnTo = (where: Tab) => {
    vibrate(5);
    setTab(where);
    setPicked(null);
  };

  const pick = (one: Thing, tile: Element) => {
    if (!t) return;
    const present = wrapped.includes(one.id);
    vibrate(present ? [12, 60, 24] : 8);
    if (present) {
      setOpened(one.id);
      fireConfetti(tile);
    }
    const on = putOn(one.id);
    setPicked(on || owned.includes(one.id) ? one.id : null);
    if (!on) return;
    if (owned.includes(one.id)) PetController.answer(translate(`wardrobe.say.${one.id}`), one.id === "dumbbell" ? "flex" : "celebrate");
    else PetController.answer(t("wardrobe.tryOn"), "wave");
    // In place of the movement's own.
    if (present) void play("present");
  };

  const about = picked && thing(picked);
  const his = !!picked && owned.includes(picked);
  const got = about?.badge ? Math.min(counts[about.of], about.target) : 0;
  return (
    <section className="ollie-wardrobe" id="ollie-wardrobe" hidden={!open} aria-labelledby="ollie-wardrobe-title">
      <Camera />
      {t && (
        <div className="wardrobe-in">
          <div className="wardrobe-head">
            <h3 id="ollie-wardrobe-title">{t("wardrobe.title")}</h3>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row everywhere */}
            <div className="wardrobe-tabs" role="group" aria-label={t("wardrobe.tabsLabel")}>
              {TABS.map((one) => (
                <button key={one} type="button" data-tab={one} aria-pressed={one === tab} onClick={() => turnTo(one)}>
                  {t(`wardrobe.tabs.${one}`)}
                  {newIn(one) && <span className="wardrobe-dot" role="img" aria-label={t("wardrobe.newIn")} />}
                </button>
              ))}
            </div>
            <button type="button" className="wardrobe-done" id="ollie-wardrobe-done" onClick={onClose}>
              {t("wardrobe.done")}
            </button>
          </div>
          <div className="wardrobe-row" ref={row}>
            {shown.map((one, i) => {
              const { id } = one;
              const mine = owned.includes(id);
              const on = look[one.place] === id;
              const boxed = wrapped.includes(id);
              const name = boxed ? t("wardrobe.box") : translate(`wardrobe.things.${id}`);
              const next = i > 0 && shown[i - 1]?.place !== one.place;
              return (
                <button
                  key={id}
                  type="button"
                  className={`wardrobe-thing${mine ? "" : " is-locked"}${on ? " is-on" : ""}${boxed ? " is-wrapped" : ""}${opened === id ? " is-opened" : ""}${next ? " is-next-place" : ""}`}
                  data-thing={id}
                  aria-pressed={on}
                  aria-label={boxed ? t("wardrobe.openIt") : mine ? name : `${name}, ${t("wardrobe.locked")}`}
                  onClick={(e) => pick(one, e.currentTarget)}
                >
                  {!boxed && <ThingArt id={id} />}
                  {(boxed || opened === id) && <Box id={id} />}
                  <span className="wardrobe-name">{name}</span>
                  {!mine && <Lock />}
                </button>
              );
            })}
          </div>
          <div className="wardrobe-about" id="ollie-wardrobe-about" aria-live="polite">
            {!about && wrapped.length > 0 && <p>{t(wrapped.length > 1 ? "wardrobe.boxes" : "wardrobe.oneBox")}</p>}
            {!about && !wrapped.length && <p>{t("wardrobe.hint", { have: owned.length, all: THINGS.length })}</p>}
            {about && his && <p>{about.badge ? t("wardrobe.from", { badge: badgeText(about.badge) }) : t("wardrobe.present")}</p>}
            {about?.season && !his && <p>{translate(`wardrobe.season.${about.id}`)}</p>}
            {about?.badge && !his && (
              <>
                <div className="wardrobe-badge">
                  <strong>{badgeText(about.badge)}</strong>
                  <span className="mono">{`${got} / ${about.target}`}</span>
                </div>
                <div className="wardrobe-track">
                  <div style={{ transform: `scaleX(${got / about.target})` }} />
                </div>
                <p>{badgeText(`${about.badge}Desc`)}</p>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
