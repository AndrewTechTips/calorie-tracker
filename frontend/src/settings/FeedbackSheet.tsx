// "Tell us what's not working", from Settings. What is written waits here if
// the sheet is closed or the sending fails, until it is sent or someone else
// signs in.
import { useEffect, useId, useState } from "react";
import { api } from "../api/api";
import { SegmentedToggle } from "../components/SegmentedToggle";
import { Sheet, SheetClose } from "../components/Sheet";
import { showToast } from "../components/toast";
import { onAccountChange, thisVisit } from "../data/accountStorage";
import { useLanguage, useT } from "../i18n";
import { getView } from "../shell/views";
import { CONTACT_EMAIL } from "./legalContent";
import { closeFeedback, useAccountSheets } from "./sheetStore";

type Kind = "problem" | "idea" | "other";
const LONGEST = 2000;

const HINTS = {
  problem: "settings.feedbackProblemHint",
  idea: "settings.feedbackIdeaHint",
  other: "settings.feedbackOtherHint",
} as const;

export function FeedbackSheet() {
  const { feedback } = useAccountSheets();
  const t = useT();
  const language = useLanguage();
  const field = useId();
  const [kind, setKind] = useState<Kind>("problem");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (feedback) setFailed(null);
  }, [feedback]);
  useEffect(
    () =>
      onAccountChange(() => {
        setKind("problem");
        setMessage("");
      }),
    [],
  );

  const said = message.trim();
  const send = async () => {
    if (!said || busy) return;
    const here = thisVisit();
    setBusy(true);
    setFailed(null);
    try {
      await api.sendFeedback({
        kind,
        message: said,
        screen: getView(),
        build: (import.meta.url.split(/[?#]/)[0]?.split("/").pop() ?? "").slice(0, 40),
        browser: navigator.userAgent.slice(0, 200),
        language,
      });
      if (!here()) return;
      setMessage("");
      closeFeedback();
      showToast(t("settings.feedbackSent"), "success");
    } catch (error) {
      if (here()) setFailed(error instanceof Error && error.message ? error.message : t("apiErrors.server"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet id="feedback-sheet" open={feedback} onClose={closeFeedback} title={t("settings.feedbackTitle")}>
      <div className="feedback-kinds">
        <SegmentedToggle
          id="feedback-kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "problem", label: t("settings.feedbackProblem"), thumbVar: "--c-calories-rgb" },
            { value: "idea", label: t("settings.feedbackIdea"), thumbVar: "--c-water-rgb" },
            { value: "other", label: t("settings.feedbackOther"), thumbVar: "--c-fats-rgb" },
          ]}
        />
      </div>
      <label className="field" htmlFor={field}>
        <span>{t(HINTS[kind])}</span>
        <textarea id={field} rows={6} maxLength={LONGEST} value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <p className="settings-hint">{t("settings.feedbackWhatWeGet")}</p>
      {failed ? (
        <p className="feedback-failed" role="alert">
          {failed} {t("settings.feedbackFailed")} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      ) : null}
      <button type="button" className="btn btn-primary btn-block" disabled={!said || busy} onClick={send}>
        {busy ? t("settings.feedbackSending") : t("settings.feedbackSend")}
      </button>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}
