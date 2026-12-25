"""
Takes the pictures and fonts of the user interface out of the Flash client and writes them to src/ui/original/.

	python webclient/convert/gui.py				everything
	python webclient/convert/gui.py card star	only these pictures

Only needed after PARTS was changed: the results are part of the source code of the client. Pictures have twice the size
they have in the game, so that they are sharp on large screens. The sizes in ui.css and shop.css are the ones printed here.
What is inside of a symbol can be found with JPEXS (FFDec), GuiSwf.java explains the options.

Uses the same tools as convert.py (compile GuiSwf.java to classes/ as well), and for the fonts: pip install fonttools brotli
"""
import io
import os
import shutil
import subprocess
import sys
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SWF = os.path.join(REPO, "assets", "flash", "SocialEmpires1.4.07sec_fixed.swf")
IMAGES = os.path.join(REPO, "assets", "images_new")
FONTS = os.path.join(REPO, "assets", "fonts")
OUT = os.path.join(REPO, "webclient", "src", "ui", "original")
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))

SCALE = 2
QUALITY = 88
LETTERS = "U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026"	# English and western Europe

PARTS = """
	resources	GuiMC/topLeft only=#243
	banner		GuiMC/topRight only=#288
	nameplate	GuiMC/topRight only=#293
	xp-back		GuiMC/experienceBar only=#303
	xp-fill		GuiMC/experienceBar only=#306
	star		GuiMC/experienceBar only=#309
	cash-back	GuiMC/cash
	settings	GuiMC/options_panel/bo
	fullscreen	GuiMC/options_panel/bf
	window		GuiMC/options_panel/bfo

	population	GuiMC/topRight only=#290,#295

	scroll		GuiMC/bgBar only=#91
	info		RecuadroInfoMC
	info-small	ButtonResourceMC only=#2493
	build		StoreButtonGraphic/#111
	move		EP_House_MC/menuTools/btMove
	rotate		EP_House_MC/menuTools/btFlip
	remove		GuiMC/bgBar/bulldozer/#95
	tick		ButtonResourceMC/vist
	green		EP_Farm_MC/btHurryup
	portrait	EP_UnitMC only=#3694
	portrait-small	PortraitMC only=#366,marco
	life		BarraVidaMC without=barraRoja
	attack		EP_UnitMC/mcAttack
	speed		EP_UnitMC/mcSpeed
	timer		EP_UnitMC/mcDefense
	time-back	EP_Farm_MC/barraTiempo only=barBack
	time-fill	EP_Farm_MC/barraTiempo only=#603

	people		EP_House_MC/mcPop only=#3780
	upgrade		BotonSell_MC only=#3687
	store		EP_House_MC/menuTools/btPutInStorage
	train		EP_NewBarracksMC/trainUnit only=#3794
	place		EP_NewBarracksMC/queuePortrait1
	worker		EP_Resource_MC/img

	shop		StoreMC only=#980,#981 text
	close		CloseButt
	arrow		MenuTabMC/shiftLeft without=hitZone
	active		TabMC/tabColor
	tab-buildings	TabMC/icon frame=1
	tab-decorations	TabMC/icon frame=2
	tab-defense	TabMC/icon frame=3
	tab-army	TabMC/icon frame=4
	tab-storage	TabMC/icon frame=6
	tab-wonders	TabMC/icon frame=7
	pill		PastillaSubcategoriaMC
	card		BuildButtonLargeMC only=#3238
	stamp		BuildButtonLargeMC/unlockAt
	unit		GuiMC/bgBar/iconMenuGift/unitsButton

	popup		PopupConfirmMC only=#2009
	brown		PopupConfirmMC/yesBtn without=hitZone
	tip			ToolTipMC
	plate		PopupMarketMC only=#1679
	plaque		CollectTimeMC/btSelect only=#1686
	blue		PopupUnitWarehouseMC/butBuyMoreSlots/buttonAnim
	sign		btnBuyExpandTileMC only=#1431
	helper-open	HireFriendMC/mcMarco frame=1
	helper-hired	HireFriendMC/mcMarco frame=2
	level-back	PopupLevelUpMC only=#17,#18,#21
	level-title	PopupLevelUpMC only=#67

	gold		icoGoldMC
	wood		icoWoodMC
	stone		icoStoneMC
	food		icoFoodMC
	cash		icoCashMC
	large-cash	IconResourcesMC frame=1
	large-gold	IconResourcesMC frame=2
	large-food	IconResourcesMC frame=3
	large-wood	IconResourcesMC frame=4
	large-stone	IconResourcesMC frame=5
"""
# Pictures the Flash client loads: villagers at work, for the choice of the hours. They are small JPEGs already.
PHOTOS = {f"{resource}-{n}.jpg": f"collect_{resource[0]}{n}.jpg" for resource in ("gold", "wood", "stone", "food") for n in range(4)}

