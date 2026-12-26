// What Ollie has on, for the 2D ones of him: index.html's #wear- symbols, in
// the same coordinates as #ollie-2d. A cape hangs behind him, so it is drawn
// first; the rest goes over him. What he holds moves with his left wing.
import { useSyncExternalStore } from "react";
import { getWardrobe, type Look, lookOf, subscribeWardrobe } from "./wardrobe";

/** What he has on for good: nothing that is only being tried on. */
export const useWorn = (): Look => useSyncExternalStore(subscribeWardrobe, () => getWardrobe().worn);
export const useWardrobe = () => useSyncExternalStore(subscribeWardrobe, getWardrobe);
export { lookOf };

export const ClothesBehind = ({ look }: { look: Look }) => (look.body === "cape" ? <use href="#wear-cape" /> : null);

export function Clothes({ look, wing }: { look: Look; wing?: string }) {
  const { head, face, body, hand } = look;
  return (
    <>
      {body && <use href={body === "cape" ? "#wear-cape-collar" : `#wear-${body}`} />}
      {face && <use href={`#wear-${face}`} />}
      {head && <use href={`#wear-${head}`} />}
      {hand && <use className={wing} href={`#wear-${hand}`} />}
    </>
  );
}
