// Ollie's wardrobe, in place of the questions so that he stays in sight while
// he is dressed. A tap puts a thing on him or takes it off; what
// has not been earned yet can be held up to him, with what brings it under the
// row. What he wears is wardrobe.ts's; the drawings are index.html's.
import { useLayoutEffect, useRef, useState } from "react";
import { useChunkT } from "../i18n";
import { translate } from "../i18n/runtime";
import { vibrate } from "../lib/haptics";
import { useWardrobe } from "./Clothes";
import { PetController } from "./ollie3d";
import { lookOf, putOn, THINGS, type Thing, type ThingId, thing } from "./wardrobe";

/** Where each drawing is on him: a tile shows only that. */
const CROP: Record<ThingId, string> = {
  flower: "13 18 42 42",
  chef: "26 -27 68 58",
  crown: "31 -10 58 38",
  scarf: "24 70 72 58",
  medal: "30 72 60 58",
  cape: "2 74 116 74",
  dumbbell: "-6 115 54 36",
  balloon: "-17 33 52 60",
};
const badgeText = (key: string) => translate(`milestones.${key}`);

export function ThingArt({ id }: { id: ThingId }) {
  return (
    <svg className="wardrobe-art" viewBox={CROP[id]} aria-hidden="true" focusable="false">
      <use href={`#wear-${id}`} width="120" height="152" />
      {id === "cape" && <use href="#wear-cape-collar" width="120" height="152" />}
    </svg>
  );
}

const Lock = () => (
  <svg className="wardrobe-lock" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <rect x="5" y="10.5" width="14" height="10" rx="3" fill="currentColor" />
  </svg>
);

export function WardrobePanel({ onClose }: { onClose: () => void }) {
  const t = useChunkT("progress");
  const wardrobe = useWardrobe();
  const { open, owned, fresh, counts } = wardrobe;
  const [picked, setPicked] = useState<ThingId | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const look = lookOf(wardrobe);

  // From its start each time, or at what is new.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens
  useLayoutEffect(() => {
    setPicked(null);
    const list = row.current;
    if (!open || !list) return;
    const first = list.querySelector<HTMLElement>(".is-new");
    list.scrollLeft = first ? first.offsetLeft - list.clientWidth / 2 + first.offsetWidth / 2 : 0;
  }, [open, !t]);

  const pick = (one: Thing) => {
    if (!t) return;
    vibrate(8);
    const on = putOn(one.id);
    setPicked(on || owned.includes(one.id) ? one.id : null);
    if (!on) return;
    if (owned.includes(one.id)) PetController.answer(translate(`wardrobe.say.${one.id}`), one.id === "dumbbell" ? "flex" : "celebrate");
    else PetController.answer(t("wardrobe.tryOn"), "wave");
  };

  const about = picked && thing(picked);
  const his = !!picked && owned.includes(picked);
  const got = about ? Math.min(counts[about.of], about.target) : 0;
  return (
    <section className="ollie-wardrobe" id="ollie-wardrobe" hidden={!open} aria-labelledby="ollie-wardrobe-title">
      {t && (
        <div className="wardrobe-in">
          <div className="wardrobe-head">
            <h3 id="ollie-wardrobe-title">{t("wardrobe.title")}</h3>
            <span className="wardrobe-count mono">{t("wardrobe.count", { have: owned.length, all: THINGS.length })}</span>
            <button type="button" className="wardrobe-done" id="ollie-wardrobe-done" onClick={onClose}>
              {t("wardrobe.done")}
            </button>
          </div>
          <div className="wardrobe-row" ref={row}>
            {THINGS.map((one, i) => {
              const { id } = one;
              const mine = owned.includes(id);
              const on = look[one.place] === id;
              const isNew = fresh.includes(id);
              const name = translate(`wardrobe.things.${id}`);
              const next = THINGS[i - 1]?.place !== one.place && i > 0;
              return (
                <button
                  key={id}
                  type="button"
                  className={`wardrobe-thing${mine ? "" : " is-locked"}${on ? " is-on" : ""}${isNew ? " is-new" : ""}${next ? " is-next-place" : ""}`}
                  data-thing={id}
                  aria-pressed={on}
                  aria-label={mine ? name : `${name}, ${t("wardrobe.locked")}`}
                  onClick={() => pick(one)}
                >
                  <ThingArt id={id} />
                  <span className="wardrobe-name">{name}</span>
                  {isNew && <span className="wardrobe-new">{t("wardrobe.new")}</span>}
                  {!mine && <Lock />}
                </button>
              );
            })}
          </div>
          <div className="wardrobe-about" id="ollie-wardrobe-about" aria-live="polite">
            {!about && <p>{t("wardrobe.hint")}</p>}
            {about && his && <p>{t("wardrobe.from", { badge: badgeText(about.badge) })}</p>}
            {about && !his && (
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
