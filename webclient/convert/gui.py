"""
Takes the pictures and fonts of the user interface out of the Flash client and writes them to src/ui/original/.

	python webclient/convert/gui.py				everything
	python webclient/convert/gui.py card star	only these pictures

Only needed after PARTS was changed: the results are part of the source code of the client. Pictures have twice the size
they have in the game, so that they are sharp on large screens. The sizes in ui.css and shop.css are the ones printed here.
What is inside of a symbol can be found with JPEXS (FFDec), GuiSwf.java explains the options.

Uses the same tools as convert.py (compile GuiSwf.java to classes/ as well)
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
OUT = os.path.join(REPO, "webclient", "src", "ui", "original")
RENDER = os.path.join(REPO, "webclient", "src", "render", "original")
FOR_RENDER = {"destination.webp", "spell-area.webp", "sign-key.webp", "sign-gem.webp"}	# the canvas draws it, not the user interface
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))

SCALE = 2
QUALITY = 88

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
	range		EP_UnitMC/mcRange
	limit		LimitBarMC
	limit-full	LimitBarMC frame=2
	time-back	EP_Farm_MC/barraTiempo only=barBack
	time-fill	EP_Farm_MC/barraTiempo only=#603

	people		EP_House_MC/mcPop only=#3780
	upgrade		BotonSell_MC only=#3687
	add-cash	AddCashButton
	tools		BotonPutInStorage_MC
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
	tab-news	TabMC/icon frame=8
	heart		InfoButtonStore6bMC/mcVida
	discount	InfoButtonStore4MC only=#3575
	healing		InfoButtonStore16MC only=#3591
	new		BuildButtonLargeMC/newIcon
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
	large-xp	IconResourcesMC frame=8
	large-mana	IconResourcesMC frame=17
	large-potions	IconResourcesMC frame=20

	goal-0		GoalLinkMC frame=1 without=txInfoBG
	goal-1		GoalLinkMC frame=2 without=txInfoBG
	goal-2		GoalLinkMC frame=3 without=txInfoBG
	goal-3		GoalLinkMC frame=4 without=txInfoBG
	bonus		GoalLinkMC frame=5 without=txInfoBG
	ribbon		GoalLinkMC/txInfoBG
	pointer		popUpMissionsMC/animMission/#519
	done		GreenTickMC
	day-first	PopupNewDailyMC/#2323
	day			PopupNewDailyMC/#2321
	day-last	PopupNewDailyMC/#2325
	day-label	PopupNewDailyMC/mcToday
	burst		PopupNewDailyMC/#2333
	lime		PopupNewDailyMC/btnGetPrize
	tab-packs	TabMC/icon frame=5
	red			PopupShowPackMC/btnBuy1/resource only=#2021
	unit-card	PackUnitSlotMC/#3360
	lock		PopupDragonsMC/lock1
	soul		PopupSoulMixerMC/mc_soul1
	soul-choose	PopupSoulMixerMC/btnChoose1
	soul-out	PopupSoulMixerMC/btnRemove1_
	mix			PopupSoulMixerMC/btnMix

	tool-mouse	GuiMC/bgBar/normalMouse
	tool-cancel	GuiMC/bgBar/normalMouse frame=2
	tool-box	GuiMC/bgBar/herramientaCuadrado
	tool-world	GuiMC/bgBar/achievementsButton
	tool-gift	GuiMC/bgBar/giftButton
	pennant		GuiMC/bgBar/iconMenu only=#170
	menu-collect	GuiMC/bgBar/iconMenu/recolectaRapido
	menu-mouse	GuiMC/bgBar/iconMenu/normalMouse
	menu-quests	GuiMC/bgBar/iconMenuWorld/questButton
	menu-pvp	GuiMC/bgBar/iconMenuWorld/pvpButton
	menu-tourney	GuiMC/bgBar/iconMenuWorld/tournamentButton
	menu-towns	GuiMC/bgBar/iconMenuGames/herramientaSelectorMundo
	cursor-attack	CursorMC frame=4
	cursor-pick	CursorMC frame=5
	cursor-repair	CursorMC frame=6
	cursor-collect	CursorMC frame=7
	cursor-remove	CursorMC frame=9
	cursor-pan	CursorMC frame=10
	cursor-enter	CursorMC frame=11
	cursor-axe	CursorMC frame=12
	cursor-catch	CursorMC frame=13
	cursor-box	CursorMC frame=14
	destination	CursorMC/#556

	quest		GuiMC/bgBar/mcTrolls/cara
	alarm		popUpMissionsMC/mcAvisoAttacking without=btnHelp
	sign-key	IconResourcesMC frame=11
	sign-gem	IconResourcesMC frame=9

	battle		GuiMC/barraAttackArriba frame=3 only=#338,#341
	survival	GuiMC/barraAttackArriba frame=5 only=#326,#347
	select-all	GuiMC/bgBar/btnSelectAll

	neighbor-none	AddNeighborsIcon bitmap
	neighbor-smile	FriendButtonMC/mcassist
	neighbor-one	MenuTabFriendsMC/oneLeft
	neighbor-page	MenuTabFriendsMC/shiftLeft
	home		GuiMC/bgBar/returnHome
	assist		CursorMC frame=15
	raid		GuiPVPMC without=btnExit
	select-specials	GuiMC/bgBar/btnSelectSpecials
	tool-pointer	GuiMC/bgBar/normalMouse without=btnArrow
	magic-book	PopupMagicMC/book/spellBook
	magic-open	PopupMagicMC/book/spellBook frame=2
	mana		PopupMagicMC/manaCounter
	spell-title	PopupWizardryMC only=#2672
	spell-entry	MagicentryMC without=lock
	spell-lock	MagicentryMC/lock
	spell-area	AOEMC frame=5
	isle-lock	NewQuestIslandButtonMC/lock
	isle-plate	NewQuestIslandButtonMC without=lock,stars,enterQuestButton,mcLevelLock
	isle-star	PopupLoadingQuestMC/star1 frame=2
	isle-no-star	PopupLoadingQuestMC/star1 frame=1

	balloon-1	PopupDartsMC/balloon01
	balloon-2	PopupDartsMC/balloon02
	balloon-3	PopupDartsMC/balloon04
	balloon-4	PopupDartsMC/balloon05
	dart		DartTargetMC frame=8
	no-rider	PopupDragonTamingMC/siluetaheroe
	no-dragon	PopupDragonTamingMC/siluetadragon
	no-both		PopupDragonTamingMC/siluetadragonwithrider
"""
# From an older version: the newer one has the packs in this place
OLD_SWF = os.path.join(REPO, "assets", "flash", "SocialEmpires1.0.10sec.swf")
OLD_PARTS = {"tab-expand": "tab-expand	TabMC/icon frame=5"}
# Pictures the Flash client loads: villagers at work, for the choice of the hours. They are small JPEGs already.
FORGE_SWF = os.path.join(REPO, "assets", "externalized", "IslandForge", "island_progressbar.swf")
FORGE_PARTS = {"forge-sword": "forge-sword	island_progressbar frame=10", "forge-done": "forge-done	island_progressbar frame=12"}
TIME_SWF = os.path.join(REPO, "assets", "swf", "time_machine_thumb.swf")
TIME_PARTS = {f"time-{n}": f"time-{n}	time_machine_thumb frame={n}" for n in range(1, 7)}

