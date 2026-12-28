import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.exporters.FontExporter;
import com.jpexs.decompiler.flash.exporters.commonshape.Matrix;
import com.jpexs.decompiler.flash.exporters.modes.FontExportMode;
import com.jpexs.decompiler.flash.tags.DefineButton2Tag;
import com.jpexs.decompiler.flash.tags.DefineSpriteTag;
import com.jpexs.decompiler.flash.tags.base.CharacterTag;
import com.jpexs.decompiler.flash.tags.base.FontTag;
import com.jpexs.decompiler.flash.tags.base.ImageTag;
import com.jpexs.decompiler.flash.tags.base.TextTag;
import com.jpexs.decompiler.flash.timeline.DepthState;
import com.jpexs.decompiler.flash.timeline.Frame;
import com.jpexs.decompiler.flash.timeline.Timeline;
import com.jpexs.decompiler.flash.types.ColorTransform;
import com.jpexs.decompiler.flash.types.RECT;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;

/**
 * Renders parts of the user interface from the SWF of the game to cropped PNG files, using the JPEXS (FFDec) library.
 *
 * usage: GuiSwf <out dir> <scale> <file.swf> < list of parts
 *        GuiSwf <out dir> font <file.swf>...		writes the fonts of the files as TTF
 *
 * One part per line: <name> <path> [option]...
 *   path		class of a symbol, then what is inside of it: GuiMC/topLeft or GuiMC/bgBar/#95
 *				(an instance name, or # and the number of the character)
 *   frame=2	of the last sprite in the path, default 1. For a button: 1 up, 2 over, 3 down
 *   only=a,#5	leaves out everything else that is directly inside of it
 *   without=a	leaves this out, at any depth
 *   text		with texts, normally they are left out
 *   bitmap		the class is a bitmap: written as it is, not scaled
 * Writes <out>/<name>.png and prints: name x y width height, in pixels of the game, relative to the origin of the symbol.
 */
public class GuiSwf {
	/** Something that was left out for one picture, and has to be put back. */
	record Hidden(Map<Integer, DepthState> layers, int depth, DepthState state) {}

	static Timeline timeline(CharacterTag c) {
		if (c instanceof DefineSpriteTag) return ((DefineSpriteTag) c).getTimeline();
		return c instanceof DefineButton2Tag ? ((DefineButton2Tag) c).getTimeline() : null;
	}

	static boolean named(DepthState ds, String name) {
		return name.equals(ds.instanceName) || name.equals("#" + ds.getCharacter().getCharacterId());
	}
	static boolean named(DepthState ds, Set<String> names) { return names.stream().anyMatch(name -> named(ds, name)); }

	static CharacterTag find(SWF swf, String path) throws IOException {
		String[] names = path.split("/");
		CharacterTag c = swf.getCharacterByClass(names[0]);
		for (int i = 1; c != null && i < names.length; i++) {
			CharacterTag parent = c;
			c = null;
			for (Frame frame : timeline(parent).getFrames()) for (DepthState ds : frame.layers.values()) {
				if (c == null && ds.getCharacter() != null && named(ds, names[i])) c = ds.getCharacter();
			}
		}
		if (c == null || timeline(c) == null) throw new IOException("no sprite or button " + path);
		return c;
	}

	static void hide(Timeline t, Set<String> only, Set<String> without, boolean text, List<Hidden> hidden, Set<Timeline> done) {
		if (!done.add(t)) return;
		for (Frame frame : t.getFrames()) for (Map.Entry<Integer, DepthState> e : new ArrayList<>(frame.layers.entrySet())) {
			DepthState ds = e.getValue();
			CharacterTag c = ds.getCharacter();
			if (c == null) continue;
			if (!only.isEmpty() && !named(ds, only) || named(ds, without) || c instanceof TextTag && !text) {
				hidden.add(new Hidden(frame.layers, e.getKey(), ds));
				frame.layers.remove(e.getKey());
			} else if (timeline(c) != null) {
				hide(timeline(c), Set.of(), without, text, hidden, done);
			}
		}
	}

	static void render(SWF swf, Path out, double scale, String[] part) throws Exception {
		if (part.length == 3 && part[2].equals("bitmap")) {
			BufferedImage bitmap = ((ImageTag) swf.getCharacterByClass(part[1])).getImageCached().getBufferedImage();
			ImageIO.write(bitmap, "png", out.resolve(part[0] + ".png").toFile());
			System.out.printf("%s 0 0 %d %d%n", part[0], bitmap.getWidth(), bitmap.getHeight());
			return;
		}
		Timeline t = timeline(find(swf, part[1]));
		int frame = 1;
		boolean text = false;
		Set<String> only = Set.of(), without = Set.of();
		for (String option : Arrays.copyOfRange(part, 2, part.length)) {
			String value = option.substring(option.indexOf('=') + 1);
			if (option.startsWith("frame=")) frame = Integer.parseInt(value);
			else if (option.startsWith("only=")) only = Set.of(value.split(","));
			else if (option.startsWith("without=")) without = Set.of(value.split(","));
			else if (option.equals("text")) text = true;
			else throw new IOException("unknown option " + option);
		}
		RECT r = t.getDisplayRectWithFilters();
		List<Hidden> hidden = new ArrayList<>();
		hide(t, only, without, text, hidden, new HashSet<>());
		BufferedImage img;
		try {
			img = SWF.frameToImageGet(t, frame - 1, 0, null, 0, r, new Matrix(), new ColorTransform(), null, scale, true, 1).getBufferedImage();
		} finally {
			for (Hidden h : hidden) h.layers.put(h.depth, h.state);
		}
		int w = img.getWidth(), h = img.getHeight(), x0 = w, y0 = h, x1 = -1, y1 = -1;
		int[] px = img.getRGB(0, 0, w, h, null, 0, w);
		for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if ((px[y * w + x] >>> 24) > 2) {
			x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
		}
		if (x1 < 0) throw new IOException("nothing to see");
		ImageIO.write(img.getSubimage(x0, y0, x1 - x0 + 1, y1 - y0 + 1), "png", out.resolve(part[0] + ".png").toFile());
		System.out.printf(Locale.ROOT, "%s %.1f %.1f %.1f %.1f%n", part[0], x0 / scale + r.Xmin / 20.0, y0 / scale + r.Ymin / 20.0,
			(x1 - x0 + 1) / scale, (y1 - y0 + 1) / scale);
	}

	static SWF load(String file) throws Exception {
		try (InputStream in = new BufferedInputStream(new FileInputStream(file))) { return new SWF(in, false); }
	}

	public static void main(String[] a) throws Exception {
		Path out = Paths.get(a[0]);
		if (a[1].equals("font")) {
			for (String file : Arrays.copyOfRange(a, 2, a.length)) for (CharacterTag c : load(file).getCharacters(false).values()) {
				if (!(c instanceof FontTag)) continue;
				String name = Paths.get(file).getFileName().toString().replaceFirst("\\.swf$", "") + ".ttf";
				new FontExporter().exportFont((FontTag) c, FontExportMode.TTF, out.resolve(name).toFile());
				System.out.println(name + " " + ((FontTag) c).getFontNameIntag());
			}
			System.exit(0);
		}
		SWF swf = load(a[2]);
		boolean failed = false;
		for (String line : new BufferedReader(new InputStreamReader(System.in)).lines().toList()) {
			try { render(swf, out, Double.parseDouble(a[1]), line.trim().split("\\s+")); }
			catch (Exception e) { System.out.println("ERROR " + line + ": " + e); failed = true; }
		}
		System.exit(failed ? 1 : 0);
	}
}
