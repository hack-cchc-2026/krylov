# /// script
# dependencies = ["fonttools[woff]==4.69.1"]
# ///
"""Genera los pesos estáticos para jsPDF desde la tipografía del visor."""

from base64 import b64encode
from io import BytesIO
from pathlib import Path

from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source = Path("node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-standard-normal.woff2")


def subset_font(style, weight):
    font = TTFont(source, recalcTimestamp=False)
    instantiateVariableFont(font, {"wdth": 100, "wght": weight}, inplace=True)
    font.flavor = None
    for name in font["name"].names:
        if name.nameID in (4, 6):
            name.string = ("InstrumentSans-" + style.title()).encode(name.getEncoding())

    # El subconjunto latino no trae el superíndice de m². Usar su propio 2.
    pen = TTGlyphPen(None)
    font.getGlyphSet()["two"].draw(TransformPen(pen, (.63, 0, 0, .63, 0, 290)))
    font["glyf"]["twosuperior"] = pen.glyph()
    font.setGlyphOrder(list(font["glyf"].glyphOrder))
    font["hmtx"]["twosuperior"] = (350, 20)
    for table in font["cmap"].tables:
        if not table.isUnicode():
            continue
        table.cmap[ord("²")] = "twosuperior"
        # Las cifras tabulares alinean los importes sin depender de OpenType en el lector.
        for digit in range(ord("0"), ord("9") + 1):
            table.cmap[digit] = table.cmap[digit].split(".")[0] + ".tf"

    options = Options()
    options.layout_features = []
    options.hinting = False
    subset = Subsetter(options)
    subset.populate(unicodes=font.getBestCmap().keys())
    subset.subset(font)
    output = BytesIO()
    font.save(output)
    return b64encode(output.getvalue()).decode()


weights = {"normal": 450, "bold": 640}
module = "".join(f"export const {style} = '{subset_font(style, weight)}'\n" for style, weight in weights.items())
Path(__file__).with_name("instrument.js").write_text(module, encoding="ascii")
