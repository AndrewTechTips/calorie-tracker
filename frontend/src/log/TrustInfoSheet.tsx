// What the scan review's trust badges mean (UPGRADE_PLAN.md Phase 3.8f; was
// static in index.html).
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { GLYPH_CUSTOM, GLYPH_ESTIMATE, GLYPH_MANUAL, GLYPH_VERIFIED } from "./IngredientsView";

// "Your label" first: it outranks a database. A label describes this exact
// product, the database an average of its kind (IngredientsView's trustOf).
const TIERS = [
  { cls: "custom", glyph: GLYPH_CUSTOM, title: "scan.trustInfoCustomTitle", body: "scan.trustInfoCustomBody" },
  { cls: "verified", glyph: GLYPH_VERIFIED, title: "scan.trustInfoDbTitle", body: "scan.trustInfoDbBody" },
  { cls: "estimate", glyph: GLYPH_ESTIMATE, title: "scan.trustInfoAiTitle", body: "scan.trustInfoAiBody" },
  { cls: "manual", glyph: GLYPH_MANUAL, title: "scan.trustInfoManualTitle", body: "scan.trustInfoManualBody" },
] as const;

function Glyph({ className, svg }: { className: string; svg: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icons from IngredientsView, never user content
  return <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function TrustInfoSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Sheet id="trust-info-sheet-overlay" open={open} onClose={onClose} label={t("scan.trustInfoTitle")} sheetClassName="sheet glass card-info-sheet">
      <div className="card-info-sheet-header">
        <Glyph className="card-info-sheet-icon card-icon-badge" svg={GLYPH_VERIFIED} />
        <h2>{t("scan.trustInfoTitle")}</h2>
        <SheetClose className="card-info-sheet-close" label={t("common.close")}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </SheetClose>
      </div>
      <p className="card-info-sheet-body">{t("scan.trustInfoIntro")}</p>
      <div className="trust-info-list">
        {TIERS.map((tier) => (
          <div className="trust-info-row" key={tier.cls}>
            <Glyph className={`trust-info-icon ${tier.cls}`} svg={tier.glyph} />
            <span className="trust-info-text">
              <strong>{t(tier.title)}</strong>
              <span>{t(tier.body)}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="trust-info-footnote">{t("scan.trustInfoFootnote")}</p>
    </Sheet>
  );
}
