// "Save as a favourite" under a new entry, typed or scanned, and what to keep it
// as. `at` names the form it stands in.
import { BookmarkIcon } from "../components/icons";
import { useT } from "../i18n";
import type { FavoriteType } from "./manualStore";

interface Props {
  at: "manual" | "scan";
  hidden: boolean;
  on: boolean;
  type: FavoriteType;
  onToggle: (on: boolean) => void;
  onType: (type: FavoriteType) => void;
}

export function FavoriteToggle({ at, hidden, on, type, onToggle, onType }: Props) {
  const t = useT();
  return (
    <>
      <label className="favorite-toggle-row" id={`${at}-save-favorite-row`} hidden={hidden}>
        <span className="favorite-toggle-content">
          <span className="favorite-toggle-icon" aria-hidden="true">
            <BookmarkIcon className="ft-icon-outline" />
            <svg className="ft-icon-fill" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 4h12v16l-6-4-6 4V4z" fill="currentColor" />
            </svg>
          </span>
          <span>{t("scan.saveFavorite")}</span>
        </span>
        <input type="checkbox" id={`${at}-save-favorite`} checked={on} onChange={(e) => onToggle(e.target.checked)} />
      </label>
      <div className="pill-tabs" id={`${at}-favorite-type`} hidden={!on}>
        {(["meal", "product"] as FavoriteType[]).map((kind) => (
          <button key={kind} type="button" className={`pill-tab${type === kind ? " active" : ""}`} data-type={kind} onClick={() => onType(kind)}>
            {t(kind === "meal" ? "saved.typeMeal" : "saved.typeProduct")}
          </button>
        ))}
      </div>
    </>
  );
}
