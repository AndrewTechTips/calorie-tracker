# Ollie in 3D

`make_ollie.py` builds the model from the measures of the 2D drawing (`#ollie-2d` in
`index.html`). There is no Blender file: to change him, change a number and build again.

```bash
../backend/.venv/bin/python design/ollie/make_ollie.py ollie.glb
```

One skinned mesh, two materials, colours in the vertices, no textures.

| Clip | When |
|---|---|
| `idle` (loop) | he looks about, blinks, an ear twitches |
| `tired` (loop) | idle on a bad day: sleepy, never in pain |
| `thinking` (loop) | a reply is on its way |
| `talking` (loop) | a reply lands |
| `wave` | hello |
| `react` | a pleasant surprise |
| `celebrate` | two hops, wings up |
| `flex` | poked |
| `eat`, `drink` | food or water logged |

- A loop ends where it begins; a one-shot begins and ends as `idle` does.
- What he wears hangs on one joint: `head`, `body` or `handR`.
- Eyes, smile and shut line change places in one step (`STEP`), never half-way.
