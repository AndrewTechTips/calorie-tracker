// How an exercise is done: what it works, three steps and a tip, and what the
// person did with it before.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sheet, SheetClose } from "../components/Sheet";
import { type Lang, useLanguage } from "../i18n";
import { drawTrendLine } from "../lib/charts";
import { exerciseNamed } from "./exercises/find";
import { groupOfSet, pastOf, type Sessions, strengthOverTime } from "./history";
import { equipmentOf, groupName, listed, muscleName, number, pastLine, shownName, useGT } from "./i18n";
import { closeInfo, useInfo } from "./infoStore";
import { todayIso } from "./sessionModel";
import { useSessions } from "./useSessions";

const WORDS: Record<Lang, () => Promise<{ HOWTO: Record<string, string> }>> = {
  en: () => import("./exercises/howto.en"),
  ro: () => import("./exercises/howto.ro"),
};

/** The steps in the language in use, or null while they are on their way (or
 *  could not be: offline, never opened before). */
function useHowTo(id: string | undefined): string[] | null {
  const lang = useLanguage();
  const [all, setAll] = useState<{ lang: Lang; HOWTO: Record<string, string> } | null>(null);
  useEffect(() => {
    if (!id || all?.lang === lang) return;
    let live = true;
    WORDS[lang]().then(
      ({ HOWTO }) => live && setAll({ lang, HOWTO }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [id, lang, all]);
  const text = id && all?.lang === lang ? all.HOWTO[id] : undefined;
  return text ? text.split("|") : null;
}

function Growth({ name, open }: { name: string; open: boolean }) {
  const t = useGT();
  const chart = useRef<SVGSVGElement>(null);
  const points = strengthOverTime(useSessions() as Sessions, name);
  const drawn = points.length > 1;
  // Drawn at the width it has once the sheet is up.
  useLayoutEffect(() => {
    if (open && drawn && chart.current) drawTrendLine(chart.current, points, "est");
  });
  if (!drawn) return null;
  return (
    <section className="gym-growth">
      <h3 className="gym-label">{t("gym.grew")}</h3>
      <svg className="gym-growth-chart" viewBox="0 0 200 48" ref={chart} aria-hidden="true" />
      <p className="gym-quiet">{t("gym.grewSub", { kg: number(Math.round(Math.max(...points.map((p) => p.est)))) })}</p>
    </section>
  );
}

export function ExerciseInfo() {
  const t = useGT();
  const { name, open } = useInfo();
  const sessions = useSessions() as Sessions;
  const exercise = exerciseNamed(name);
  const steps = useHowTo(open ? exercise?.id : undefined);
  const lang = useLanguage();
  const past = name ? pastOf(sessions, name)[0] : undefined;
  const group = name ? groupOfSet({ exercise_name: name, category: past?.sets[0]?.category }) : null;
  const [main, ...helpers] = exercise?.muscles ?? [];

  return (
    <Sheet id="exercise-info-sheet" open={open} onClose={closeInfo} title={name ? shownName(name) : ""}>
      <p className="gym-quiet gym-info-sub">
        {exercise ? [lang === "ro" ? exercise.en : null, equipmentOf(exercise)].filter(Boolean).join(", ") : [t("gym.yourOwn"), group ? groupName(group).toLowerCase() : null].filter(Boolean).join(", ")}
      </p>
      {main ? (
        <p className="gym-info-muscles">
          {t("gym.worksMostly", { muscle: muscleName(main) })} {helpers.length ? t("gym.helps", { muscles: listed(helpers.map(muscleName)) }) : null}
        </p>
      ) : null}
      {steps ? (
        <>
          <h3 className="gym-label">{t("gym.howTitle")}</h3>
          <ol className="gym-steps">
            {steps.slice(0, 3).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="gym-tip">{steps[3]}</p>
        </>
      ) : null}
      {past ? <p className="gym-quiet">{pastLine(past, exercise?.unit ?? "kg", todayIso())}</p> : null}
      {name ? <Growth name={name} open={open} /> : null}
      <SheetClose className="btn btn-primary btn-block">{t("gym.gotIt")}</SheetClose>
    </Sheet>
  );
}
