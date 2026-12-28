import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.configuration.Configuration;
import com.jpexs.decompiler.flash.exporters.commonshape.Matrix;
import com.jpexs.decompiler.flash.tags.DefineSpriteTag;
import com.jpexs.decompiler.flash.tags.base.CharacterTag;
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
 * Renders the animations of building / unit SWFs to cropped PNG frames, using the JPEXS (FFDec) library.
 *
 * Every SWF holds one sprite with the same name as the file. Each frame of it is one state:
 *   units:     animation * 5 + direction (0 = up ... 4 = down), animations: idle, walk, attack, die...
 *   buildings: orientation
 * and the state itself is a nested sprite. For units it is a loop. For buildings its frames are variants (seasons of a
 * tree, workers on a farm): the game stops it at one of them, and only what is inside of that keeps moving.
 * Variant v of state s is written as state v * 1000 + s.
 *
 * usage: RenderSwf <out dir> <max states> <keep 1 of n frames> <scale> <unit|building> <file.swf>...
 * writes <out>/<name>/<state>_<n>.png and <out>/<name>/frames.txt (state n x y w h, relative to the origin)
 */
public class RenderSwf {
	/** Length of the animation of a state: the longest sprite directly inside it. */
	static int length(SWF swf, Frame frame) {
		int n = 1;
		for (DepthState ds : frame.layers.values()) {
			CharacterTag c = ds.getCharacter();
			if (c instanceof DefineSpriteTag) {
				Timeline t = ((DefineSpriteTag) c).getTimeline();
				int len = t.getFrameCount();
				// a wrapper with a single frame: use what is inside
				if (len == 1 && t.getFrame(0) != null) len = length(swf, t.getFrame(0));
				n = Math.max(n, len);
			}
		}
		return n;
	}

	/** Buildings with more variants than this use them as an animation, so what is inside does not have to be repeated. */
	static final int MANY_VARIANTS = 8;

	/** The sprite that is named like the file. If there is none, the only one with a name that was not made up by Flash. */
	static DefineSpriteTag find(SWF swf, String name) throws IOException {
		CharacterTag main = swf.getCharacterByClass(name);
		if (main instanceof DefineSpriteTag) return (DefineSpriteTag) main;
		List<DefineSpriteTag> named = new ArrayList<>();
		for (CharacterTag c : swf.getCharacters(false).values()) {
			if (c instanceof DefineSpriteTag && c.getClassNames().stream().anyMatch(n -> !n.contains("_fla."))) named.add((DefineSpriteTag) c);
		}
		if (named.size() != 1) throw new IOException("no sprite with class " + name);
		System.out.println("NOTE " + name + ": uses the sprite " + named.get(0).getClassNames());
		return named.get(0);
	}

	/** What a timeline covers. One part of one unit is enlarged a million times in some frame, nobody could see all of that. */
	static RECT visible(Timeline tl) {
		RECT r = tl.getDisplayRectWithFilters();
		int limit = Integer.getInteger("limit", 1500) * 20;	// -Dlimit=... for the ground
		return new RECT(Math.max(r.Xmin, -limit), Math.min(r.Xmax, limit), Math.max(r.Ymin, -limit), Math.min(r.Ymax, limit));
	}

