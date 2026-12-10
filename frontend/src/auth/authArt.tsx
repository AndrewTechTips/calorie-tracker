// The sign-in screen's drawings. Markup only; the CSS and stage.ts move them.
import { useT } from "../i18n";

export function LampFixture() {
  return (
    <svg className="lamp-fixture" viewBox="0 0 80 108" aria-hidden="true">
      <defs>
        <linearGradient id="lampShadeGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--lamp-shade-hi)" />
          <stop offset="55%" stopColor="var(--lamp-shade-mid)" />
          <stop offset="100%" stopColor="var(--lamp-shade-lo)" />
        </linearGradient>
        <radialGradient id="lampInnerGrad" cx="50%" cy="15%" r="85%">
          <stop offset="0%" stopColor="var(--lamp-inner-hi)" />
          <stop offset="100%" stopColor="var(--lamp-inner-lo)" />
        </radialGradient>
        <radialGradient id="lampBulbGrad" cx="42%" cy="38%" r="65%">
          <stop offset="0%" stopColor="#fffdf5" />
          <stop offset="60%" stopColor="var(--lamp-bulb-color)" />
          <stop offset="100%" stopColor="var(--lamp-bulb-color-edge)" />
        </radialGradient>
        <filter id="lampGlowBlur" x="-120%" y="-120%" width="340%" height="340%">
          <feGaussianBlur stdDeviation="4.2" />
        </filter>
      </defs>
      <rect x="34" y="0" width="12" height="6" rx="2" fill="var(--lamp-metal)" />
      <rect x="30" y="4" width="20" height="5" rx="2.5" fill="var(--lamp-metal-dark)" />
      <g className="lamp-swing">
        <line x1="40" y1="9" x2="40" y2="34" stroke="var(--lamp-flex)" strokeWidth="2.4" />
        <path className="lamp-shade-body" d="M12 46 C12 26 24 13 40 13 C56 13 68 26 68 46 L68 50 L12 50 Z" fill="url(#lampShadeGrad)" stroke="var(--lamp-shade-stroke)" strokeWidth="1" />
        <path className="lamp-shade-highlight" d="M20 40 C20 26 28 17 38 15 C31 19 25 28 25 40 Z" fill="var(--lamp-shade-hi)" opacity="0.55" />
        <ellipse cx="40" cy="50" rx="28" ry="5.5" fill="var(--lamp-metal)" />
        <ellipse className="lamp-inner-glow" cx="40" cy="49.5" rx="24" ry="4" fill="url(#lampInnerGrad)" />
        <line x1="40" y1="50" x2="40" y2="60" stroke="var(--lamp-flex)" strokeWidth="1.6" />
        <circle className="lamp-glow-halo" cx="40" cy="68" r="17" filter="url(#lampGlowBlur)" fill="var(--lamp-bulb-color)" />
        <circle className="lamp-bulb" cx="40" cy="68" r="8.5" fill="url(#lampBulbGrad)" />
        <path className="lamp-filament" d="M36 64 q4 3 0 6 q4 3 0 6" fill="none" stroke="#a5601f" strokeWidth="1" opacity="0.6" />
        <line className="lamp-cord-string" x1="40" y1="76" x2="40" y2="98" stroke="var(--lamp-cord)" strokeWidth="1.6" />
        <circle className="lamp-cord-knob" cx="40" cy="101" r="4.5" fill="var(--lamp-metal)" stroke="var(--lamp-metal-dark)" strokeWidth="1" />
      </g>
    </svg>
  );
}

export function GoogleLogo() {
  return (
    <svg className="google-logo" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.9-2.26 5.36-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
        </svg>
  );
}

/** Ollie on the card's edge, from index.html's #ollie-2d symbols, and his
 *  bubble (which only repeats what the form says, so it is not announced). */
export function AuthOllie() {
  return (
    <div className="auth-ollie" id="auth-ollie" data-mood="content" aria-hidden="true">
      <svg className="auth-ollie-svg" aria-hidden="true" viewBox="0 0 120 152">
        <use className="ao-rest ao-rest-l" href="#ollie-2d-wing-l"/>
        <use className="ao-rest ao-rest-r" href="#ollie-2d-wing-r"/>
        <use className="ao-base" href="#ollie-2d"/>
        <use className="ao-eyes ao-eyes-open" href="#ollie-2d-eyes-open"/>
        <use className="ao-eyes ao-eyes-happy" href="#ollie-2d-eyes-happy"/>
        <use className="ao-eyes ao-eyes-sick" href="#ollie-2d-eyes-sick"/>
        <use className="ao-brows" href="#ollie-2d-brows"/>
        <use className="ao-cover ao-cover-l" href="#ollie-2d-wing-l"/>
        <use className="ao-cover ao-cover-r" href="#ollie-2d-wing-r"/>
      </svg>
      <div className="auth-ollie-bubble" id="auth-ollie-bubble" hidden>
        <span id="auth-ollie-bubble-text" />
      </div>
    </div>
  );
}

/** One at a time, in CSS (three animation delays). */
export function ProofChips() {
  const tr = useT();
  return (
    <div className="auth-proof" aria-hidden="true">
        <span className="auth-proof-chip">
          <svg className="auth-proof-icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2.6" y="7.8" width="18.8" height="11.6" rx="2.6"/>
            <path d="M8.7 7.8 10.2 5.2h3.6l1.5 2.6"/>
            <circle cx="12" cy="13.6" r="3.3"/>
          </svg>
          <span>{tr("auth.proof1")}</span>
        </span>
        <span className="auth-proof-chip">
          <svg className="auth-proof-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20.2 12.2a6 6 0 0 0-8.5-8.5L5 10.6V19h8.4z"/>
            <path d="M16 8 2.6 21.4"/>
            <path d="M17.4 15H9"/>
          </svg>
          <span>{tr("auth.proof2")}</span>
        </span>
        <span className="auth-proof-chip">
          <svg className="auth-proof-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 16.8 9 10.8l4 4 8-8"/>
            <path d="M15.6 6.8H21v5.4"/>
          </svg>
          <span>{tr("auth.proof3")}</span>
        </span>
      </div>
  );
}
