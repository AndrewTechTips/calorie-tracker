// The one card an account that predates the onboarding sees instead of it
// (UPGRADE_PLAN.md Phase 2.6). It offers what the onboarding added and
// assumes nothing: recalculating opens the onboarding's flow on a
// side-by-side that saves only if the user picks the new numbers, and the
// tips are switched on only if asked. Gone once both are done or it is
// dismissed; see firstStepsModel.ts's showsWhatsNew for who sees it.
import { useEffect, useId, useState } from "react";
import { Button } from "../components/primitives";
import { useChunkT } from "../i18n";
import { readWhatsNew, rememberWhatsNew } from "./firstStepsModel";
import "./onboarding.css";

export interface WhatsNewProps {
  userId: string;
  /** Opens the recalculation. The card folds away meanwhile. */
  onRecalc: () => void;
  /** Switches the tab tips on. */
  onTips: () => void;
  onClosed: () => void;
}

const FOLD_MS = 560;

export function WhatsNew({ userId, onRecalc, onTips, onClosed }: WhatsNewProps) {
  const t = useChunkT("onboarding");
  const titleId = useId();
  const [record, setRecord] = useState(() => readWhatsNew(userId));
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!closing) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(onClosed, reduced ? 0 : FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [closing, onClosed]);

  if (!t) return null;

  const close = (patch: Parameters<typeof rememberWhatsNew>[1]) => {
    setRecord(rememberWhatsNew(userId, patch));
    setClosing(true);
  };

  return (
    <div className={closing ? "fs-fold is-closing" : "fs-fold"}>
      <section className="fs wn glass" aria-labelledby={titleId}>
        <div className="wn-head">
          <svg className="wn-ollie" viewBox="0 0 120 152" aria-hidden="true" focusable="false">
            <use href="#ollie-2d" />
            <use href="#ollie-2d-eyes-happy" />
          </svg>
          <h2 className="fs-title" id={titleId}>
            {t("onboarding.whatsNewTitle")}
          </h2>
          <button type="button" className="fs-hide" onClick={() => close({ closed: true })}>
            {t("onboarding.whatsNewDismiss")}
          </button>
        </div>
        <p className="wn-body">{t("onboarding.whatsNewBody")}</p>
        <div className="wn-actions">
          {record.recalc ? null : (
          <Button
            small
            onClick={() => {
              const next = rememberWhatsNew(userId, { recalc: true });
              setRecord(next);
              setClosing(true);
              onRecalc();
            }}
          >
            {t("onboarding.whatsNewRecalc")}
          </Button>
          )}
          <Button
            small
            variant="ghost"
            className={record.tips ? "wn-tips is-on" : "wn-tips"}
            disabled={record.tips}
            onClick={() => {
              onTips();
              const next = rememberWhatsNew(userId, { tips: true });
              setRecord(next);
              if (next.recalc) setClosing(true);
            }}
          >
            {record.tips ? t("onboarding.whatsNewTipsOn") : t("onboarding.whatsNewTips")}
          </Button>
        </div>
      </section>
    </div>
  );
}
