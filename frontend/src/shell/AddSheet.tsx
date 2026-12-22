// The + button's menu (UPGRADE_PLAN.md Phase 3.8g; was static in index.html).
import { type ReactNode, useSyncExternalStore } from "react";
import { closeSheet } from "../components/sheets";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { type AddChoice, getAddOpen, setAddOpen, shellHost, subscribeAdd } from "./shellHost";

const ICONS: Record<AddChoice, ReactNode> = {
  scan: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 012-2h2M20 8V6a2 2 0 00-2-2h-2M4 16v2a2 2 0 002 2h2M20 16v2a2 2 0 01-2 2h-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" /></svg>
  ),
  suggest: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="12" cy="12" r="2.6" fill="currentColor" /></svg>
  ),
  saved: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
  ),
  manual: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
  ),
};
// "saved" is the only way into the Pantry, so it says where it goes.
const CHOICES = [
  { choice: "scan", title: "addSheet.scanTitle", about: "addSheet.scanDesc" },
  { choice: "suggest", title: "addSheet.suggestTitle", about: "addSheet.suggestDesc" },
  { choice: "saved", title: "addSheet.savedTitle", about: "addSheet.savedDesc" },
  { choice: "manual", title: "addSheet.manualTitle", about: "addSheet.manualDesc" },
] as const;

function choose(choice: AddChoice): void {
  // Now, not on React's next turn: what it leads to opens over a closed menu.
  closeSheet("add-sheet");
  setAddOpen(false);
  shellHost.add(choice);
}

export function AddSheet() {
  const t = useT();
  const open = useSyncExternalStore(subscribeAdd, getAddOpen);
  return (
    <Sheet id="add-sheet" open={open} onClose={() => setAddOpen(false)} title={t("addSheet.title")}>
      <div className="add-options">
        {CHOICES.map(({ choice, title, about }) => (
          <button type="button" key={choice} className="add-option" id={`opt-${choice}`} onClick={() => choose(choice)}>
            {ICONS[choice]}
            <div>
              <strong>{t(title)}</strong>
              <span>{t(about)}</span>
            </div>
          </button>
        ))}
      </div>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}