	/** What a rectangle covers after it was mirrored, turned or scaled. */
	static RECT turned(RECT r, Matrix m) {
		double x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
		for (int i = 0; i < 4; i++) {
			double x = i % 2 == 0 ? r.Xmin : r.Xmax, y = i < 2 ? r.Ymin : r.Ymax;
			double tx = m.scaleX * x + m.rotateSkew1 * y, ty = m.rotateSkew0 * x + m.scaleY * y;
			x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty);
		}
		return new RECT((int) Math.floor(x0), (int) Math.ceil(x1), (int) Math.floor(y0), (int) Math.ceil(y1));
	}

	public static void main(String[] a) throws Exception {
		Path out = Paths.get(a[0]);
		String[] states = a[1].split("-");	// "30", or from one on: "10-30"
		int firstState = states.length > 1 ? Integer.parseInt(states[0]) : 0, maxStates = Integer.parseInt(states[states.length - 1]), step = Integer.parseInt(a[2]);
		double scale = Double.parseDouble(a[3]);
		for (int i = 5; i < a.length; i++) {
			String name = Paths.get(a[i]).getFileName().toString().replaceFirst("\\.swf$", "");
			try { render(out.resolve(name), name, a[i], firstState, maxStates, step, scale, a[4].equals("building")); }
			catch (Throwable e) { System.out.println("ERROR " + name + " " + e); e.printStackTrace(); }
		}
		System.exit(0);
	}

	static void render(Path dir, String name, String file, int firstState, int maxStates, int step, double scale, boolean building) throws Exception {
		long t0 = System.currentTimeMillis();
		SWF swf;
		try (InputStream in = new BufferedInputStream(new FileInputStream(file))) { swf = new SWF(in, false); }
		Timeline tl = find(swf, name).getTimeline();
		RECT r = visible(tl);
		Files.createDirectories(dir);
		int total = 0;
		try (PrintWriter meta = new PrintWriter(dir.resolve("frames.txt").toFile())) {
			meta.println("fps " + swf.frameRate + " step " + step);
			int states = Math.min(tl.getFrameCount(), maxStates);
			for (int s = firstState; s < states; s++) {
				Timeline drawn = tl;
				Matrix matrix = new Matrix();
				RECT area = r;
				double moveX = 0, moveY = 0;	// px, of the building in the picture of its orientation
				int number = s, len = length(swf, tl.getFrame(s)), variants = 1;
				if (building) {
					Collection<DepthState> layers = tl.getFrame(s).layers.values();
					DepthState first = layers.isEmpty() ? null : layers.iterator().next();
					if (layers.size() == 1 && first.getCharacter() instanceof DefineSpriteTag) {
						drawn = ((DefineSpriteTag) first.getCharacter()).getTimeline();
						matrix = new Matrix(first.matrix);
						moveX = matrix.translateX / 20;
						moveY = matrix.translateY / 20;
						area = turned(visible(drawn), matrix);
						// JPEXS turns around the corner of the picture instead of the origin, and does not scale this
						matrix.translateX = scale * (matrix.scaleX * area.Xmin + matrix.rotateSkew1 * area.Ymin - area.Xmin);
						matrix.translateY = scale * (matrix.rotateSkew0 * area.Xmin + matrix.scaleY * area.Ymin - area.Ymin);
						number = 0;
						variants = Math.max(1, drawn.getFrameCount());
					} else {
						len = 1;
						if (layers.size() > 1) System.out.println("NOTE " + name + " state " + s + " has " + layers.size() + " layers, not animated");
					}
				}
				for (int v = 0; v < variants; v++) {
				if (drawn != tl) {
					number = v;
					len = variants > MANY_VARIANTS ? 1 : length(swf, drawn.getFrame(v));
				}
				int id = v * 1000 + s;
				for (int t = 0, n = 0; t < len; t += step, n++) {
					BufferedImage img = SWF.frameToImageGet(drawn, number, t, null, 0, area, matrix, new ColorTransform(),
						null, scale, true, 1).getBufferedImage();
					int w = img.getWidth(), h = img.getHeight(), x0 = w, y0 = h, x1 = -1, y1 = -1;
					int[] px = img.getRGB(0, 0, w, h, null, 0, w);
					for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if ((px[y * w + x] >>> 24) > 2) {
						if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
					}
					if (x1 < 0) { meta.println(id + " " + n + " 0 0 0 0"); continue; }
					ImageIO.write(img.getSubimage(x0, y0, x1 - x0 + 1, y1 - y0 + 1), "png", dir.resolve(id + "_" + n + ".png").toFile());
					meta.println(id + " " + n + " " + (x0 + (int) Math.floor((area.Xmin / 20.0 + moveX) * scale)) + " " + (y0 + (int) Math.floor((area.Ymin / 20.0 + moveY) * scale)) + " " + (x1 - x0 + 1) + " " + (y1 - y0 + 1));
					total++;
				}
				}
			}
		}
		System.out.printf("%s states=%d/%d frames=%d rect=%dx%d %.1fs%n", name, Math.min(tl.getFrameCount(), maxStates),
			tl.getFrameCount(), total, r.getWidth() / 20, r.getHeight() / 20, (System.currentTimeMillis() - t0) / 1000.0);
	}
}
