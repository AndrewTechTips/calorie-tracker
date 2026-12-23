"""Cuts css/fonts/*.woff2 out of the original fonts (UPGRADE_PLAN.md 6.5).

One file per family holds English and Romanian: Google Fonts keeps ă â î ș ț in
its "latin-ext" files, 115 kB more for five letters. Every other Latin letter
(names of foods and people) is in the "-ext" file, which a browser downloads
only when one of them is on the screen.

    pip install fonttools==4.60.1 brotli==1.1.0
    python3 design/fonts/make_fonts.py <folder with the three .ttf files>

The originals, all under the Open Font License (css/fonts/*-OFL.txt), are in
https://github.com/google/fonts, ofl/<family>/: inter.ttf is
Inter[opsz,wght].ttf, spacegrotesk.ttf SpaceGrotesk[wght].ttf and
jetbrainsmono.ttf JetBrainsMono[wght].ttf.
"""
import io
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROMANIAN = "U+0102-0103,U+015E-015F,U+0162-0163,U+0218-021B,U+0306,U+0326"
LATIN = (
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,"
    "U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
)
EXT = (
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,"
    "U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF"
)
# The weights style.css asks for, and what Google kept of each font's features.
FAMILIES = {
    "inter": ({"opsz": 14, "wght": (400, 600)}, ["calt", "ccmp", "dnom", "frac", "locl", "numr", "pnum", "tnum"]),
    "spacegrotesk": ({"wght": (500, 700)}, ["ccmp", "dnom", "frac", "liga", "locl", "numr", "pnum", "tnum"]),
    "jetbrainsmono": ({"wght": (500, 700)}, ["calt", "ccmp", "frac", "locl"]),
}
OUT = Path(__file__).resolve().parents[2] / "css" / "fonts"

for name, (axes, features) in FAMILIES.items():
    for part, letters in {"latin": f"{LATIN},{ROMANIAN}", "ext": EXT}.items():
        cut = instancer.instantiateVariableFont(TTFont(Path(sys.argv[1]) / f"{name}.ttf"), axes)
        file = io.BytesIO()  # read back, or the subsetter misses glyphs that no longer vary
        cut.save(file)
        file.seek(0)
        font = TTFont(file)
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = [*features, "kern", "mark", "mkmk"]
        options.hinting = False
        options.notdef_outline = True
        options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=subset.parse_unicodes(letters))
        cutter.subset(font)
        out = OUT / f"{name}-{part}.woff2"
        subset.save_font(font, str(out), options)
        print(f"{out.name:28} {out.stat().st_size / 1024:5.1f} kB")
