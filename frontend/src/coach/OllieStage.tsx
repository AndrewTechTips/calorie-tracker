// Ollie's scene in the AI Coach sheet (was
// static markup in index.html driven by js/ollie3d.js): the moonlit grove
// behind him, the <model-viewer>, and his speech bubble. Rendered once and
// never re-rendered except for the mood and the bubble: everything that
// MOVES here (the animation clip, the model's src, the poke squash, the
// parallax transform) is ollie3d.ts's, written straight to the elements, and
// none of it may be rendered from React or a re-render would undo it.
import { type DetailedHTMLProps, type HTMLAttributes, type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../i18n";
import OLLIE_GLB from "./ollie.glb?url";
import { HEAD_TOP } from "./framing";
import { CAMERA_MAX, CAMERA_MIN, type ModelViewerElement, PetController } from "./ollie3d";
import { getPet, type Mood, subscribePet } from "./petModel";
import { bubbleFadedOut, dismissBubble, getBubble, subscribeBubble } from "./speechBubble";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "model-viewer": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & Record<string, unknown>;
    }
  }
}

/** The moods he looks sleepy in. Never ill or in pain: nobody is to feel
 *  guilty about an owl. */
const TIRED: ReadonlySet<Mood> = new Set(["worried", "sick"]);

const speaking = () => getBubble().phase !== "hidden";
/** How long a line waits for him to be there to say it. */
const MODEL_WAIT_MS = 2000;

/** He has something to say and is not on the screen: his 3D model did not
 *  load (offline, no WebGL), or is slow to. model-viewer shows what is inside
 *  it only once it has, so without this his answers were never seen. */
function useOllieMissing(modelRef: RefObject<HTMLElement | null>): boolean {
  const hasLine = useSyncExternalStore(subscribeBubble, speaking);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const model = modelRef.current as ModelViewerElement | null;
    if (!model) return;
    const arrived = () => setMissing(false);
    const failed = () => setMissing(!model.loaded);
    model.addEventListener("load", arrived);
    model.addEventListener("error", failed);
    const wait = hasLine && !model.loaded ? setTimeout(failed, MODEL_WAIT_MS) : undefined;
    return () => {
      model.removeEventListener("load", arrived);
      model.removeEventListener("error", failed);
      clearTimeout(wait);
    };
  }, [modelRef, hasLine]);
  return missing;
}

/** The one bubble, inside the hotspot model-viewer positions on his head. A
 *  new line remounts it (its key), which replays the pop. */
function SpeechBubble() {
  const bubble = useSyncExternalStore(subscribeBubble, getBubble);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a tap only dismisses early; every line fades out on its own
    // biome-ignore lint/a11y/noStaticElementInteractions: same; the bubble is the one hit target in the hotspot
    <div
      key={bubble.key}
      className={`ollie-speech-bubble${bubble.phase === "shown" ? " ollie-bubble-pop" : ""}${bubble.phase === "out" ? " ollie-bubble-out" : ""}${bubble.error ? " ollie-speech-bubble-error" : ""}`}
      id="ollie-speech-bubble"
      hidden={bubble.phase === "hidden"}
      onClick={dismissBubble}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && bubble.phase === "out") bubbleFadedOut(bubble.key);
      }}
    >
      <div className="ollie-speech-bubble-typing" id="ollie-speech-bubble-typing" hidden={!bubble.typing}>
        <span />
        <span />
        <span />
      </div>
      <p className="ollie-speech-bubble-text" id="ollie-speech-bubble-text" hidden={bubble.typing}>
        {bubble.text}
      </p>
    </div>
  );
}

export function OllieStage() {
  const t = useT();
  const mood = useSyncExternalStore(subscribePet, () => getPet().mood);
  const modelRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const ambientRef = useRef<HTMLDivElement>(null);
  const missing = useOllieMissing(modelRef);

  useLayoutEffect(() => PetController.setTired(TIRED.has(mood)), [mood]);

  // Layout effect: attached before the browser paints, so an open asked for
  // in the same task finds the model.
  useLayoutEffect(() => {
    if (!modelRef.current || !stageRef.current) return;
    return PetController.attach({
      model: modelRef.current as ModelViewerElement,
      stage: stageRef.current,
      ambient: ambientRef.current,
    });
  }, []);

  return (
    <>
      {/* The grove (assets/ollie_grove_bg.svg, painted once) sits behind the
          stage at the same z-index, so the model's transparent canvas shows
          it through: Ollie stands IN it. Only the fireflies move, on
          transform and opacity. */}
      <div className="ollie-ambient-bg" id="ollie-ambient-bg" ref={ambientRef} aria-hidden="true">
        <div className="ollie-ambient-particles">
          {Array.from({ length: 12 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: twelve identical fireflies, placed by :nth-child
            <span key={i} />
          ))}
        </div>
        <div className="ollie-ambient-vignette" />
      </div>

      {/* The stage owns the poke squash; the model itself is only ever moved
          by its own camera and its own clips. */}
      <div className="ollie-3d-stage" id="ollie-3d-stage" ref={stageRef}>
        {/* data-src, not src: ollie3d.ts sets src on the first open (and
            drops it after a long close) so boot never decodes the model.
            The orbit is locked near horizontal and snaps back; the 3D
            bubble is a hotspot, so it follows his head as the camera
            moves. data-position is just over his headband, between
            his ears; it does not follow a hop. data-normal faces the
            camera: an upward normal failed model-viewer's facing test and
            dimmed the bubble to 25% (CSS also pins --min-hotspot-opacity). */}
        <model-viewer
          ref={modelRef}
          id="ollie-3d-model"
          className="ollie-3d-model"
          data-src={OLLIE_GLB}
          alt={t("aiCoach.ollieAlt")}
          camera-controls=""
          disable-zoom=""
          disable-pan=""
          disable-tap=""
          camera-target="0m 0.8m 0m"
          touch-action="pan-y"
          interaction-prompt="none"
          environment-image="neutral"
          shadow-intensity="1"
          shadow-softness="0.65"
          exposure="1.05"
          camera-orbit="0deg 80deg 4m"
          min-camera-orbit={CAMERA_MIN}
          max-camera-orbit={CAMERA_MAX}
          field-of-view="30deg"
          animation-name="idle"
          animation-crossfade-duration="400"
          autoplay={true}
          loading="eager"
        >
          <div slot="hotspot-speech" className="ollie-speech-hotspot" data-position={`0 ${HEAD_TOP} 0.2`} data-normal="0 0 1">
            {!missing && <SpeechBubble />}
          </div>
        </model-viewer>
        {missing && (
          <div className="ollie-speech-alone">
            <SpeechBubble />
          </div>
        )}
      </div>
    </>
  );
}