PHOTOS = {f"{resource}-{n}.jpg": f"collect_{resource[0]}{n}.jpg" for resource in ("gold", "wood", "stone", "food") for n in range(4)}

# Large ones that the Flash client loads as well: name, file, largest width
LOADED = [
	("raid-back", "externalized/popup_elements/popup_pvp/pvp_bg.png", 702),
	("raid-shield", "externalized/popup_elements/popup_pvp/red_shield.png", 324),
	("raid-frame", "externalized/popup_elements/popup_pvp/units_frame.png", 353),
	("raid-end", "externalized/popup_elements/popup_end_battle/end_pvp_bg.jpg", 702),
	("raid-dead", "externalized/popup_elements/popup_end_battle/bg_units_container.png", 644),
	("raid-red", "externalized/PopupPVPFinished/red_flag.png", 234),
	("raid-blue", "externalized/PopupPVPFinished/blue_flag.png", 234),
	("pack-back", "externalized/UnitPacks/bg.jpg", 380),
	("pack-frame", "externalized/UnitPacks/frame.png", None),
	("mixer-back", "externalized/SoulMixer/SoulMixer-background.jpg", 760),
	("no-soul", "externalized/SoulMixer/SoulMixer-no-soul-126x126.jpg", 126),
	("spellbook", "images_new/llibre.png", 760),
	("dragons-none", "images_new/dragonNestInactive.jpg", 502),
	("monsters-none", "images_new/monsterNestInactive.jpg", 502),
	("forge-back", "externalized/IslandForge/bg.jpg", 760),
	("graves", "externalized/popup_elements/popup_graveyard/graveyard_bg.png", 702),
	*((f"open-{name}", f"externalized/RecuadroInfo/{name}.png", 0) for name in
		("allies", "dragonnest", "graveyard", "harbour", "magic", "market", "soulmixer", "timemachine", "warehouse", "weather")),
	*((f"forge-{number}", f"externalized/IslandForge/{number}.jpg", 90) for number in range(1, 7)),
]
LOADED_QUALITY = 72

