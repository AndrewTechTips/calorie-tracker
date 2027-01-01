// The sign-in screen. `.auth-screen` itself stays in index.html: session.ts
// shows and hides it, and stage.ts animates it, so neither is rendered here.
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { fileToAvatarDataUrl, isImageFile } from "../lib/avatar";
import { styled } from "../app/screenStyles";
import { auth } from "./supabaseClient";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { couldNotOpen } from "../components/couldNotOpen";
import { changeLanguage, type CoreKey, getLanguage, t, useLanguage, useT } from "../i18n";
import { resolvedTheme, setTheme, subscribeTheme } from "../settings/theme";
import { useAuthView } from "./authStore";
import { Logo } from "../components/Logo";
import { AuthOllie, GoogleLogo, LampFixture, ProofChips } from "./authArt";
import { keepSignupPhoto } from "./profileFill";
import { hideEyes, pullLamp, react, say, setMood } from "./stage";
import { captchaOn, captchaToken, mountCaptcha, resetCaptcha } from "./turnstile";

/** Where Supabase's links and Google come back to. Must be on the project's
 *  Redirect URLs list (Authentication, URL Configuration). */
const here = (): string => window.location.origin + window.location.pathname;

// Supabase's own messages are always English; its codes are stable.
const ERROR_KEYS = {
  invalid_credentials: "auth.errorInvalidCredentials",
  email_not_confirmed: "auth.errorEmailNotConfirmed",
  user_already_exists: "auth.errorUserExists",
  weak_password: "auth.errorWeakPassword",
  same_password: "auth.errorSamePassword",
  over_email_send_rate_limit: "auth.errorRateLimited",
  over_request_rate_limit: "auth.errorRateLimited",
  captcha_failed: "auth.captchaFailed",
} as const;
type MessageKey = (typeof ERROR_KEYS)[keyof typeof ERROR_KEYS] | "auth.errorGeneric" | "auth.resetLinkSent" | "auth.confirmEmail" | "auth.linkExpired";

function errorKey(err: unknown): MessageKey {
  const code = (err as { code?: string } | null)?.code;
  return code && Object.hasOwn(ERROR_KEYS, code) ? ERROR_KEYS[code as keyof typeof ERROR_KEYS] : "auth.errorGeneric";
}

interface Message {
  key: MessageKey;
  good?: boolean;
}

function FormMessage({ id, message }: { id: string; message: Message | null }) {
  const tr = useT();
  return (
    <p id={id} className="form-error" role="alert" hidden={!message} style={message?.good ? { color: "var(--c-protein)" } : undefined}>
      {message ? tr(message.key) : null}
    </p>
  );
}

// ---------------------------------------------------------------------------
// The room: the lamp and the language flag
// ---------------------------------------------------------------------------
const LAMP_HINT_SEEN_KEY = "ironlog_lamp_hint_seen";

function hintSeen(): boolean {
  try {
    return Boolean(localStorage.getItem(LAMP_HINT_SEEN_KEY));
  } catch {
    return false;
  }
}

const isLight = (): boolean => resolvedTheme() === "light";

/** The pull cord: the same theme choice as Settings', from here. It picks the
 *  opposite of what is on screen, so System and AMOLED land somewhere sane. */
function Lamp() {
  const tr = useT();
  const light = useSyncExternalStore(subscribeTheme, isLight);
  const [hint, setHint] = useState<"shown" | "going" | "gone">(() => (hintSeen() ? "gone" : "shown"));

  useEffect(() => {
    if (hint !== "going") return;
    const timer = window.setTimeout(() => setHint("gone"), 450); // .hint-dismissed's transition
    return () => clearTimeout(timer);
  }, [hint]);

  return (
    <button
      type="button"
      id="lamp-toggle"
      className="lamp-toggle"
      aria-pressed={light}
      data-lamp-state={light ? "on" : "off"}
      aria-label={tr("auth.lampToggleAriaLabel")}
      onClick={() => {
        setTheme(light ? "dark" : "light");
        if (hint === "shown") setHint("going");
        try {
          localStorage.setItem(LAMP_HINT_SEEN_KEY, "1");
        } catch {
          /* shown again next time */
        }
        vibrate(15);
        pullLamp();
      }}
    >
      <LampFixture />
      <span className={hint === "going" ? "lamp-hint hint-dismissed" : "lamp-hint"} id="lamp-hint" aria-hidden="true" hidden={hint === "gone"}>
        <span>{tr("auth.lampHint")}</span>
        <span className="lamp-hint-sparkle">✨</span>
      </span>
    </button>
  );
}

