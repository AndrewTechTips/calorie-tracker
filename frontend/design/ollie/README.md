# Ollie in 3D

`make_ollie.py` builds the model from the measures of the 2D drawing (`#ollie-2d` in
`index.html`). There is no Blender file: to change him, change a number and build again.

```bash
../backend/.venv/bin/python design/ollie/make_ollie.py src/coach/ollie.glb
```

The app plays the clips by name (`CLIPS` in `src/coach/ollie3d.ts`; a unit test compares the two)
and frames him by the measures in `src/coach/framing.ts`: change those when his height changes.

One skinned mesh, two materials, colours in the vertices, no textures.

| Clip | When |
|---|---|
| `idle` (loop) | he looks about, blinks, an ear twitches |
| `tired` (loop) | idle on a bad day: sleepy, never in pain |
| `thinking` (loop) | a reply is on its way |
| `talking` (loop) | a reply lands |
| `wave` | hello |
| `react` | a start: something he saw is taken back |
| `celebrate` | two hops, wings up: a best in the gym |
| `flex` | poked in the face, or a workout done |
| `eat`, `drink` | food or water logged; also his hello, if his screen is opened right after |
| `cuddle` (loop) | while his head is stroked |
| `tickle` | his belly is touched |
| `fiveL`, `fiveR` | a wing is touched: that one goes up |
| `hug`, `lift`, `tug` | the teddy or the carrot, the dumbbell, the balloon is touched, or by himself |
| `yawn`, `fluff`, `peer`, `spin` | by himself, when nobody touches him (`src/coach/life.ts`) |

- A loop ends where it begins; a one-shot begins and ends as `idle` does.
- `gaze` (head) and `peekL`, `peekR` (pupils) are joints no clip moves: `src/coach/life.ts` turns
  them after the finger.
- What he wears is in the same file: nodes named `wear_<thing>`, each hung on one joint, a speck
  (scale 0.0001) until the app shows it (`dress()` in `src/coach/ollie3d.ts`).

## Something new to wear

1. `make_ollie.py`: the thing in 3D, and build. Look at it in every clip.
2. `index.html`: `#wear-<thing>`, in the coordinates of `#ollie-2d`. What he holds moves with his
   left wing, so it is on the viewer's left in both.
3. `src/coach/wardrobe.ts` (`THINGS`: its place, the badge or the season that brings it, how tall a
   hat is; one from a season also needs its line in `wardrobe.season`),
   `CROP` in `src/coach/WardrobePanel.tsx`, `backend/services/wardrobe.py`.
4. Its name and what he says in it, in both languages: `wardrobe` in `src/i18n/chunks/progress.ts`.

`tests/unit/wardrobe.test.ts` fails until all of them agree. Nothing to run in the database.
- Eyes, smile and shut line change places in one step (`STEP`), never half-way.
