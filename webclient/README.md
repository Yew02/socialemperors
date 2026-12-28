# Web client

Plays Social Empires in the browser with [PixiJS](https://pixijs.com), without Flash. The game server has it at `/web/`, how to play is in the [README](../README.md) of the project.

- [ARCHITECTURE.md](ARCHITECTURE.md) (Chinese): why it is built like this
- [API.md](API.md): what the server and the client say to each other
- [FIGHTS.md](FIGHTS.md): battles

## Develop

	npm ci
	npm test
	npm run build				# type check, and dist/
	python testserver.py		# http://127.0.0.1:5052/web/, only copies of the saves
	npm run dev				# reloads by itself, needs the test server

## Convert the graphics

`atlas/` is not in git, it is in the [Releases](../../../releases). To make it yourself, in the folder above this one:

1. Put a JDK in `../convert-tools/jdk` and the files of `ffdec_lib` ([JPEXS](https://github.com/jindrapetrik/jpexs-decompiler/releases), 26.6.0) in `../convert-tools/ffdec`
2. `../convert-tools/jdk/bin/javac -cp "../convert-tools/ffdec/*" -d ../convert-tools/classes webclient/convert/*.java`
3. `pip install pillow`
4. `python webclient/convert/convert.py --all` (`--saves`: only what is in your villages)

It skips what is already converted. `atlas/report.json` has the size of every atlas, how much it differs from the original, and errors.
`convert/bundle.sh` packs everything needed to do it on another computer, everything takes hours.