const FLAGS = { en: "🇺🇸", ro: "🇷🇴" } as const;

/** The current language's flag; a tap switches to the other. */
function LanguageFlag() {
  const tr = useT();
  const lang = useLanguage();
  const flag = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(lang); // trails `lang` by the pop out
  const popping = useRef(false);

  useEffect(() => {
    if (!popping.current) setShown(lang);
  }, [lang]);

  const toggle = async () => {
    if (popping.current) return;
    const next = getLanguage() === "en" ? "ro" : "en";
    popping.current = true;
    if (!(await changeLanguage(next))) {
      popping.current = false;
      couldNotOpen();
      return;
    }
    const done = () => {
      clearTimeout(unstick);
      popping.current = false;
    };
    // A hidden tab holds the animation's end back.
    const unstick = window.setTimeout(() => {
      setShown(getLanguage());
      done();
    }, 600);
    const out = flag.current?.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(0.35)", opacity: 0 },
      ],
      { duration: 130, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    );
    if (!out) return;
    out.onfinish = () => {
      flushSync(() => setShown(next));
      // Or its held last frame (invisible) stays under everything after it.
      out.cancel();
      const pop = flag.current?.animate(
        [
          { transform: "scale(0.35)", opacity: 0 },
          { transform: "scale(1.1)", opacity: 1, offset: 0.7 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 190, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
      );
      if (pop) pop.onfinish = done;
      else done();
    };
  };

  return (
    <button type="button" className="auth-lang-switcher" id="auth-lang-switcher" aria-label={tr("auth.langSwitcherAriaLabel")} onClick={() => void toggle()}>
      <span className="auth-lang-flag" id="auth-lang-flag" aria-hidden="true" ref={flag}>
        {FLAGS[shown]}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
type Mode = "login" | "signup" | "reset"; // "reset" is the login face, asking for a link

/** Ollie covers his eyes for every password field there is. */
const shy = { onFocus: () => hideEyes(true), onBlur: () => hideEyes(false) };

/** The browser's own idea of a usable address. */
const usable = (input: HTMLInputElement | null): boolean => Boolean(input?.value.trim() && input.checkValidity());

const EMAIL_SETTLE_MS = 550;
const AUTOFILL_MS = 700;

/** What follows an email field, shown once the email is usable and never
 *  folded away again: one field is less of a wall than five. While it is
 *  folded its fields are not `required`, or the browser would refuse the form
 *  over a control it cannot show. */
function useReveal(email: RefObject<HTMLInputElement | null>, secret: RefObject<HTMLInputElement | null>) {
  const [revealed, setRevealed] = useState(false);
  const timer = useRef(0);

  // "ana@e" is already valid to a browser: mid-typing, wait.
  const settle = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(now, EMAIL_SETTLE_MS);
  };
  const now = () => {
    clearTimeout(timer.current);
    if (usable(email.current)) setRevealed(true);
  };

  // A password manager writes both, sometimes after the first paint.
  useEffect(() => {
    const look = () => {
      if (secret.current?.value || usable(email.current)) setRevealed(true);
    };
    look();
    const later = window.setTimeout(look, AUTOFILL_MS);
    return () => {
      clearTimeout(later);
      clearTimeout(timer.current);
    };
  }, [email, secret]);

  return { revealed, setRevealed, field: { onChange: settle, onBlur: now } };
}

function Collapsible({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  return (
    <div className={open ? "auth-collapsible" : "auth-collapsible is-collapsed"} id={id} inert={!open}>
      {children}
    </div>
  );
}

function LoginFace({ mode, setMode, linkFailed }: { mode: Mode; setMode: (mode: Mode) => void; linkFailed: boolean }) {
  const tr = useT();
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const reveal = useReveal(email, password);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(linkFailed ? { key: "auth.linkExpired" } : null);
  const reset = mode === "reset";
  const open = reveal.revealed && !reset;

  // A message is about what was on screen when it came.
  const [about, setAbout] = useState(mode);
  if (about !== mode) {
    setAbout(mode);
    setMessage(null);
  }

  const submit = async () => {
    setMessage(null);
    if (!reset && !reveal.revealed) {
      flushSync(() => reveal.setRevealed(true));
      password.current?.focus();
      return;
    }
    setBusy(true);
    const address = email.current?.value.trim() ?? "";
    try {
      if (reset) {
        const { error } = await auth.resetPasswordForEmail(address, { redirectTo: here() });
        if (error) throw error;
        // Worded to fit both: whether the account exists is not for this screen to say.
        setMessage({ key: "auth.resetLinkSent", good: true });
      } else {
        const { error } = await auth.signInWithPassword({ email: address, password: password.current?.value ?? "" });
        if (error) throw error;
        // session.ts hears about it and opens the app.
      }
    } catch (err) {
      setMessage({ key: errorKey(err) });
      if (!reset) {
        setMood("worried");
        say("auth.ollieError");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      id="login-form"
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <div className="float-field">
        <input ref={email} type="email" id="login-email" required autoComplete="email" placeholder=" " {...reveal.field} />
        <label htmlFor="login-email">{tr("auth.emailLabel")}</label>
      </div>
      <Collapsible id="login-password-wrap" open={open}>
        <div className="float-field">
          <input ref={password} type="password" id="login-password" required={open} autoComplete="current-password" minLength={1} placeholder=" " {...shy} />
          <label htmlFor="login-password">{tr("auth.passwordLabel")}</label>
        </div>
      </Collapsible>
      <Collapsible id="forgot-password-wrap" open={mode === "login"}>
        <button type="button" id="forgot-password-link" className="link-btn" onClick={() => setMode("reset")}>
          {tr("auth.forgotPassword")}
        </button>
      </Collapsible>
      <FormMessage id="login-error" message={message} />
      <button type="submit" id="login-submit" className="btn btn-primary btn-block" disabled={busy}>
        {reset ? tr("auth.submitReset") : tr("auth.submitLogin")}
      </button>
    </form>
  );
}

function PhotoPicker({ photo, setPhoto }: { photo: string | null; setPhoto: Dispatch<SetStateAction<string | null>> }) {
  const tr = useT();
  const input = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file || !isImageFile(file)) return;
    try {
      setPhoto(await fileToAvatarDataUrl(file));
    } catch {
      showToast(t("auth.avatarError"), "error");
    }
  };

  return (
    <div className="avatar-picker-row">
      <button type="button" id="avatar-picker" className="avatar-picker" aria-label={tr("auth.avatarPickerAriaLabel")} onClick={() => input.current?.click()}>
        <span className="avatar-picker-ring">
          {photo ? (
            <img id="avatar-picker-img" className="avatar-picker-img" alt="" src={photo} />
          ) : (
            <svg id="avatar-picker-placeholder" className="avatar-picker-placeholder" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="32" fill="var(--glass-bg-strong)" />
              <circle cx="32" cy="26" r="11" fill="var(--text-dim)" />
              <path d="M10 58c2-13 12-20 22-20s20 7 22 20" fill="var(--text-dim)" />
            </svg>
          )}
        </span>
        <span className="avatar-picker-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </span>
      </button>
      <input
        ref={input}
        type="file"
        id="avatar-picker-input"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // the same photo can be picked again
          void pick(file);
        }}
      />
    </div>
  );
}

/** Inside the checkbox's label; a tap must not tick it. */
function LegalLink({ id, doc, label }: { id: string; doc: "terms" | "privacy"; label: CoreKey & ("auth.consentTermsLink" | "auth.consentPrivacyLink") }) {
  const tr = useT();
  return (
    <button
      type="button"
      className="auth-consent-link"
      id={id}
      onClick={(e) => {
        e.stopPropagation();
        styled(import("../settings/mount"))
          .then((mod) => {
            mod.ensureAccountSheets();
            mod.openLegal(doc);
          })
          .catch(() => showToast(t("common.openFailed"), "error"));
      }}
    >
      {tr(label)}
    </button>
  );
}

function SignupFace({ mode }: { mode: Mode }) {
  const tr = useT();
  const name = useRef<HTMLInputElement>(null);
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const captcha = useRef<HTMLDivElement>(null);
  const reveal = useReveal(email, password);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const [about, setAbout] = useState(mode);
  if (about !== mode) {
    setAbout(mode);
    setMessage(null);
  }

  // Not before the face is seen: logging in alone never contacts Cloudflare.
  const [seen, setSeen] = useState(false);
  if (mode === "signup" && !seen) setSeen(true);
  useEffect(() => (seen && captcha.current ? mountCaptcha(captcha.current) : undefined), [seen]);

  const submit = async () => {
    setMessage(null);
    if (!reveal.revealed) {
      flushSync(() => reveal.setRevealed(true));
      password.current?.focus();
      return;
    }
    setBusy(true);
    const fullName = name.current?.value.trim() ?? "";
    try {
      keepSignupPhoto(photo); // session.ts hears of the account before signUp() answers
      const { data, error } = await auth.signUp({
        email: email.current?.value.trim() ?? "",
        password: password.current?.value ?? "",
        options: {
          captchaToken: captchaToken(),
          emailRedirectTo: here(),
          data: fullName ? { full_name: fullName } : undefined,
        },
      });
      if (error) throw error;
      // No session: the project asks for the email to be confirmed first.
      if (!data.session) {
        keepSignupPhoto(null);
        setMessage({ key: "auth.confirmEmail", good: true });
      }
    } catch (err) {
      keepSignupPhoto(null);
      setMessage({ key: errorKey(err) });
      setMood("worried");
      say("auth.ollieError");
    } finally {
      setBusy(false);
      resetCaptcha();
    }
  };

  return (
    <form
      id="signup-form"
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <PhotoPicker photo={photo} setPhoto={setPhoto} />
      {/* A nickname, not a contact: every autofill suggestion for it would be
          wrong, and covers the field. */}
      <div className="float-field">
        <input
          ref={name}
          type="text"
          id="signup-name"
          required
          maxLength={40}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore="true"
          placeholder=" "
        />
        <label htmlFor="signup-name">{tr("auth.usernameLabel")}</label>
      </div>
      <div className="float-field">
        <input ref={email} type="email" id="signup-email" required autoComplete="email" placeholder=" " {...reveal.field} />
        <label htmlFor="signup-email">{tr("auth.emailLabel")}</label>
      </div>
      <Collapsible id="signup-details-wrap" open={reveal.revealed}>
        {/* One child: .auth-collapsible folds its first grid row only. */}
        <div className="auth-collapsible-inner">
          <div className="float-field">
            <input ref={password} type="password" id="signup-password" required={reveal.revealed} autoComplete="new-password" minLength={8} placeholder=" " {...shy} />
            <label htmlFor="signup-password">{tr("auth.passwordLabel")}</label>
          </div>
          {captchaOn && (
            <div id="turnstile-container">
              <div className="turnstile-widget-row">
                <div id="turnstile-widget" ref={captcha} />
              </div>
            </div>
          )}
          <label className="auth-consent-row" htmlFor="signup-consent-checkbox">
            <input type="checkbox" id="signup-consent-checkbox" required={reveal.revealed} />
            <span className="auth-consent-text">
              {tr("auth.consentPrefix")} <LegalLink id="signup-consent-terms-link" doc="terms" label="auth.consentTermsLink" /> {tr("auth.consentAnd")}{" "}
              <LegalLink id="signup-consent-privacy-link" doc="privacy" label="auth.consentPrivacyLink" />.
            </span>
          </label>
        </div>
      </Collapsible>
      <FormMessage id="signup-error" message={message} />
      <button type="submit" id="signup-submit" className="btn btn-primary btn-block" disabled={busy}>
        {tr("auth.submitSignup")}
      </button>
    </form>
  );
}

function GoogleButton() {
  const tr = useT();
  const [busy, setBusy] = useState(false);

  // Back from Google's page without signing in: browsers bring this page back
  // exactly as it was left, button and all.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  return (
    <button
      type="button"
      id="google-auth-btn"
      className="btn-google"
      aria-label={tr("auth.continueWithGoogleAria")}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { error } = await auth.signInWithOAuth({ provider: "google", options: { redirectTo: here() } });
          if (error) throw error;
        } catch (err) {
          setBusy(false);
          showToast(t(errorKey(err)), "error");
        }
      }}
    >
      <GoogleLogo />
      <span>{tr("auth.continueWithGoogle")}</span>
    </button>
  );
}

