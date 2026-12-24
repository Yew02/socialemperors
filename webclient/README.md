# Web client prototype

Draws the main town of the newest save in the browser with [PixiJS](https://pixijs.com), without Flash.
It is an experiment to find out if the graphics can be converted and if it runs smoothly. It only shows the town:
nothing can be built, collected or attacked, and nothing is written to the save.

The plan for a real client is in [ARCHITECTURE.md](ARCHITECTURE.md) (Chinese).

## Run

	python webclient/serve.py

and open http://127.0.0.1:5051/. The game server does not have to be stopped.

## Convert the graphics

`webclient/atlas/` is not in git. To make it:

1. Put a JDK in `../convert-tools/jdk` and the files of `ffdec_lib` ([JPEXS](https://github.com/jindrapetrik/jpexs-decompiler/releases), 26.6.0) in `../convert-tools/ffdec`
2. `../convert-tools/jdk/bin/javac -cp "../convert-tools/ffdec/*" -d ../convert-tools/classes webclient/convert/*.java`
3. `pip install pillow`
4. `python webclient/convert/convert.py --saves`

## Known limits

- Small units have 12 - 15 frames per second (the originals 24 - 30).
- Some blend modes are approximated, the converter prints a NOTE for those it can not draw.
- The ground is a placeholder. Town expansions are not shown.
