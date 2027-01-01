"""Writes src/report/font.ts: the app's own fonts, cut to what jsPDF can read.

    python3 design/fonts/make_report_fonts.py        (fontTools and brotli, as make_fonts.py)

It starts from css/fonts/*.woff2. jsPDF cannot use a variable font, a feature or
a layout table: each weight becomes a font of its own, and Inter's figures are
swapped for the ones of equal width, so that a column of numbers lines up.
Letters: Latin with its extensions A and B, as src/report/model.ts's printable()
lets through (change both together). Headings are only the report's own words,
in English and Romanian.
"""
import base64
import io
from pathlib import Path

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
NAMES = [*range(0x20, 0x7F), *range(0xA0, 0x250), *range(0x2010, 0x2028), 0x20AC, 0x2212]
WORDS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x102, 0x103, 0x218, 0x219, 0x21A, 0x21B, 0x2013, 0x2014, 0x2212]
KEEP = {"cmap", "glyf", "loca", "head", "hhea", "hmtx", "maxp", "post", "OS/2", "name", "GlyphOrder"}


def write(font: TTFont) -> bytes:
    file = io.BytesIO()
    font.save(file)
    return file.getvalue()


def cut(file: str, weight: int, letters: list[int], even_figures: bool) -> TTFont:
    font = instancer.instantiateVariableFont(TTFont(ROOT / "css/fonts" / f"{file}.woff2"), {"wght": weight})
    if even_figures:
        swaps = {}
        gsub = font["GSUB"].table
        for feature in gsub.FeatureList.FeatureRecord:
            if feature.FeatureTag == "tnum":
                for i in feature.Feature.LookupListIndex:
                    for table in gsub.LookupList.Lookup[i].SubTable:
                        swaps.update(getattr(table, "ExtSubTable", table).mapping)
        for table in font["cmap"].tables:
            table.cmap = {code: swaps.get(glyph, glyph) if 0x30 <= code <= 0x39 else glyph for code, glyph in table.cmap.items()}
    for tag in set(font.keys()) - KEEP:
        del font[tag]
    font.flavor = None
    font = TTFont(io.BytesIO(write(font)))
    options = subset.Options()
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = []
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=letters)
    cutter.subset(font)
    return font


def build(name: str, files: list[str], weight: int, letters: list[int], even_figures: bool) -> str:
    parts, have = [], set()
    for file in files:
        part = cut(file, weight, [c for c in letters if c not in have], even_figures and not parts)
        have |= set(part.getBestCmap())
        parts.append(io.BytesIO(write(part)))
    font = Merger().merge(parts) if len(parts) > 1 else TTFont(parts[0])
    missing = [hex(c) for c in letters if c not in font.getBestCmap() and c < 0x180]
    table = font["name"]
    table.names = []
    for i, text in {1: name, 2: "Regular", 3: name, 4: name, 6: name}.items():
        table.setName(text, i, 3, 1, 0x409)
    font["post"].formatType = 3.0
    data = write(font)
    print(f"{name:20} {len(data) / 1024:5.1f} kB, without {missing}")
    return base64.b64encode(data).decode()


OUT = {
    "TEXT_B64": build("ReportText", ["inter-latin", "inter-ext"], 400, NAMES, True),
    "STRONG_B64": build("ReportStrong", ["inter-latin", "inter-ext"], 600, NAMES, True),
    "DISPLAY_B64": build("ReportDisplay", ["spacegrotesk-latin"], 600, WORDS, False),
}
HEAD = """// Inter and Space Grotesk (OFL, css/fonts/*-OFL.txt), cut to what the report
// prints: jsPDF's own fonts have no ș, ț or ă, and leave a blank where one
// should be. Written by design/fonts/make_report_fonts.py.
"""
(ROOT / "src/report/font.ts").write_text(HEAD + "".join(f'export const {k} =\n  "{v}";\n' for k, v in OUT.items()))