function Forms({ linkFailed }: { linkFailed: boolean }) {
  const tr = useT();
  const [mode, setMode] = useState<Mode>("login");
  const side = mode === "signup" ? "signup" : "login";
  const viewport = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);

  // Both faces are out of the flow (they share a spot for the flip), so the
  // card takes its height from the one showing.
  useLayoutEffect(() => {
    const face = side === "signup" ? back.current : front.current;
    const resize = () => {
      if (viewport.current && face) viewport.current.style.height = `${face.scrollHeight}px`;
    };
    resize();
    if (!face) return;
    const watch = new ResizeObserver(resize);
    watch.observe(face);
    return () => watch.disconnect();
  }, [side]);

  const tab = (to: "login" | "signup", label: string) => (
    <button
      type="button"
      className={mode === to ? "auth-tab active" : "auth-tab"}
      data-tab={to}
      aria-pressed={mode === to}
      onClick={() => {
        setMode(to);
        react();
        say(to === "signup" ? "auth.ollieSignup" : "auth.ollieLogin");
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <GoogleButton />
      <div className="auth-divider" role="presentation">
        <span>{tr("auth.orDivider")}</span>
      </div>
      <div className="auth-tabs" id="auth-tabs" data-active={side}>
        <span className="auth-tabs-thumb" aria-hidden="true" />
        {tab("login", tr("auth.tabLogin"))}
        {tab("signup", tr("auth.tabSignup"))}
      </div>
      <div className="auth-flip-viewport" id="auth-flip-viewport" data-active={side} ref={viewport}>
        <div className="auth-flip-inner" id="auth-flip-inner">
          <div className="auth-face auth-face-front" ref={front} inert={side === "signup"}>
            <LoginFace mode={mode} setMode={setMode} linkFailed={linkFailed} />
          </div>
          <div className="auth-face auth-face-back" ref={back} inert={side !== "signup"}>
            <SignupFace mode={mode} />
          </div>
        </div>
      </div>
    </>
  );
}

/** What a password-reset link opens: this and nothing else. */
function NewPassword() {
  const tr = useT();
  const password = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const submit = async () => {
    setMessage(null);
    setBusy(true);
    try {
      // session.ts hears USER_UPDATED and opens the app.
      const { error } = await auth.updateUser({ password: password.current?.value ?? "" });
      if (error) throw error;
    } catch (err) {
      setMessage({ key: errorKey(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      id="new-password-form"
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <p className="auth-recovery-hint">{tr("auth.setNewPasswordHint")}</p>
      <div className="float-field">
        <input ref={password} type="password" id="new-password-input" required minLength={8} autoComplete="new-password" placeholder=" " {...shy} />
        <label htmlFor="new-password-input">{tr("auth.newPasswordLabel")}</label>
      </div>
      <FormMessage id="new-password-error" message={message} />
      <button type="submit" id="new-password-submit" className="btn btn-primary btn-block" disabled={busy}>
        {tr("auth.setNewPasswordBtn")}
      </button>
    </form>
  );
}

export function AuthScreen({ onReady }: { onReady: () => void }) {
  const { form, linkFailed, visit } = useAuthView();

  // Once: the island is mounted for good. (StrictMode runs it twice in development.)
  const told = useRef(false);
  useLayoutEffect(() => {
    if (told.current) return;
    told.current = true;
    onReady();
  }, [onReady]);

  return (
    <>
      {/* Ten, and no more: each is an animation a cheap phone pays for. */}
      <div className="auth-motes" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: ten identical specks, never reordered
          <span key={i} />
        ))}
      </div>
      <Lamp />
      <div className="lamp-screen-glow" aria-hidden="true" />
      <LanguageFlag />
      {/* Ollie sits on the card's top edge, so he is placed against this and
          not the screen, whose height changes with the keyboard. */}
      <div className="auth-stage">
        <AuthOllie />
        <div className="auth-card glass auth-card-enter">
          <div className="brand">
            <Logo className="brand-mark" />
            <h1>Iron Log</h1>
          </div>
          <ProofChips />
          {form === "recovery" ? <NewPassword key={visit} /> : <Forms key={`${visit}-${linkFailed}`} linkFailed={linkFailed} />}
        </div>
      </div>
    </>
  );
}