# Where two shapes meet, JPEXS leaves a line that Flash does not show: the columns between these are drawn again.
SEAMS = {"population": [(114, 128)], "level-title": [(481, 483), (590, 600)], "ribbon": [(144, 151), (180, 188)],
	"raid": [(125, 129), (208, 212), (1352, 1358), (1374, 1378), (1387, 1391), (1435, 1439)]}

def close_seams(picture, seams):
	pixels = picture.load()
	for left, right in seams:
		for y in range(picture.height):
			a, b = pixels[left, y], pixels[right, y]
			for x in range(left + 1, right):
				part = (x - left) / (right - left)
				pixels[x, y] = tuple(round(m + (n - m) * part) for m, n in zip(a, b))

# The right half is the left one mirrored: there is a picture of gold in it.
MIRRORED = {"red"}

def java(*args, lines=""):
	command = [os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx1000m", "-XX:+UseSerialGC", "-Djava.awt.headless=true",
		"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), "GuiSwf", *args]
	result = subprocess.run(command, input=lines, capture_output=True, text=True)
	print(result.stdout, end="")
	if result.returncode:
		sys.exit(result.stderr or "GuiSwf failed")

def webp(path, seams=(), mirrored=False):
	"""The smaller one of lossless and lossy: flat drawings are usually smaller without loss."""
	results = []
	with Image.open(path) as png:
		png = png.convert("RGBA")
		close_seams(png, seams)
		if mirrored:
			half = png.crop((0, 0, png.width // 2, png.height))
			png.paste(half.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (png.width - half.width, 0))
		for options in ({"lossless": True, "quality": 100}, {"quality": QUALITY, "alpha_quality": 100}):
			data = io.BytesIO()
			png.save(data, "WEBP", method=6, **options)
			results.append(data.getvalue())
	return min(results, key=len)

FRAME = (10, 20, 793, 617)	# of pack-frame, without the empty edge

def corners(picture, size):
	"""Only the corners of a frame, for border-image: what is in the middle of its sides is left out."""
	result = Image.new("RGBA", (2 * size, 2 * size))
	right, bottom = picture.width - size, picture.height - size
	for x, left in ((0, 0), (size, right)):
		for y, top in ((0, 0), (size, bottom)):
			result.paste(picture.crop((left, top, left + size, top + size)), (x, y))
	return result

def loaded(names=()):
	for name, path, width in LOADED:
		if names and name not in names:
			continue
		with Image.open(os.path.join(REPO, "assets", path)) as picture:
			picture = picture.convert("RGBA" if picture.mode in ("P", "RGBA") else "RGB")
			if width == 0:	# as large as it is, without the empty border
				picture = picture.crop(picture.getbbox())
				width = picture.width
			picture = corners(picture.crop(FRAME), 100) if width is None else picture.resize((width, round(picture.height * width / picture.width)), Image.Resampling.LANCZOS)
			data = io.BytesIO()
			picture.save(data, "WEBP", method=6, quality=LOADED_QUALITY)
			write(name + ".webp", data.getvalue())

def write(name, data):
	with open(os.path.join(RENDER if name in FOR_RENDER else OUT, name), "wb") as f:
		f.write(data)

def pictures(raw, lines, swf=SWF):
	java(raw, str(SCALE), swf, lines="\n".join(lines))
	for line in lines:
		name = line.split()[0]
		write(name + ".webp", webp(os.path.join(raw, name + ".png"), SEAMS.get(name, ()), name in MIRRORED))

def main():
	parts = [line.strip() for line in PARTS.splitlines() if line.strip()]
	names = sys.argv[1:]
	unknown = set(names) - {line.split()[0] for line in parts} - set(OLD_PARTS) - set(FORGE_PARTS) - set(TIME_PARTS) - {name for name, *_ in LOADED}
	if unknown:
		sys.exit("Not in PARTS: " + " ".join(sorted(unknown)))
	os.makedirs(OUT, exist_ok=True)
	with tempfile.TemporaryDirectory() as raw:
		for swf, lines in ((SWF, parts), (OLD_SWF, OLD_PARTS.values()), (FORGE_SWF, FORGE_PARTS.values()), (TIME_SWF, TIME_PARTS.values())):
			lines = [line for line in lines if not names or line.split()[0] in names]
			if lines:
				pictures(raw, lines, swf)
		loaded(names)
		if not names:
			for name, source in PHOTOS.items():
				shutil.copyfile(os.path.join(IMAGES, source), os.path.join(OUT, name))
	print(f"{sum(entry.stat().st_size for entry in os.scandir(OUT)) / 1000:.0f} KB in {OUT}")

if __name__ == "__main__":
	main()
