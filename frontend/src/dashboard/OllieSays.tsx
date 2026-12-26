// Ollie on the home screen, with the status line as his words
// (was a banner here and a button in the header). A tap opens the coach.
//
// His face follows his words, not his hearts: nobody is met by a sick owl on
// opening the app. How he is doing is in his own sheet. Back after a few days
// he offers the + menu, and a tap opens that instead.
//
// What moves is played on him by playOneShot: className is constant here, so
// a render never cuts a movement short. Nothing about him moves for ever: he
// is next to the bottom bar, whose blur would be computed again every frame.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Clothes, ClothesBehind, useWardrobe } from "../coach/Clothes";
import type { Look } from "../coach/wardrobe";
import { useT } from "../i18n";
import { setAddOpen } from "../shell/shellHost";
import type { CalorieStatus } from "./calorieStatus";
import { type Day, dayHost } from "./day";
import { type Beat, getSaying, sayShorter, subscribeSaying } from "./ollie";
import { playOneShot } from "./oneShot";

const BEATS: Record<Beat, string> = { eat: "is-eating", drink: "is-drinking", hop: "is-hopping", cheer: "is-cheering", dip: "is-dipping" };
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Face = "open" | "happy" | "asleep";
const faceFor = (day: Day, { icon }: CalorieStatus): Face => (day.ended ? "asleep" : icon === "trophy" || icon === "leaf" ? "happy" : "open");

/** The shared drawing (index.html's #ollie-2d symbols). A <use> is a shadow
 *  tree, so each part that moves or changes is one of its own. */
function Owl({ look, gift }: { look: Look; gift: boolean }) {
  return (
    <svg className="oh-svg" viewBox="0 0 120 152" aria-hidden="true" focusable="false">
      <ClothesBehind look={look} />
      <use className="oh-wing oh-wing-l" href="#ollie-2d-wing-l" />
      <use className="oh-wing oh-wing-r" href="#ollie-2d-wing-r" />
      <use href="#ollie-2d" />
      <g className="oh-eyes oh-eyes-open">
        <use href="#ollie-2d-whites" />
        <use className="oh-pupils" href="#ollie-2d-pupils" />
      </g>
      <use className="oh-eyes oh-eyes-happy" href="#ollie-2d-eyes-happy" />
      <use className="oh-eyes oh-eyes-asleep" href="#ollie-2d-eyes-sick" />
      <Clothes look={look} wing="oh-wing oh-wing-l" />
      {/* Something in his wardrobe that nobody has looked at yet. */}
      {gift && (
        <g className="oh-gift">
          <rect x="78" y="114" width="36" height="33" rx="5" fill="#ff6b4a" />
          <path d="M96 114v33" stroke="#ffd34d" strokeWidth="7" />
          <rect x="74" y="106" width="44" height="13" rx="4" fill="#ff8a5c" />
          <path d="M96 106v13" stroke="#ffd34d" strokeWidth="7" />
          <path d="M96 105C84 104 82 92 89 92c5 0 7 8 7 13 0-5 2-13 7-13 7 0 5 12-7 13z" fill="none" stroke="#ffd34d" strokeWidth="4.5" strokeLinejoin="round" />
        </g>
      )}
      <path className="oh-snore" d="M96 24h9l-9 11h9M108 4h7l-7 9h7" />
      {/* What he is given: a bite, or a drop. */}
      <g className="oh-bite">
        <circle cx="60" cy="66" r="9" />
        <circle className="oh-crumb" cx="57" cy="64" r="1.6" />
        <circle className="oh-crumb" cx="63" cy="68" r="1.6" />
      </g>
      <path className="oh-drop" d="M60 53c5 7 8 11 8 15a8 8 0 01-16 0c0-4 3-8 8-15z" />
    </svg>
  );
}

export function OllieSays({ day, status }: { day: Day; status: CalorieStatus }) {
  const t = useT();
  const saying = useSyncExternalStore(subscribeSaying, getSaying);
  const { worn, fresh } = useWardrobe();
  const gift = fresh.length > 0;
  const owl = useRef<HTMLSpanElement>(null);
  const aside = useRef<HTMLSpanElement>(null);
  const line = saying?.lines[0] ?? "";

  const id = saying?.id;
  const beat = saying?.beat;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each thing he reacts to
  useLayoutEffect(() => {
    const node = owl.current;
    if (!node || !beat || reducedMotion()) return;
    node.classList.remove(...Object.values(BEATS));
    playOneShot(node, BEATS[beat]);
  }, [id, beat]);

  const welcome = !!day.comeback && !day.ended;
  useLayoutEffect(() => {
    if (welcome && owl.current && !reducedMotion()) playOneShot(owl.current, BEATS.cheer);
  }, [welcome]);

  // His line has the room the status line takes, and never more: what is
  // under him must not move because he spoke. Before anything is painted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured for each line
  useLayoutEffect(() => {
    const node = aside.current;
    if (node && node.scrollHeight > node.clientHeight + 1) sayShorter();
  }, [line, status.text, welcome]);

  return (
    <button
      type="button"
      id="status-banner"
      className="ollie-says"
      data-tone={status.tone}
      data-face={faceFor(day, status)}
      aria-labelledby="status-banner-text status-banner-open"
      onClick={() => (welcome ? setAddOpen(true) : dayHost.openCoach(gift ? "wardrobe" : undefined))}
    >
      <span className="ollie-home" id="ollie-home" ref={owl} aria-hidden="true">
        <Owl look={worn} gift={gift} />
      </span>
      <span className="ollie-bubble glass" data-aside={line ? "" : undefined}>
        <span className="ollie-line" id="status-banner-text">
          {status.text}
          {welcome ? <span className="ollie-next">{t("day.comebackAction")}</span> : null}
        </span>
        {/* A toast has said the same to a screen reader. */}
        <span className="ollie-aside" id="ollie-aside" ref={aside} aria-hidden="true">
          {line}
        </span>
      </span>
      <span id="status-banner-open" hidden>
        {welcome ? "" : t(gift ? "aiCoach.petGiftLine" : "dashboard.statusBannerAriaLabel")}
      </span>
    </button>
  );
}
