// The Discover card and the detail sheets' hero image (UPGRADE_PLAN.md Phase
// 3.3a; was buildCard() and setDetailImage() in js/discover.js). Same markup
// and classes, so style.css styles them unchanged.
//
// Photos are hotlinked third-party content (Wikimedia, wger, Open Food
// Facts). Until one paints, a CSS shimmer shows (discover-card-image-loading);
// if it fails, or there is none, the category's own icon takes its place,
// never the browser's broken-image glyph. Offline, sw.js answers a media miss
// with a failing response so the same fallback runs.
import { useState } from "react";
import { ICONS, iconTint } from "./art";
import { tagLabel } from "./labels";

/** The icon placeholder: the class plus its tint, with the icon's SVG. */
export function ArtPlaceholder({ className, iconKey }: { className: string; iconKey: string }) {
  return (
    <div
      className={`${className} discover-icon-${iconTint(iconKey)}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: constant markup authored in art.ts, never data
      dangerouslySetInnerHTML={{ __html: ICONS[iconKey] ?? "" }}
    />
  );
}

/** A photo that falls back to its placeholder when it fails. Keyed by the
 *  caller on the URL, so a new photo starts over. */
export function Photo({ src, className, placeholderClass, iconKey, lazy }: { src: string; className: string; placeholderClass: string; iconKey: string; lazy: boolean }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  if (state === "failed") return <ArtPlaceholder className={placeholderClass} iconKey={iconKey} />;
  return (
    <img
      className={state === "loading" ? `${className} discover-card-image-loading` : className}
      src={src}
      alt=""
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      onLoad={() => setState("loaded")}
      onError={() => setState("failed")}
    />
  );
}

export interface DiscoverCardProps {
  imageUrl: string | null | undefined;
  iconKey: string;
  name: string;
  meta: string;
  tags?: readonly string[];
  badge?: string;
  className?: string;
  ariaLabel?: string;
  onClick: () => void;
}

export function DiscoverCard({ imageUrl, iconKey, name, meta, tags, badge, className, ariaLabel, onClick }: DiscoverCardProps) {
  return (
    <button type="button" className={className ? `discover-card ${className}` : "discover-card"} aria-label={ariaLabel} onClick={onClick}>
      {imageUrl ? (
        <Photo key={imageUrl} src={imageUrl} className="discover-card-image" placeholderClass="discover-card-image-placeholder" iconKey={iconKey} lazy />
      ) : (
        <ArtPlaceholder className="discover-card-image-placeholder" iconKey={iconKey} />
      )}
      {badge ? <span className="discover-card-badge">{badge}</span> : null}
      {/* Tags first (a category cue at a glance), then the name, then the
          meta line; the block overlays the photo's bottom edge. */}
      <div className="discover-card-body">
        {tags?.length ? (
          <div className="discover-card-tags">
            {tags.slice(0, 2).map((tag) => (
              <span key={tag} className="discover-card-tag">
                {tagLabel(tag)}
              </span>
            ))}
          </div>
        ) : null}
        <span className="discover-card-name">{name}</span>
        <span className="discover-card-meta">{meta}</span>
      </div>
    </button>
  );
}

/** The hero at the top of a detail sheet: the photo, or the icon. */
export function DetailHero({ imageUrl, iconKey, children }: { imageUrl: string | null | undefined; iconKey: string; children?: React.ReactNode }) {
  return (
    <div className="discover-detail-hero">
      {imageUrl ? (
        <Photo key={imageUrl} src={imageUrl} className="discover-detail-image" placeholderClass="discover-detail-image-placeholder" iconKey={iconKey} lazy={false} />
      ) : (
        <ArtPlaceholder className="discover-detail-image-placeholder" iconKey={iconKey} />
      )}
      {children}
    </div>
  );
}
