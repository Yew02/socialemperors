#!/usr/bin/env python3
"""Makes the fonts of the interface out of free ones (SIL Open Font License, see src/ui/fonts/*.txt).

The Flash client has Arial Rounded Bold and Eras Bold inside, which are commercial and must not be in this repository.
These look similar, and get the line height of the old ones so that everything stays in its place.

	pip install fonttools brotli
	python convert/fonts.py <folder>

The folder has Nunito[wght].ttf and LilitaOne-Regular.ttf of https://github.com/google/fonts (ofl/nunito, ofl/lilitaone).
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "ui", "fonts")
LETTERS = "U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026"	# English and western Europe

# file, weight, name (changed fonts may not keep a reserved one), ascent, descent, gap, width of a digit (countdowns must not jump)
FONTS = [
	("Nunito[wght].ttf", 800, "Game Text", 0.946, 0.211, 0.166, None),
	("LilitaOne-Regular.ttf", None, "Game Title", 0.93, 0.23, 0.166, 0.575),
]

def convert(path, weight, name, ascent, descent, gap, digit):
	font = TTFont(path)
	if weight:
		font = instancer.instantiateVariableFont(font, {"wght": weight})
	options = subset.Options(flavor="woff2", name_IDs=["*"], name_languages=["*"])
	subsetter = subset.Subsetter(options)
	subsetter.populate(unicodes=subset.parse_unicodes(LETTERS))
	subsetter.subset(font)
	size = font["head"].unitsPerEm
	lines, system = font["hhea"], font["OS/2"]
	lines.ascent = system.sTypoAscender = system.usWinAscent = round(ascent * size)
	system.usWinDescent = round(descent * size)
	lines.descent = system.sTypoDescender = -system.usWinDescent
	lines.lineGap = system.sTypoLineGap = round(gap * size)
	if digit:
		widths, shapes, names = font["hmtx"], font["glyf"], font.getBestCmap()
		for letter in "0123456789":
			glyph = names[ord(letter)]
			width, left = widths[glyph]
			wide = round(digit * size)
			move = (wide - width) // 2
			shapes[glyph].coordinates.translate((move, 0))
			shapes[glyph].recalcBounds(shapes)
			widths[glyph] = (wide, left + move)
	for record in list(font["name"].names):
		if record.nameID in (1, 4, 16):
			record.string = name
		elif record.nameID in (3, 6, 25):
			record.string = name.replace(" ", "")
	font.flavor = "woff2"
	font.save(os.path.join(OUT, name.replace(" ", "") + ".woff2"))

def main():
	os.makedirs(OUT, exist_ok=True)
	for file, *rest in FONTS:
		convert(os.path.join(sys.argv[1], file), *rest)

if __name__ == "__main__":
	main()
