"""
Takes the ground of the islands out of assets/buildingsprites/terreno*.swf: src/render/original/ground/<terrain>-<n>.webp

	python webclient/convert/ground.py [terrain-n ...]

An island has 5 x 5 pieces of 20 x 20 tiles, `n` is the frame of a piece (Maps.prepareLand, from 1). Frame 5 is empty: the sea.
Uses the same tools as convert.py.
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
TOOLS = os.environ.get("SE_CONVERT_TOOLS", os.path.join(os.path.dirname(REPO), "convert-tools"))
OUT = os.path.join(REPO, "webclient", "src", "render", "original", "ground")
TERRAINS = {"desert": "terrenodesierto", "ice": "terrenohielo", "mineral": "terrenomineral", "jungle": "terrenoselva",
	"grass": "terreno", "sea": "terrenomar2", "clouds": "terrenonubes"}
WIDTH, HEIGHT = 2160, 1080	# of a piece in the game
SCALE = 0.6
FRAMES = 14
QUALITY = 55

def main(wanted):
	"""`wanted`: only these pictures, all of the same n"""
	terrains = {terrain: name for terrain, name in TERRAINS.items() if not wanted or any(one.startswith(terrain + "-") for one in wanted)}
	first = int(wanted[0].split("-")[1]) - 1 if wanted else 0
	states = f"{first}-{first + 1}" if wanted else str(FRAMES)
	os.makedirs(OUT, exist_ok=True)
	with tempfile.TemporaryDirectory() as raw:
		files = [os.path.join(REPO, "assets", "buildingsprites", name + ".swf") for name in terrains.values()]
		result = subprocess.run([os.path.join(TOOLS, "jdk", "bin", "java"), "-Xmx1500m", "-Dlimit=2200", "-Djava.awt.headless=true",
			"-cp", os.path.join(TOOLS, "classes") + os.pathsep + os.path.join(TOOLS, "ffdec", "*"), "RenderSwf", raw, states, "1", "1", "building", *files],
			capture_output=True, text=True)
		if result.returncode:
			sys.exit(result.stderr)
		size = 0
		for terrain, name in terrains.items():
			with open(os.path.join(raw, name, "frames.txt")) as f:
				lines = [list(map(int, line.split())) for line in f.read().splitlines()[1:]]
			for state, n, x, y, width, height in lines:
				if not width or n or state >= FRAMES:
					continue
				piece = Image.new("RGBA", (WIDTH, HEIGHT))
				with Image.open(os.path.join(raw, name, f"{state}_{n}.png")) as png:
					piece.paste(png.convert("RGBA"), (x, y))
				path = os.path.join(OUT, f"{terrain}-{state + 1}.webp")
				piece.resize((round(WIDTH * SCALE), round(HEIGHT * SCALE)), Image.Resampling.LANCZOS).save(path, "WEBP", method=6, quality=QUALITY, alpha_quality=80)
				size += os.path.getsize(path)
		print(f"{size / 1000:.0f} KB")

if __name__ == "__main__":
	main(sys.argv[1:])