# Where two shapes meet, JPEXS leaves a line that Flash does not show: the columns between these are drawn again.
SEAMS = {"population": [(114, 128)], "level-title": [(481, 483), (590, 600)]}

def close_seams(picture, seams):
	pixels = picture.load()
	for left, right in seams:
		for y in range(picture.height):
			a, b = pixels[left, y], pixels[right, y]
			for x in range(left + 1, right):
				part = (x - left) / (right - left)
				pixels[x, y] = tuple(round(m + (n - m) * part) for m, n in zip(a, b))

def java(*args, lines=""):
	command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx1000m", "-XX:+UseSerialGC", "-Djava.awt.headless=true",
		"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), "GuiSwf", *args]
	result = subprocess.run(command, input=lines, capture_output=True, text=True)
	print(result.stdout, end="")
	if result.returncode:
		sys.exit(result.stderr or "GuiSwf failed")

def webp(path, seams=()):
	"""The smaller one of lossless and lossy: flat drawings are usually smaller without loss."""
	results = []
	with Image.open(path) as png:
		png = png.convert("RGBA")
		close_seams(png, seams)
		for options in ({"lossless": True, "quality": 100}, {"quality": QUALITY, "alpha_quality": 100}):
			data = io.BytesIO()
			png.save(data, "WEBP", method=6, **options)
			results.append(data.getvalue())
	return min(results, key=len)

def write(name, data):
	with open(os.path.join(OUT, name), "wb") as f:
		f.write(data)

def pictures(raw, lines):
	java(raw, str(SCALE), SWF, lines="\n".join(lines))
	for line in lines:
		name = line.split()[0]
		write(name + ".webp", webp(os.path.join(raw, name + ".png"), SEAMS.get(name, ())))

def fonts(raw):
	from fontTools import subset
	java(raw, "font", *(os.path.join(FONTS, name) for name in sorted(os.listdir(FONTS)) if name.endswith(".swf")))
	for name in sorted(os.listdir(raw)):
		if name.endswith(".ttf"):
			subset.main([os.path.join(raw, name), "--unicodes=" + LETTERS, "--flavor=woff2",
				"--output-file=" + os.path.join(OUT, name.removeprefix("en_").replace(".ttf", ".woff2"))])

def main():
	parts = [line.strip() for line in PARTS.splitlines() if line.strip()]
	names = sys.argv[1:]
	unknown = set(names) - {line.split()[0] for line in parts}
	if unknown:
		sys.exit("Not in PARTS: " + " ".join(sorted(unknown)))
	os.makedirs(OUT, exist_ok=True)
	with tempfile.TemporaryDirectory() as raw:
		pictures(raw, [line for line in parts if not names or line.split()[0] in names])
		if not names:
			fonts(raw)
			for name, source in PHOTOS.items():
				shutil.copyfile(os.path.join(IMAGES, source), os.path.join(OUT, name))
	print(f"{sum(entry.stat().st_size for entry in os.scandir(OUT)) / 1000:.0f} KB in {OUT}")

if __name__ == "__main__":
	main()
