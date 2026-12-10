// Was this click a tap on a sheet's backdrop?
//
// The target alone does not say. When the sheet moves under a finger (it is
// still sliding in, or the keyboard goes away as a button is pressed), the
// press starts on the button and ends beside it, and the browser gives the
// click to the two's common ancestor: the backdrop. Taking that for "close"
// threw away a form the user was saving. So it must have started there too.
let pressed: EventTarget | null = null;
document.addEventListener(
  "pointerdown",
  (e) => {
    pressed = e.target;
  },
  true,
);

export const isBackdropTap = (event: { target: EventTarget | null; currentTarget: EventTarget | null }): boolean => event.target === event.currentTarget && pressed === event.currentTarget;
